"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, Check, KeyRound, LogOut, Radar, ShieldCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState, Pill, RiskBadge, Switch } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { TokenBadge } from "@/components/ui/token-badge";
import { CopilotReview, ErrorNote, SignAndSubmit, TxProgress } from "@/components/app/live-tx";
import { TwoStepCard } from "@/components/app/security/two-step-card";
import { errorMessage } from "@/lib/api/client";
import { securityApi, walletsApi } from "@/lib/api/endpoints";
import { Field, Input } from "@/components/ui/primitives";
import { signOwnershipMessage } from "@/lib/wallet/vault-store";
import type { PreparedRevoke, TransactionDto } from "@/lib/api/types";
import { getNetwork } from "@/lib/data/catalog";
import { formatAmount, shortAddress, timeAgo } from "@/lib/format";
import { scanSummary } from "@/lib/live/scan-summary";
import { useLive } from "@/lib/live/session";
import { usePrefs } from "@/lib/store/prefs";
import { toast } from "@/lib/store/toast";
import { useWallet } from "@/lib/store/wallet";
import type { TokenApproval } from "@/lib/types";
import { revokeIntent, type SigningIntent } from "@/lib/wallet/intent";
import { hasVault } from "@/lib/wallet/vault-store";

const BASIS: Record<string, string> = {
  verified: "checked by PAYZEN",
  verified_onchain: "read from the blockchain",
  self_reported: "your confirmation",
  heuristic: "a pattern, not proof",
};
const basisLabel = (b: string) => BASIS[b] ?? b.replace(/_/g, " ");
import { cn } from "@/lib/utils";

