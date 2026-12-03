import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Switch, View } from "react-native";
import { Redirect, router } from "expo-router";
import { Fingerprint, RefreshCw } from "lucide-react-native";
import { ApiError, errorMessage, idempotencyKey } from "@/lib/api/client";
import { chain, txs } from "@/lib/api/endpoints";
import { fiat, mulDecimal, shortAddress, sumMoney, token } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { IntentMismatchError, KeyringError, keyringSupported, signPrepared } from "@/lib/wallet/keyring";
import { buildTransferIntent } from "@/lib/wallet/review-intent";
import { useApp } from "@/store/app";
import { useSend } from "@/store/session";
import { space, useTheme } from "@/theme";
import { Button, Card, Notice, Screen, Segmented, Skeleton, Txt } from "@/components/ui";
import { CopilotPanel, TransactionSummary } from "@/components/wallet";
import { Steps } from "@/components/wallet/Steps";
import { mapTx } from "@/data/live";

type Speed = "slow" | "standard" | "fast";

/** Errors from prepare/submit → what the user can do about them. */
function explain(e: unknown): { title: string; body: string; fix?: "amount" | "recipient" | "retry" } {
  if (e instanceof IntentMismatchError) return { title: "Refused to sign", body: e.message, fix: "retry" };
  if (e instanceof KeyringError) return { title: e.code === "AUTH_CANCELLED" ? "Signature rejected" : "Can't sign", body: e.code === "AUTH_CANCELLED" ? "You cancelled. Nothing was signed or sent." : e.message };
  if (!(e instanceof ApiError)) return { title: "Something went wrong", body: "Nothing was sent.", fix: "retry" };
  switch (e.code) {
    case "INSUFFICIENT_BALANCE":
      return { title: "Insufficient funds", body: e.message, fix: "amount" };
    case "INSUFFICIENT_FEE_BALANCE":
      return { title: "Not enough for the network fee", body: e.message, fix: "amount" };
    case "INVALID_ADDRESS":
      return { title: "Invalid recipient", body: e.message, fix: "recipient" };
    case "UNSUPPORTED_NETWORK":
    case "UNSUPPORTED_ASSET":
      return { title: "Not supported", body: e.message };
    case "MAINNET_DISABLED":
      return { title: "Mainnet is disabled", body: "This build only sends on test networks." };
    case "RPC_UNAVAILABLE":
    case "NETWORK_ERROR":
      return { title: "Network unavailable", body: "Couldn't reach the network. Nothing was sent.", fix: "retry" };
    case "INTENT_EXPIRED":
      return { title: "Review expired", body: "Fees may have changed. Refresh to get a new estimate.", fix: "retry" };
    case "SIGNED_TX_MISMATCH":
      return { title: "Transaction didn't match", body: "What was signed differs from what you reviewed, so PAYZEN refused to send it.", fix: "retry" };
    default:
      return { title: "Couldn't continue", body: errorMessage(e), fix: "retry" };
  }
}

