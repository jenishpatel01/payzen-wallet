import { useEffect, useMemo, useState } from "react";
import { Switch, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Fingerprint } from "lucide-react-native";
import { ApiError, errorMessage, idempotencyKey } from "@/lib/api/client";
import { chain, txs } from "@/lib/api/endpoints";
import type { PreparedCall } from "@/lib/api/types";
import { haptic } from "@/lib/haptics";
import { IntentMismatchError, KeyringError, signAppMessage, signAppTypedData, signEvmCall } from "@/lib/wallet/keyring";
import { respond, respondError } from "@/lib/walletconnect/client";
import { usePhoneEvmAccount } from "@/lib/walletconnect/account";
import { chainIdOf, chainLabel, readPersonalSign, readSendTransaction, readTypedData, WC_METHODS } from "@/lib/walletconnect/policy";
import { useSend } from "@/store/session";
import { useWalletConnect } from "@/store/walletconnect";
import { space, useTheme } from "@/theme";
import { Button, Card, EmptyState, Notice, Screen, Skeleton, Txt } from "@/components/ui";
import { CopilotPanel, TransactionSummary } from "@/components/wallet";
import { mapTx } from "@/data/live";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Reviews one request from a connected app. Nothing is signed without the user's confirmation on the device. */
export default function WalletConnectRequest() {
  const { c } = useTheme();
  const req = useWalletConnect((s) => s.requests[0] ?? null);
  const { account } = usePhoneEvmAccount();
  const patchSend = useSend((s) => s.patch);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const nets = useQuery({ queryKey: ["live", "networks-raw"], queryFn: ({ signal }) => chain.networks({ signal }) });

  const chainId = req ? chainIdOf(req.chainId) : null;
  const network = nets.data?.find((n) => n.family === "evm" && n.chainId === chainId && n.transactable) ?? null;

  // Parse once per request; malformed requests are answered with an error, never guessed at.
  const parsed = useMemo(() => {
    if (!req) return null;
    try {
      if (req.method === "personal_sign") return { kind: "message" as const, v: readPersonalSign(req.params) };
      if (req.method === "eth_signTypedData_v4") return { kind: "typed" as const, v: readTypedData(req.params, chainId ? [chainId] : []) };
      if (req.method === "eth_sendTransaction") return { kind: "tx" as const, v: readSendTransaction(req.params) };
      return { kind: "unsupported" as const };
    } catch (e) {
      return { kind: "invalid" as const, error: (e as Error).message };
    }
  }, [req, chainId]);

  // Unsupported or malformed requests are refused straight away.
  useEffect(() => {
    if (!req || !parsed) return;
    if (parsed.kind === "unsupported") void respondError(req.topic, req.id, "unsupported");
    if (parsed.kind === "invalid") void respondError(req.topic, req.id, "invalid", parsed.error);
  }, [req, parsed]);

  const signerAddress = parsed?.kind === "message" || parsed?.kind === "typed" ? parsed.v.address : parsed?.kind === "tx" ? parsed.v.from : null;
  const wrongAccount = !!account && !!signerAddress && !same(account.address, signerAddress);

  // eth_sendTransaction: priced and analysed by PAYZEN (testnets only), reviewed here.
  const prep = useQuery<PreparedCall>({
    queryKey: ["wc-prepare", req?.id],
    queryFn: () => {
      const tx = (parsed as { kind: "tx"; v: ReturnType<typeof readSendTransaction> }).v;
      return txs.prepareCall({ accountId: account!.accountId, networkId: network!.id, to: tx.to, data: tx.data, valueBase: tx.valueBase, origin: req!.peer.url });
    },
    enabled: parsed?.kind === "tx" && !!account && !!network && !wrongAccount,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });

  if (!req) return <Screen title="Request" nav="close"><EmptyState title="No pending requests" body="Requests from connected apps appear here." action={{ label: "Connections", onPress: () => router.replace("/walletconnect") }} /></Screen>;

  const reject = async () => {
    setBusy(true);
    await respondError(req.topic, req.id, "rejected").catch(() => undefined);
    setBusy(false);
    if (!useWalletConnect.getState().requests.length) router.back();
  };

  const approve = async () => {
    if (!account || !parsed) return;
    setBusy(true);
    setError(null);
    try {
      if (parsed.kind === "message") {
        await respond(req.topic, req.id, await signAppMessage(account.walletId, account.address, { raw: parsed.v.hex as `0x${string}` }));
      } else if (parsed.kind === "typed") {
        if (parsed.v.chainId !== null && parsed.v.chainId !== chainId) throw new IntentMismatchError("it's for a different network than this request");
        await respond(req.topic, req.id, await signAppTypedData(account.walletId, account.address, parsed.v.data));
      } else if (parsed.kind === "tx" && prep.data) {
        const u = prep.data.unsignedTransaction;
        // The prepared transaction must be exactly the app's request: target, calldata, value, chain.
        const signed = await signEvmCall(account.walletId, u, { from: account.address, to: parsed.v.to, data: parsed.v.data, value: BigInt(parsed.v.valueBase), chainId });
        const tx = await txs.submit({ intentId: prep.data.intentId, signedTransaction: signed }, idempotencyKey());
        await respond(req.topic, req.id, tx.hash);
        patchSend({ submitted: mapTx(tx) });
        haptic.success();
        router.replace({ pathname: "/send/status", params: { id: tx.id } });
        return;
      }
      haptic.success();
      if (!useWalletConnect.getState().requests.length) router.back();
    } catch (e) {
      setError(e instanceof IntentMismatchError ? e.message : e instanceof KeyringError ? (e.code === "AUTH_CANCELLED" ? "Cancelled. Nothing was signed." : e.message) : e instanceof ApiError ? errorMessage(e) : "Couldn't complete this request. Nothing was signed.");
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  const title = parsed?.kind === "message" ? "Sign message" : parsed?.kind === "typed" ? "Sign data" : parsed?.kind === "tx" ? "Send transaction" : "Request";
  const needsAck = parsed?.kind === "typed" && parsed.v.dangerous;
  const notOk = !account || wrongAccount || (parsed?.kind === "tx" && (!network || !prep.data)) || (needsAck && !ack) || parsed?.kind === "invalid" || parsed?.kind === "unsupported";

  return (
    <Screen
      title={title}
      nav="close"
      onBack={reject}
      footer={
        <>
          <Button label="Approve" icon={<Fingerprint size={18} color={c.onAccent} />} onPress={approve} loading={busy} disabled={notOk || busy} accessibilityHint="Asks for Face ID, fingerprint or passcode, then signs on this phone" />
          <Button label="Reject" variant="ghost" onPress={reject} disabled={busy} />
        </>
      }
    >
      <Card style={{ gap: 2, marginBottom: space.lg }}>
        <Txt v="body">{req.peer.name}</Txt>
        <Txt v="caption" c="textSecondary" selectable>
          {req.peer.url} · {chainLabel(req.chainId)}
        </Txt>
      </Card>
      {req.verify.isScam || req.verify.validation === "INVALID" ? (
        <View style={{ marginBottom: space.md }}>
          <Notice tone="danger" title="Likely scam">This request doesn't come from the app it claims to be. Reject it.</Notice>
        </View>
      ) : null}
      {wrongAccount ? <Notice tone="danger">This request is for a different account than the one connected from this phone.</Notice> : null}
      {parsed?.kind === "invalid" ? <Notice tone="danger">{`Refused: ${parsed.error}`}</Notice> : null}
      {parsed?.kind === "unsupported" ? <Notice tone="info">{`PAYZEN doesn't support "${req.method}". Allowed: ${WC_METHODS.join(", ")}. The app was told.`}</Notice> : null}

      {parsed?.kind === "message" ? (
        <Card style={{ gap: space.sm }}>
          <Txt v="caption" c="textSecondary">
            Message
          </Txt>
          {parsed.v.text !== null ? (
            <Txt v="mono" selectable>
              {parsed.v.text}
            </Txt>
          ) : (
            <>
              <Notice tone="warning">This message isn't readable text. Signing unreadable data can authorise things you can't see. Only continue if you know exactly what it is.</Notice>
              <Txt v="monoSmall" selectable>
                {parsed.v.hex}
              </Txt>
            </>
          )}
          <Txt v="caption" c="textTertiary">
            Signing a message doesn't send a transaction or cost a fee.
          </Txt>
        </Card>
      ) : null}

      {parsed?.kind === "typed" ? (
        <View style={{ gap: space.md }}>
          {parsed.v.warnings.map((w) => (
            <Notice key={w} tone={parsed.v.dangerous ? "danger" : "warning"}>
              {w}
            </Notice>
          ))}
          <TransactionSummary
            rows={[
              { label: "Type", value: parsed.v.data.primaryType },
              { label: "App domain", value: String(parsed.v.data.domain?.name ?? "—") },
              { label: "Network", value: parsed.v.chainId ? chainLabel(`eip155:${parsed.v.chainId}`) : "Not specified" },
              ...(parsed.v.verifyingContract ? [{ label: "Contract", value: parsed.v.verifyingContract }] : []),
            ]}
          />
          <Card>
            <Txt v="monoSmall" selectable>
              {JSON.stringify(parsed.v.data.message, null, 2).slice(0, 4000)}
            </Txt>
          </Card>
          {needsAck ? (
            <Card style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
              <Txt v="small" style={{ flex: 1 }}>
                I understand this signature can let the app move my tokens.
              </Txt>
              <Switch value={ack} onValueChange={setAck} trackColor={{ true: c.accent, false: c.surfaceHigh }} thumbColor="#fff" accessibilityLabel="I understand this signature can let the app move my tokens" />
            </Card>
          ) : null}
        </View>
      ) : null}

      {parsed?.kind === "tx" ? (
        !network ? (
          <Notice tone="danger">{`${chainLabel(req.chainId)} isn't enabled on PAYZEN (mainnets are disabled). Reject this request.`}</Notice>
        ) : prep.isLoading ? (
          <Card style={{ gap: space.sm }}>
            <Skeleton w="40%" />
            <Skeleton />
            <Skeleton w="70%" />
          </Card>
        ) : prep.error ? (
          <Notice tone="danger" title="Can't prepare this transaction">
            {errorMessage(prep.error)}
          </Notice>
        ) : prep.data ? (
          <View style={{ gap: space.md }}>
            <TransactionSummary
              rows={[
                { label: "Contract / recipient", value: prep.data.review.to },
                { label: "Sends", value: `${prep.data.review.value.formatted} ${prep.data.review.value.symbol}` },
                { label: "Function", value: prep.data.review.data.selector ?? "Plain transfer", sub: `${prep.data.review.data.bytes} bytes of data` },
                { label: "Network fee", value: `≈ ${prep.data.review.fee.expected} ${prep.data.review.fee.symbol}`, sub: `Up to ${prep.data.review.fee.max} ${prep.data.review.fee.symbol} · estimate` },
                { label: "Network", value: prep.data.review.network.name },
              ]}
            />
            <CopilotPanel a={prep.data.analysis} />
          </View>
        ) : null
      ) : null}

      {error ? (
        <View style={{ marginTop: space.md }}>
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}
    </Screen>
  );
}
