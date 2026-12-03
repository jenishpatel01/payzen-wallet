import { useMemo, useState } from "react";
import { Image, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Link2, ShieldAlert } from "lucide-react-native";
import { chain, security } from "@/lib/api/endpoints";
import { shortAddress } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { approveProposal, rejectProposal } from "@/lib/walletconnect/client";
import { usePhoneEvmAccount } from "@/lib/walletconnect/account";
import { chainLabel, evaluateProposal } from "@/lib/walletconnect/policy";
import { rememberAppRecord } from "@/lib/walletconnect/records";
import { useWalletConnect } from "@/store/walletconnect";
import { space, useTheme } from "@/theme";
import { Button, Card, EmptyState, Notice, Pill, Screen, Txt } from "@/components/ui";

const PERMISSION_TEXT: Record<string, string> = {
  personal_sign: "Ask you to sign messages",
  eth_signTypedData_v4: "Ask you to sign structured data (e.g. permits, orders)",
  eth_sendTransaction: "Ask you to send transactions",
};

/** A dApp wants to connect: who it is, what it can ask for, which account and networks it gets. */
export default function WalletConnectProposal() {
  const { c } = useTheme();
  const proposal = useWalletConnect((s) => s.proposal);
  const { account, loading } = usePhoneEvmAccount();
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nets = useQuery({ queryKey: ["live", "networks-raw"], queryFn: ({ signal }) => chain.networks({ signal }) });
  const enabledChainIds = useMemo(() => (nets.data ?? []).filter((n) => n.family === "evm" && n.transactable && n.chainId).map((n) => n.chainId!), [nets.data]);
  const decision = proposal ? evaluateProposal(proposal.params, enabledChainIds) : null;

  if (!proposal) return <Screen title="Connect" nav="close"><EmptyState title="No pending connection" body="Scan a WalletConnect QR code on a dApp to connect." /></Screen>;
  const meta = proposal.params.proposer.metadata;
  const v = proposal.verify;
  const danger = v.isScam || v.validation === "INVALID";

  const reject = async () => {
    setBusy("reject");
    await rejectProposal(proposal.id).catch(() => undefined);
    setBusy(null);
    router.back();
  };
  const approve = async () => {
    if (!account || !decision?.ok) return;
    setBusy("approve");
    setError(null);
    try {
      const topic = await approveProposal(proposal.id, account.address, decision.chains, decision.methods);
      // Shown in Security Center → Connected apps (best effort; the session works either way).
      const app = await security.connectApp({ name: meta.name.slice(0, 80) || "Unnamed app", url: /^https?:\/\//.test(meta.url) ? meta.url : `https://${meta.url}`, accountId: account.accountId, permissions: decision.methods, connector: "walletconnect" }).catch(() => null);
      if (app) await rememberAppRecord(topic, app.id);
      haptic.success();
      router.replace("/walletconnect");
    } catch (e) {
      setError((e as Error).message || "Couldn't connect.");
      haptic.error();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen
      title="Connection request"
      nav="close"
      onBack={reject}
      footer={
        <>
          <Button label="Connect" icon={<Link2 size={16} color={c.onAccent} />} onPress={approve} loading={busy === "approve"} disabled={!account || !decision?.ok || !!busy || danger} />
          <Button label="Reject" variant="ghost" onPress={reject} loading={busy === "reject"} disabled={!!busy} />
        </>
      }
    >
      <View style={{ alignItems: "center", gap: space.sm, marginBottom: space.xl }}>
        {meta.icons?.[0] && /^https:\/\//.test(meta.icons[0]) ? <Image source={{ uri: meta.icons[0] }} style={{ width: 56, height: 56, borderRadius: 14 }} accessibilityIgnoresInvertColors /> : null}
        <Txt v="title2" center>
          {meta.name}
        </Txt>
        <Txt v="small" c="textSecondary" center selectable>
          {meta.url}
        </Txt>
        {v.validation === "VALID" && !v.isScam ? <Pill label="Domain verified" tone="accent" /> : null}
      </View>

      {danger ? (
        <Notice tone="danger" title="Likely scam">
          {v.isScam ? "WalletConnect's Verify service flags this domain as malicious. PAYZEN won't connect to it." : `This request claims to be ${meta.url} but comes from ${v.origin ?? "a different site"}. PAYZEN won't connect to it.`}
        </Notice>
      ) : v.validation === "UNKNOWN" ? (
        <Notice tone="warning" title="Unverified domain">
          The app's domain couldn't be verified. Only connect if you opened this app yourself.
        </Notice>
      ) : null}

      {decision && !decision.ok ? (
        <View style={{ marginTop: space.md }}>
          <Notice tone="danger" title="Can't connect">
            {decision.reason ?? "This app asks for something PAYZEN doesn't allow."}
          </Notice>
        </View>
      ) : null}

      <Card style={{ marginTop: space.lg, gap: space.sm }}>
        <Txt v="caption" c="textSecondary">
          This app will be able to
        </Txt>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <BadgeCheck size={16} color={c.accent} />
          <Txt v="small">See your address{account ? ` (${shortAddress(account.address, 6, 4)})` : ""}</Txt>
        </View>
        {(decision?.methods ?? []).map((m) => (
          <View key={m} style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <ShieldAlert size={16} color={c.warning} />
            <Txt v="small">{PERMISSION_TEXT[m] ?? m} · you approve each one</Txt>
          </View>
        ))}
        <Txt v="caption" c="textTertiary">
          It can never move funds or sign anything without your Face ID, fingerprint or passcode.
        </Txt>
      </Card>

      <Card style={{ marginTop: space.md, gap: 4 }}>
        <Txt v="caption" c="textSecondary">
          Networks shared (test networks only)
        </Txt>
        <Txt v="small">{decision?.chains.length ? decision.chains.map(chainLabel).join(", ") : "None"}</Txt>
        {decision?.unsupported.length ? (
          <Txt v="caption" c="textTertiary">
            Not shared: {decision.unsupported.map(chainLabel).join(", ")}
          </Txt>
        ) : null}
      </Card>

      {!loading && !account ? (
        <View style={{ marginTop: space.md }}>
          <Notice tone="warning">The active wallet's keys aren't on this phone, so it can't connect. Choose a wallet created or imported here.</Notice>
        </View>
      ) : null}
      {error ? (
        <View style={{ marginTop: space.md }}>
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}
    </Screen>
  );
}
