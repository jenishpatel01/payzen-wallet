import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Fingerprint, Stamp } from "lucide-react-native";
import { ApiError, errorMessage, idempotencyKey } from "@/lib/api/client";
import { security, txs } from "@/lib/api/endpoints";
import type { CopilotAnalysis } from "@/lib/api/types";
import { shortAddress, token } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { IntentMismatchError, KeyringError, keyringSupported, signEvmCall } from "@/lib/wallet/keyring";
import { revokeCall } from "@/lib/wallet/chains/evm";
import { useApp } from "@/store/app";
import { useSend } from "@/store/session";
import { space, useTheme } from "@/theme";
import { Button, Card, EmptyState, ErrorState, ListSkeleton, Notice, Pill, Screen, Segmented, Sheet, Txt } from "@/components/ui";
import { CopilotPanel } from "@/components/wallet";
import { useSecurity } from "@/data/hooks";
import { mapTx } from "@/data/live";
import type { ApprovalItem } from "@/data/types";

/** Approval Firewall: token allowances, NFT operators and Permit2 allowances read from chain; revoking is a real on-chain transaction. */
export default function Approvals() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const mode = useApp((s) => s.mode);
  const activeWalletId = useApp((s) => s.activeWalletId);
  const patchSend = useSend((s) => s.patch);
  const q = useSecurity();
  const [filter, setFilter] = useState<"active" | "unlimited" | "all">("active");
  const [target, setTarget] = useState<ApprovalItem | null>(null);
  const [prep, setPrep] = useState<{ intentId: string; unsignedTransaction: Record<string, unknown>; analysis: CopilotAnalysis; fee: { symbol: string; expected: string; max: string } } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const list = (q.data?.approvals ?? []).filter((a) => filter === "all" || (a.status === "active" && (filter === "active" || a.unlimited)));

  const open = async (a: ApprovalItem) => {
    setTarget(a);
    setPrep(null);
    setErr(null);
    if (mode !== "live") return;
    setBusy(true);
    try {
      setPrep(await security.prepareRevoke(a.id));
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const sign = async () => {
    if (!prep || !activeWalletId) return;
    setBusy(true);
    setErr(null);
    try {
      // The phone builds the expected revoke call itself and refuses anything else.
      const u = prep.unsignedTransaction;
      const call = revokeCall(target!.kind, target!.tokenAddress, target!.spenderAddress);
      const signed = await signEvmCall(activeWalletId, u, { from: String(u.from), to: call.to, data: call.data, value: 0n });
      const tx = await txs.submit({ intentId: prep.intentId, signedTransaction: signed }, idempotencyKey());
      haptic.success();
      patchSend({ submitted: mapTx(tx) });
      setTarget(null);
      void qc.invalidateQueries({ queryKey: ["live", "security"] });
      router.push({ pathname: "/send/status", params: { id: tx.id } });
    } catch (e) {
      setErr(e instanceof IntentMismatchError ? e.message : e instanceof KeyringError ? (e.code === "AUTH_CANCELLED" ? "Cancelled. Nothing was signed." : e.message) : e instanceof ApiError ? e.message : "Couldn't revoke. Nothing was sent.");
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Approval Firewall" refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <Txt v="small" c="textSecondary" style={{ marginBottom: space.lg }}>
        Apps you've approved can move tokens from your wallet up to their allowance, or every NFT in a collection. Unlimited approvals stay open until you revoke them.
      </Txt>
      <Segmented
        variant="chips"
        value={filter}
        onChange={setFilter}
        label="Approval filter"
        options={[
          { value: "active", label: "Active" },
          { value: "unlimited", label: "Unlimited" },
          { value: "all", label: "All" },
        ]}
      />
      <View style={{ marginTop: space.lg, gap: space.sm }}>
        {q.error ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.isLoading ? (
          <ListSkeleton rows={3} />
        ) : list.length ? (
          list.map((a) => (
            <Card key={a.id} style={{ gap: space.sm }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Txt v="body">
                  {a.token} · {a.spender}
                </Txt>
                <Pill label={a.status === "revoked" ? "Revoked" : a.unlimited ? "Unlimited" : "Limited"} tone={a.status === "revoked" ? "neutral" : a.unlimited ? "negative" : "warning"} />
              </View>
              <Txt v="small" c="textSecondary">
                Allowance: {a.allowance} · {a.networkName}
              </Txt>
              <Txt v="monoSmall" c="textTertiary">
                {shortAddress(a.spenderAddress, 10, 8)}
              </Txt>
              {a.notes.map((n) => (
                <Txt key={n.code} v="caption" c={n.basis === "verified" ? "textSecondary" : "warning"}>
                  {n.basis === "verified" ? "Verified: " : "Heuristic: "}
                  {n.message}
                </Txt>
              ))}
              {a.status === "active" ? <Button label="Revoke" variant="danger" size="md" onPress={() => open(a)} /> : null}
            </Card>
          ))
        ) : (
          <EmptyState icon={<Stamp size={22} color={c.textSecondary} />} title="No approvals here" body="Allowances found by the last on-chain check appear here." />
        )}
      </View>

      <Sheet visible={!!target} onClose={() => !busy && setTarget(null)} locked={busy} title={`Revoke ${target?.token ?? ""} approval`} subtitle="This sends an on-chain transaction that removes the approval.">
        <View style={{ gap: space.md }}>
          {mode !== "live" ? (
            <Notice tone="warning">Preview: revoking needs your wallet on this phone and a PAYZEN account. Nothing can be signed here.</Notice>
          ) : busy && !prep ? (
            <ListSkeleton rows={2} />
          ) : prep ? (
            <>
              <CopilotPanel a={prep.analysis} />
              <Txt v="small" c="textSecondary">
                Network fee ≈ {token(prep.fee.expected, prep.fee.symbol)} (up to {token(prep.fee.max, prep.fee.symbol)}). The approval shows as revoked only after the chain confirms the allowance is zero.
              </Txt>
            </>
          ) : null}
          {err ? <Notice tone="danger">{err}</Notice> : null}
          <Button label={keyringSupported ? "Confirm and sign" : "Sign on your phone"} icon={<Fingerprint size={18} color={c.onAccent} />} onPress={sign} loading={busy && !!prep} disabled={mode !== "live" || !prep || !keyringSupported} />
        </View>
      </Sheet>
    </Screen>
  );
}