/** Live overview: the backend's checklist (each item says what it's based on), Safe Mode and sessions. No score. */
export function LiveOverview() {
  const overview = useLive((s) => s.securityOverview);
  const sessions = useLive((s) => s.sessions);
  const safeMode = usePrefs((p) => p.safeMode);
  const setSafeMode = usePrefs((p) => p.setSafeMode);
  const [busy, setBusy] = useState<string | null>(null);

  const saveSafeMode = (v: boolean) => {
    setSafeMode(v); // saved to the account by the live settings sync
    toast.success(v ? "Safe Mode on" : "Safe Mode off");
  };

  const endSession = async (id: string | "others") => {
    setBusy(id);
    try {
      if (id === "others") await securityApi.revokeOtherSessions();
      else await securityApi.revokeSession(id);
      toast.success(id === "others" ? "Signed out everywhere else" : "Session ended");
      await useLive.getState().sync(["security"]);
    } catch (e) {
      toast.danger("Couldn't end the session", errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const items = overview?.checklist ?? [];
  const passed = items.filter((i) => i.ok).length;
  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <Card tone="dark" className="pz-dots p-6">
        <p className="relative text-[13px] text-silver">Security checklist</p>
        <p className="relative mt-3 text-[30px] font-medium tracking-display">{overview ? `${passed} of ${items.length}` : "…"}</p>
        <p className="relative text-[13px] text-silver">checks passed. Each one shows what it&apos;s based on; PAYZEN doesn&apos;t invent a score.</p>
        <div className="relative mt-6 rounded-2xl bg-white/[0.06] p-4">
          <Switch checked={safeMode} onChange={(v) => void saveSafeMode(v)} label="Safe Mode" description="Asks you to type SEND for new recipients and risky transfers." tone="dark" />
        </div>
        {overview && <p className="relative mt-4 text-[12px] text-silver">{overview.note}</p>}
      </Card>
      <div className="space-y-4">
        <Card className="p-5">
          <CardHeader title="Checklist" subtitle="Live from your account and the chain" />
          <ul className="mt-3 space-y-2">
            {items.map((i) => (
              <li key={i.id} className="flex items-start gap-3 rounded-2xl bg-card p-3.5 shadow-sm">
                <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", i.ok ? "bg-emerald/12 text-emerald-deep" : "bg-warning/12 text-warning")}>{i.ok ? <Check className="size-4" /> : <TriangleAlert className="size-4" />}</span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-medium text-ink">{i.detail}</span>
                  <span className="text-[12px] text-ink-muted">Based on: {basisLabel(i.basis)}</span>
                </span>
              </li>
            ))}
            {!items.length && <li className="py-4 text-center text-[13px] text-ink-muted">Loading checks…</li>}
          </ul>
        </Card>
        <TwoStepCard />
        <Card className="p-5">
          <CardHeader
            title="Signed-in sessions"
            subtitle={`${sessions.length} active`}
            action={
              sessions.length > 1 ? (
                <Button size="sm" variant="soft" leading={<LogOut />} loading={busy === "others"} onClick={() => void endSession("others")}>
                  Sign out others
                </Button>
              ) : undefined
            }
          />
          <ul className="mt-3 space-y-2">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-2xl bg-card p-3.5 shadow-sm">
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium text-ink">
                    {s.device?.name ?? "Unknown device"} {s.current && <Pill tone="emerald">This session</Pill>}
                  </span>
                  <span className="text-[12px] text-ink-muted" suppressHydrationWarning>
                    Last active {timeAgo(s.lastSeenAt)}
                    {s.ipPrefix ? ` · network ${s.ipPrefix}` : ""}
                  </span>
                </span>
                {!s.current && (
                  <Button size="sm" variant="ghost" loading={busy === s.id} onClick={() => void endSession(s.id)}>
                    End
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

/** Live Approval Firewall: on-chain scan, and revoke as a real signed transaction. */
export function LiveApprovals() {
  const approvals = useWallet((s) => s.approvals);
  const walletDtos = useLive((s) => s.walletDtos);
  const networks = useLive((s) => s.networks);
  const [scanning, setScanning] = useState(false);
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const [active, setActive] = useState<TokenApproval | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [prepared, setPrepared] = useState<PreparedRevoke | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [submitted, setSubmitted] = useState<TransactionDto | null>(null);
  const evmNets = networks.filter((n) => n.transactable && n.family === "evm");
  const account = walletDtos.flatMap((w) => w.accounts.map((a) => ({ walletId: w.id, ...a }))).find((a) => a.family === "evm") ?? null;

  const scan = async () => {
    if (!account) return;
    setScanning(true);
    setUnchecked([]);
    let found = 0;
    const failed: string[] = [];
    for (const n of evmNets) {
      try {
        const r = await securityApi.scanApprovals({ accountId: account.id, networkId: n.id });
        found += r.discovered;
      } catch {
        failed.push(n.name); // one network failing doesn't stop the others
      }
    }
    await useLive.getState().sync(["security"]);
    setUnchecked(failed);
    setScanning(false);
    const summary = scanSummary(found, evmNets.length, failed);
    toast[summary.tone](summary.title, summary.description);
  };

  const open = async (a: TokenApproval) => {
    setActive(a);
    setPrepared(null);
    setSubmitted(null);
    setErr(null);
    setPreparing(true);
    try {
      setPrepared(await securityApi.prepareRevoke(a.id));
    } catch (e) {
      setErr(e);
    } finally {
      setPreparing(false);
    }
  };
  const close = () => {
    setActive(null);
    setPrepared(null);
    setSubmitted(null);
  };

  // A revoke signs exactly the removal call for the approval's kind, whatever the API prepared.
  const revoke: { intent: SigningIntent | null; err: unknown } = { intent: null, err: null };
  if (prepared && active && account) {
    try {
      revoke.intent = revokeIntent({ from: account.address, networkId: active.liveNetworkId ?? "", kind: active.kind, token: active.tokenAddress ?? "", spender: active.spenderAddress, maxFee: prepared.fee.max });
    } catch (e) {
      revoke.err = e;
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-[17px] font-medium tracking-snug">
              <ShieldCheck className="size-5 text-emerald-deep" /> Approval Firewall
            </p>
            <p className="mt-1 max-w-xl text-[13.5px] text-ink-soft">Approvals let apps spend your tokens or move your NFTs, directly or through Permit2. Revoking is an on-chain transaction you sign; an approval disappears only once the chain shows it removed.</p>
          </div>
          <Button size="sm" variant="secondary" leading={<Radar />} loading={scanning} disabled={!account} onClick={() => void scan()}>
            Scan for approvals
          </Button>
        </div>
      </Card>
      {unchecked.length > 0 && (
        <p role="status" className="flex gap-3 rounded-2xl bg-warning/10 p-3.5 text-[13px] text-ink-soft">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          These networks couldn&apos;t be checked: {unchecked.join(", ")}. Approvals there may be missing from this list.
        </p>
      )}
      {approvals.length === 0 ? (
        <Card>
          <EmptyState icon={ShieldCheck} title={unchecked.length ? "Nothing to show yet" : "No active approvals found"} body="Scan the supported testnets to check this wallet's token, NFT and Permit2 approvals." />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {approvals.map((a) => (
            <Card key={a.id} tone="white" className={cn("p-4", a.risk === "high" && "ring-1 ring-danger/30")}>
              <div className="flex items-start gap-3">
                <TokenBadge symbol={a.symbol} size={40} network={a.network} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[14.5px] font-medium text-ink">
                    {a.spender} {a.verified && <BadgeCheck className="size-4 text-emerald-deep" aria-label="Known contract" />}
                  </p>
                  <p className="font-mono text-[11.5px] text-ink-muted">
                    {shortAddress(a.spenderAddress)} · {getNetwork(a.network).name}
                  </p>
                </div>
                <RiskBadge risk={a.risk} />
              </div>
              <p className={cn("mt-3 text-[13px] font-medium", a.allowance === null || a.kind === "nft_operator" ? "text-danger" : "text-ink")}>
                {a.kind === "nft_operator" ? "Can move every NFT in this collection" : `${a.kind === "permit2" ? "Permit2 limit" : "Spending limit"}: ${a.allowance === null ? "Unlimited" : formatAmount(a.allowance, a.symbol)}`}
              </p>
              {a.reason && <p className="mt-1 text-[12.5px] text-ink-soft">{a.reason}</p>}
              <Button className="mt-3" size="sm" variant="destructive" onClick={() => void open(a)}>
                Revoke
              </Button>
            </Card>
          ))}
        </div>
      )}
      <p className="text-[12px] text-ink-muted">Lowering a limit (instead of revoking) isn&apos;t supported yet. Revoke here, then approve a smaller amount from the app that needs it.</p>

      <Sheet open={!!active} onClose={close} title="Revoke approval" description={active ? `${active.spender} · ${active.symbol} on ${getNetwork(active.network).name}` : undefined}>
        <div className="space-y-4">
          {preparing && <div className="pz-skeleton h-40 rounded-2xl" aria-label="Preparing the revoke transaction" />}
          <ErrorNote err={err} />
          {prepared && !submitted && account && (
            <>
              <CopilotReview analysis={prepared.analysis} />
              <p className="text-[13px] text-ink-soft">
                Network fee estimate: {prepared.fee.expected} {prepared.fee.symbol} (max {prepared.fee.max}). {prepared.note}
              </p>
              {revoke.intent ? (
                <SignAndSubmit walletId={account.walletId} intent={revoke.intent} intentId={prepared.intentId} unsigned={prepared.unsignedTransaction} expiresAt={prepared.expiresAt} label="Sign and revoke" onSubmitted={setSubmitted} />
              ) : (
                <ErrorNote err={revoke.err} />
              )}
            </>
          )}
          {submitted && (
            <TxProgress
              initial={submitted}
              onFinal={(t) => {
                void useLive.getState().sync(["security", "transactions"]);
                if (t.uiStatus === "confirmed") toast.success("Approval revoked", "Confirmed on-chain.");
              }}
            />
          )}
        </div>
      </Sheet>
    </div>
  );
}

/** Live backup status, plus whether this browser holds each wallet's encrypted keys. */
/** Signs the server's challenge on this device (EIP-191) to prove the address is yours. Authorises nothing. */
function ProveOwnership({ walletId, account, onDone }: { walletId: string; account: { id: string; address: string }; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const prove = async () => {
    setBusy(true);
    setErr(null);
    try {
      const c = await walletsApi.ownershipChallenge(walletId, account.id);
      const signature = await signOwnershipMessage(walletId, pw, c.message, { address: account.address, accountId: account.id });
      await walletsApi.ownershipProof(walletId, account.id, { challengeId: c.challengeId, signature });
      toast.success("Ownership proven", "PAYZEN verified the signature. Nothing was authorised or moved.");
      setOpen(false);
      onDone();
    } catch (e) {
      setErr(e);
    } finally {
      setPw("");
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Prove ownership
      </Button>
      <Sheet open={open} onClose={() => !busy && setOpen(false)} title="Prove you own this address" description="Sign a one-time message on this device. It can't move funds or approve anything.">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (pw) void prove();
          }}
        >
          <Field label="Wallet password" htmlFor="own-pw">
            <Input id="own-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
          </Field>
          <ErrorNote err={err} />
          <Button type="submit" block loading={busy} disabled={!pw}>
            Sign message
          </Button>
        </form>
      </Sheet>
    </>
  );
}

export function LiveRecovery() {
  const wallets = useWallet((s) => s.wallets);
  const walletDtos = useLive((s) => s.walletDtos);
  const [local, setLocal] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let alive = true;
    void Promise.all(wallets.map(async (w) => [w.id, await hasVault(w.id)] as const)).then((pairs) => alive && setLocal(Object.fromEntries(pairs)));
    return () => {
      alive = false;
    };
  }, [wallets]);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <Card className="p-5">
        <CardHeader title="Backup and keys" subtitle="PAYZEN never stores recovery phrases" />
        <ul className="mt-3 space-y-2">
          {wallets.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-card p-3.5 shadow-sm">
              <span className={cn("grid size-9 place-items-center rounded-full", w.backedUp ? "bg-emerald/12 text-emerald-deep" : "bg-warning/12 text-warning")}>{w.backedUp ? <Check className="size-4" /> : <TriangleAlert className="size-4" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium">{w.name}</span>
                <span className="text-[12.5px] text-ink-muted">
                  {w.backedUp ? "Backup confirmed" : "Not backed up"} · {local[w.id] === undefined ? "checking this browser…" : local[w.id] ? "keys in this browser (encrypted)" : "keys not in this browser"}
                </span>
              </span>
              {local[w.id] === false ? (
                <Button size="sm" variant="secondary" href="/onboarding/import">
                  Import here
                </Button>
              ) : walletDtos.find((d) => d.id === w.id)?.accounts.some((a) => a.family === "evm" && !a.ownershipVerified) ? (
                <ProveOwnership walletId={w.id} account={walletDtos.find((d) => d.id === w.id)!.accounts.find((a) => a.family === "evm" && !a.ownershipVerified)!} onDone={() => void useLive.getState().sync(["wallets", "security"])} />
              ) : !w.backedUp ? (
                <Button size="sm" href={`/onboarding/backup?wallet=${w.id}`}>
                  Back up
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
      <Card tone="dark" className="pz-dots p-5">
        <p className="relative flex items-center gap-2 text-[17px] font-medium">
          <KeyRound className="size-5 text-mint" /> How keys work on the web
        </p>
        <ul className="relative mt-4 space-y-3 text-[13.5px] text-paper/85">
          <li>• Your recovery phrase is encrypted in this browser with your wallet password (WebCrypto AES-256-GCM).</li>
          <li>• PAYZEN only has your public address. It can&apos;t sign, move funds or reset your wallet password.</li>
          <li>• Clearing this browser&apos;s site data removes the encrypted keys. Your funds stay safe on-chain; import the phrase again to sign.</li>
          <li>• Never type your phrase into a site or share it with anyone, including PAYZEN support.</li>
        </ul>
      </Card>
    </div>
  );
}