/** Step 4: review (live fee + Copilot), confirm on the device, sign locally, submit. */
export default function SendReview() {
  const { c } = useTheme();
  const { mode, currency, privacy, safeMode } = useApp();
  const s = useSend();
  const [speed, setSpeed] = useState<Speed>(s.speed);
  const [signing, setSigning] = useState(false);
  const [signProblem, setSignProblem] = useState<ReturnType<typeof explain> | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const live = mode === "live";

  // The server builds the unsigned transaction from live chain data. One request per
  // (asset, recipient, amount, fee speed); never retried or refetched behind the user's back.
  const prep = useQuery({
    queryKey: ["prepare", s.holding?.key, s.to, s.amount, speed],
    queryFn: () => txs.prepare({ accountId: s.holding!.accountId, networkId: s.holding!.networkId, assetId: s.holding!.assetId!, to: s.to, amount: s.amount, feeSpeed: speed }),
    enabled: live && !!s.holding?.assetId,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // Registry facts the phone checks the prepared transaction against (contract, decimals, chain id).
  const meta = useQuery({
    queryKey: ["live", "sign-meta", s.holding?.networkId, s.holding?.assetId],
    queryFn: async ({ signal }) => {
      const [nets, assets] = await Promise.all([chain.networks({ signal }), chain.assets(s.holding!.networkId, { signal })]);
      return { network: nets.find((n) => n.id === s.holding!.networkId) ?? null, asset: assets.find((a) => a.id === s.holding!.assetId) ?? null };
    },
    enabled: live && !!s.holding?.assetId,
    staleTime: 5 * 60_000,
  });
  const p = prep.data ?? null;
  const loading = prep.isFetching;
  const problem = signProblem ?? (prep.error && !loading ? explain(prep.error) : null);
  // One Idempotency-Key per prepared intent, reused if the user retries that same submission.
  const submitKey = useMemo(() => (p ? idempotencyKey() : null), [p]);
  const refresh = () => {
    setSignProblem(null);
    void prep.refetch();
  };

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!s.holding) return <Redirect href="/send" />;
  const h = s.holding;
  const expired = !!p && new Date(p.expiresAt).getTime() <= now;
  const secondsLeft = p ? Math.max(0, Math.round((new Date(p.expiresAt).getTime() - now) / 1000)) : 0;
  const chosenFee = p?.review.fee.options.find((o) => o.speed === p.review.fee.chosen) ?? p?.review.fee.options[0];
  const nativeSame = p ? p.review.fee.symbol === h.symbol : false;
  const total = p && chosenFee ? (nativeSame ? `${token(sumMoney([s.amount, chosenFee.expected]).replace(/0+$/, "").replace(/\.$/, ""), h.symbol)}` : `${token(s.amount, h.symbol)} + ${token(chosenFee.expected, p.review.fee.symbol)}`) : null;
  const risky = !!p && p.analysis.riskLevel !== "low";
  const needAck = safeMode && risky;

  const confirm = async () => {
    if (!p || !submitKey) return;
    setSigning(true);
    setSignProblem(null);
    try {
      if (!meta.data?.asset || !meta.data.network) throw new IntentMismatchError("the asset or network details couldn't be loaded");
      // Decodes the prepared transaction and checks it against this review before asking for Face ID / fingerprint.
      const intent = buildTransferIntent({ prepared: p, typedTo: s.to, typedAmount: s.amount, asset: meta.data.asset, network: meta.data.network });
      const signed = await signPrepared(h.walletId, p.unsignedTransaction, intent);
      const tx = await txs.submit({ intentId: p.intentId, signedTransaction: signed }, submitKey);
      haptic.success();
      s.patch({ submitted: mapTx(tx) });
      router.replace({ pathname: "/send/status", params: { id: tx.id } });
    } catch (e) {
      setSignProblem(explain(e));
      if (e instanceof ApiError && e.code === "INTENT_EXPIRED") void prep.refetch();
      haptic.error();
    } finally {
      setSigning(false);
    }
  };

  const footer = !live ? (
    <>
      <Notice tone="warning">Preview mode: live fees, Copilot analysis and signing need a PAYZEN account. Nothing can be sent.</Notice>
      <Button label="Signing is disabled in preview" disabled />
    </>
  ) : !keyringSupported ? (
    <Button label="Open PAYZEN on your phone to sign" disabled />
  ) : expired ? (
    <Button label="Refresh fees" icon={<RefreshCw size={16} color={c.onAccent} />} onPress={refresh} loading={loading} />
  ) : (
    <Button label="Confirm and sign" icon={<Fingerprint size={18} color={c.onAccent} />} onPress={confirm} loading={signing} disabled={!p || loading || !meta.data || (needAck && !acknowledged)} accessibilityHint="Asks for Face ID, fingerprint or passcode, then signs on this device" />
  );

  return (
    <Screen title="Review" footer={footer}>
      <Steps current={4} />
      <View style={{ alignItems: "center", gap: 4, marginBottom: space.xl }}>
        <Txt v="small" c="textSecondary">
          You're sending
        </Txt>
        <Txt v="title1" tabular>
          {token(s.amount, h.symbol, { privacy })}
        </Txt>
        {h.price ? (
          <Txt v="small" c="textSecondary" tabular>
            ≈ {fiat(mulDecimal(s.amount, h.price, 2), currency, { privacy })}
          </Txt>
        ) : null}
      </View>

      {problem ? (
        <View style={{ marginBottom: space.lg, gap: space.sm }}>
          <Notice tone="danger" title={problem.title}>
            {problem.body}
          </Notice>
          {problem.fix === "amount" ? <Button label="Change amount" variant="secondary" size="md" onPress={() => router.back()} /> : null}
          {problem.fix === "recipient" ? <Button label="Change recipient" variant="secondary" size="md" onPress={() => router.navigate("/send/recipient")} /> : null}
          {problem.fix === "retry" ? <Button label="Try again" variant="secondary" size="md" onPress={refresh} /> : null}
        </View>
      ) : null}

      <TransactionSummary
        rows={[
          { label: "To", value: s.toLabel ?? shortAddress(p?.review.to ?? s.to, 8, 6), sub: s.toLabel ? shortAddress(p?.review.to ?? s.to, 8, 6) : undefined },
          { label: "Network", value: `${h.networkName}${h.isTestnet ? " (testnet)" : ""}` },
          { label: "From", value: p ? shortAddress(p.review.from, 8, 6) : "Your wallet" },
          { label: "Network fee", value: loading ? "Estimating…" : chosenFee ? `≈ ${token(chosenFee.expected, p!.review.fee.symbol)}` : live ? "—" : "Live estimate in the app", sub: chosenFee ? `Up to ${token(chosenFee.max, p!.review.fee.symbol)} · estimate` : undefined },
          ...(total ? [{ label: "Total", value: total, emphasis: true }] : []),
        ]}
      />

      {live && p && p.review.fee.options.length > 1 ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          <Txt v="small" c="textSecondary">
            Fee speed
          </Txt>
          <Segmented
            value={speed}
            onChange={(v) => {
              setSignProblem(null);
              setSpeed(v);
            }}
            options={[
              { value: "slow", label: "Slow" },
              { value: "standard", label: "Standard" },
              { value: "fast", label: "Fast" },
            ]}
            label="Fee speed"
          />
        </View>
      ) : null}
      {p && !expired ? (
        <Txt v="caption" c="textTertiary" style={{ marginTop: space.sm }}>
          Fee estimate valid for {secondsLeft}s · {p.review.fee.method}
        </Txt>
      ) : null}

      <View style={{ marginTop: space.xl }}>
        {loading ? (
          <Card style={{ gap: space.sm }}>
            <Skeleton w="40%" />
            <Skeleton />
            <Skeleton w="70%" />
          </Card>
        ) : p ? (
          <CopilotPanel a={p.analysis} />
        ) : null}
      </View>

      {needAck ? (
        <Card style={{ flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.lg }}>
          <View style={{ flex: 1 }}>
            <Txt v="body">I've checked the recipient and amount</Txt>
            <Txt v="small" c="textSecondary">
              Safe Mode asks for this when Copilot flags something.
            </Txt>
          </View>
          <Switch value={acknowledged} onValueChange={setAcknowledged} trackColor={{ true: c.accent, false: c.surfaceHigh }} thumbColor="#fff" accessibilityLabel="I've checked the recipient and amount" />
        </Card>
      ) : null}

      {p ? (
        <Card style={{ marginTop: space.lg, gap: 4 }}>
          <Txt v="caption" c="textSecondary">
            Full recipient address · check it before you sign
          </Txt>
          <Txt v="mono" selectable accessibilityLabel={`Recipient address ${p.review.to}`}>
            {p.review.to}
          </Txt>
        </Card>
      ) : null}

      <Txt v="caption" c="textTertiary" center style={{ marginTop: space.xl }}>
        Confirmed transfers can't be reversed. PAYZEN never signs for you.
      </Txt>
    </Screen>
  );
}
