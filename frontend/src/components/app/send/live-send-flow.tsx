"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Check, QrCode, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Field, Input } from "@/components/ui/primitives";
import { SelectMenu } from "@/components/ui/select-menu";
import { NetworkDot, TokenBadge } from "@/components/ui/token-badge";
import { QrScanner } from "@/components/app/qr-scanner";
import { CopilotReview, ErrorNote, SignAndSubmit, TxProgress } from "@/components/app/live-tx";
import { txApi, type FeeSpeed } from "@/lib/api/endpoints";
import type { PreparedTransfer, TransactionDto } from "@/lib/api/types";
import { checkAmount, cmpDecimal } from "@/lib/live/amounts";
import { webNetworkId } from "@/lib/live/networks";
import { useLive } from "@/lib/live/session";
import { useWallet } from "@/lib/store/wallet";
import { usePrefs } from "@/lib/store/prefs";
import { shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";
import { transferIntent, type SigningIntent } from "@/lib/wallet/intent";

type Step = "details" | "review" | "tracking";
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const USERNAME = /^@[a-z0-9_]{3,20}$/i;

/**
 * Live send: details → backend-prepared review (fees, Copilot) → wallet
 * password signature on this device → backend verifies against the reviewed
 * intent and broadcasts → confirmations tracked. Nothing is shown as sent
 * until the backend reports it confirmed.
 */
export function LiveSendFlow() {
  const params = useSearchParams();
  const networks = useLive((s) => s.networks);
  const assets = useLive((s) => s.assets);
  const walletDtos = useLive((s) => s.walletDtos);
  const contacts = useWallet((s) => s.contacts);
  const wallets = useWallet((s) => s.wallets);
  const safeMode = usePrefs((s) => s.safeMode);

  const evmNets = useMemo(() => networks.filter((n) => n.transactable && n.family === "evm"), [networks]);
  const signable = walletDtos.filter((w) => w.accounts.some((a) => a.family === "evm") && w.kind !== "WATCH_ONLY");
  const [walletId, setWalletId] = useState(signable[0]?.id ?? "");
  const [networkId, setNetworkId] = useState(evmNets[0]?.id ?? "");
  const netAssets = useMemo(() => assets.filter((a) => a.networkId === networkId), [assets, networkId]);
  const [assetId, setAssetId] = useState<string | null>(null);
  const asset = netAssets.find((a) => a.id === assetId) ?? netAssets.find((a) => a.kind === "native") ?? netAssets[0] ?? null;
  const requestId = params.get("request");
  const [to, setTo] = useState(params.get("to") ?? "");
  const [amount, setAmount] = useState(params.get("amount") ?? "");
  const [note, setNote] = useState("");
  const [speed, setSpeed] = useState<FeeSpeed>("standard");
  const [scanOpen, setScanOpen] = useState(false);

  const [step, setStep] = useState<Step>("details");
  const [preparing, setPreparing] = useState(false);
  const [prepErr, setPrepErr] = useState<unknown>(null);
  const [prepared, setPrepared] = useState<PreparedTransfer | null>(null);
  const [submitted, setSubmitted] = useState<TransactionDto | null>(null);
  const [final, setFinal] = useState<TransactionDto | null>(null);
  const [typed, setTyped] = useState("");

  const wallet = signable.find((w) => w.id === walletId) ?? signable[0];
  const account = wallet?.accounts.find((a) => a.family === "evm") ?? null;
  const net = evmNets.find((n) => n.id === networkId) ?? null;
  const holding = wallets.find((w) => w.id === wallet?.id)?.holdings.find((h) => h.live?.networkId === networkId && h.live?.assetId === asset?.id);
  const balance = holding?.live?.amountExact ?? "0";

  const toError = !to.trim() ? null : EVM_ADDRESS.test(to.trim()) || USERNAME.test(to.trim()) ? (account && to.trim().toLowerCase() === account.address.toLowerCase() ? "That's this wallet's own address." : null) : "Enter a 0x… address (42 characters) or a PAYZEN @username.";
  const amountError = amount ? (checkAmount(amount, asset?.decimals ?? 18) ?? (cmpDecimal(amount, balance, asset?.decimals ?? 18) > 0 ? `More than your balance (${balance} ${asset?.symbol ?? ""}). Refresh balances if you just received funds.` : null)) : null;
  const canReview = requestId ? !!account : !!(wallet && account && net && asset && to.trim() && !toError && amount && !amountError);

  const prepare = async (feeSpeed: FeeSpeed = speed) => {
    if (!account || !net || !asset) return;
    setPreparing(true);
    setPrepErr(null);
    try {
      // Paying a request: the backend takes network, asset, recipient and amount from the request itself.
      const p = requestId
        ? await txApi.prepare({ accountId: account.id, paymentRequestId: requestId, feeSpeed })
        : await txApi.prepare({ accountId: account.id, networkId: net.id, assetId: asset.id, to: to.trim(), amount: amount.trim(), feeSpeed, note: note.trim() || undefined });
      setPrepared(p);
      setTyped("");
      setStep("review");
    } catch (e) {
      setPrepErr(e);
    } finally {
      setPreparing(false);
    }
  };

  const needsTyped = safeMode && !!prepared && (prepared.analysis.riskLevel === "high" || (prepared.review.recipient.kind === "address" && !prepared.analysis.destination.knownContact && !prepared.analysis.destination.previouslyPaid));

  // What this screen signs against: the user's own input, checked again inside the signer.
  let sendIntent: SigningIntent | null = null;
  let intentErr: unknown = null;
  if (prepared && account) {
    try {
      const networkId = requestId ? prepared.review.network.id : (net?.id ?? "");
      sendIntent = transferIntent({
        from: account.address,
        networkId,
        typed: requestId ? null : { to, amount },
        asset: assets.find((a) => a.id === prepared.review.asset.id && a.networkId === networkId) ?? null,
        review: prepared.review,
      });
    } catch (e) {
      intentErr = e;
    }
  }

  if (!wallet || !account)
    return (
      <Card className="mx-auto max-w-xl p-7 text-center">
        <p className="text-[16px] font-medium text-ink">No wallet can sign here</p>
        <p className="mt-1 text-[13.5px] text-ink-muted">Create or import a wallet in this browser to send. Watch-only wallets can&apos;t sign.</p>
        <Button className="mt-4" href="/onboarding/import" variant="secondary">
          Import a wallet
        </Button>
      </Card>
    );

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Send</h1>
          <p className="text-[14px] text-ink-muted">Testnets only. You sign on this device; PAYZEN verifies and broadcasts.</p>
        </div>
        <ol className="flex items-center gap-2 text-[12.5px]" aria-label="Progress">
          {(["details", "review", "tracking"] as Step[]).map((s, i) => {
            const idx = ["details", "review", "tracking"].indexOf(step);
            return (
              <li key={s} aria-current={s === step ? "step" : undefined} className={cn("flex h-7 items-center gap-1.5 rounded-full px-3 font-medium", i < idx ? "bg-emerald/12 text-emerald-deep" : i === idx ? "bg-obsidian text-paper" : "bg-mist text-ink-muted")}>
                {i < idx ? <Check className="size-3.5" /> : <span className="font-mono">{i + 1}</span>}
                {s === "details" ? "Details" : s === "review" ? "Review & sign" : "Status"}
              </li>
            );
          })}
        </ol>
      </div>

      <Card tone="white" className="p-5 sm:p-7">
        {step === "details" && requestId && (
          <div className="space-y-4">
            <div className="rounded-[1.5rem] bg-mist p-5">
              <p className="text-[12px] font-medium uppercase tracking-eyebrow text-ink-muted">Paying a request</p>
              <p className="mt-1 text-[18px] font-medium text-ink">
                {amount} {params.get("asset") ?? ""} to {to}
              </p>
              <p className="mt-1 text-[13px] text-ink-muted">PAYZEN prepares the exact transfer from the request: network, recipient and amount can&apos;t be changed here.</p>
            </div>
            <Field label="Pay from wallet" htmlFor="lr-pay-wallet" hint={shortAddress(account.address)}>
              <SelectMenu id="lr-pay-wallet" value={wallet.id} onChange={setWalletId} options={signable.map((w) => ({ value: w.id, label: w.name }))} />
            </Field>
            <ErrorNote err={prepErr} />
            <Button block arrow loading={preparing} onClick={() => void prepare()}>
              Review payment
            </Button>
          </div>
        )}

        {step === "details" && !requestId && (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (canReview) void prepare();
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From wallet" htmlFor="ls-wallet" hint={shortAddress(account.address)}>
                <SelectMenu id="ls-wallet" value={wallet.id} onChange={setWalletId} options={signable.map((w) => ({ value: w.id, label: w.name }))} />
              </Field>
              <Field label="Network" htmlFor="ls-net">
                <SelectMenu
                  id="ls-net"
                  value={networkId}
                  onChange={(v) => {
                    setNetworkId(v);
                    setAssetId(null);
                  }}
                  options={evmNets.map((n) => ({ value: n.id, label: n.name }))}
                />
              </Field>
            </div>

            <Field
              label="Send to"
              htmlFor="ls-to"
              error={toError ?? undefined}
              hint="Wallet address or PAYZEN @username"
              trailing={
                <button type="button" onClick={() => setScanOpen(true)} className="inline-flex items-center gap-1 text-[13px] font-medium text-ink hover:text-emerald-deep">
                  <QrCode className="size-4" /> Scan QR
                </button>
              }
            >
              <Input id="ls-to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="0x… or @username" autoComplete="off" spellCheck={false} className="font-mono text-[14px]" aria-invalid={!!toError} />
            </Field>
            {contacts.length > 0 && (
              <div className="flex flex-wrap gap-2" aria-label="Contacts">
                {contacts.slice(0, 6).map((c) => (
                  <button key={c.id} type="button" onClick={() => setTo(c.handle ? `@${c.handle}` : c.address)} className="rounded-full bg-mist px-3 py-1.5 text-[12.5px] font-medium text-ink-soft hover:text-ink">
                    {c.name}
                  </button>
                ))}
              </div>
            )}

            <div>
              <p className="mb-2 text-[13px] font-medium text-ink-soft">Asset on {net?.name}</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Asset">
                {netAssets.map((a) => {
                  const bal = wallets.find((w) => w.id === wallet.id)?.holdings.find((h) => h.live?.assetId === a.id)?.live?.amountExact ?? "0";
                  const active = a.id === asset?.id;
                  return (
                    <button key={a.id} type="button" role="radio" aria-checked={active} onClick={() => setAssetId(a.id)} className={cn("flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-[13.5px] font-medium ring-1 transition-colors", active ? "bg-obsidian text-paper ring-obsidian" : "bg-card text-ink ring-ink/10 hover:bg-mist")}>
                      <TokenBadge symbol={a.symbol} size={24} />
                      {a.symbol}
                      <span className={active ? "text-silver" : "text-ink-muted"}>{bal}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <Field label={`Amount (${asset?.symbol ?? ""})`} htmlFor="ls-amount" error={amountError ?? undefined} hint={`Available: ${balance} ${asset?.symbol ?? ""}. Test tokens have no market value.`}>
              <Input id="ls-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.0" autoComplete="off" aria-invalid={!!amountError} />
            </Field>

            <Field label="Note (optional, only visible to you)" htmlFor="ls-note">
              <Input id="ls-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} placeholder="e.g. Dinner split" />
            </Field>

            <ErrorNote err={prepErr} />
            <Button type="submit" block arrow loading={preparing} disabled={!canReview}>
              Review transaction
            </Button>
            <p className="text-center text-[12px] text-ink-muted">PAYZEN prepares the exact transaction and live network fee next. Nothing is signed yet.</p>
          </form>
        )}

        {step === "review" && prepared && (
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-[1.75rem] bg-mist px-4 py-6 text-center">
              {net && webNetworkId(net.key) && <TokenBadge symbol={prepared.review.asset.symbol} size={48} network={webNetworkId(net.key)!} />}
              <p className="mt-3 text-[32px] font-medium leading-none tracking-display text-ink">
                {prepared.review.amount.formatted} {prepared.review.asset.symbol}
              </p>
              <p className="mt-2 text-[14px] text-ink">
                to <span className="font-medium">{prepared.review.recipient.label ?? shortAddress(prepared.review.to)}</span>
              </p>
              <p className="mt-1 text-[12px] text-ink-muted">Test tokens on {prepared.review.network.name}: no market value</p>
            </div>

            <CopilotReview analysis={prepared.analysis} />

            <dl className="divide-y divide-line rounded-[1.75rem] bg-card px-5 shadow-[var(--shadow-card)]">
              {[
                ["From", `${wallet.name} · ${shortAddress(prepared.review.from)}`],
                ["Recipient address", <span key="a" className="break-all font-mono text-[12.5px]">{prepared.review.to}</span>],
                ["Network", <span key="n" className="inline-flex items-center gap-1.5">{net && webNetworkId(net.key) && <NetworkDot id={webNetworkId(net.key)!} size={14} />}{prepared.review.network.name}</span>],
                ["Balance after", `${prepared.review.balance.afterAmount} ${prepared.review.asset.symbol}`],
              ].map(([k, v]) => (
                <div key={String(k)} className="flex items-start justify-between gap-4 py-3 text-[14px]">
                  <dt className="shrink-0 text-ink-muted">{k}</dt>
                  <dd className="text-right text-ink">{v}</dd>
                </div>
              ))}
            </dl>

            <div>
              <p className="mb-2 text-[13px] font-medium text-ink-soft">
                Network fee estimate <span className="font-normal text-ink-muted">(paid to {prepared.review.network.name} validators, not PAYZEN)</span>
              </p>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Fee speed">
                {prepared.review.fee.options.map((o) => (
                  <button
                    key={o.speed}
                    type="button"
                    role="radio"
                    aria-checked={o.speed === prepared.review.fee.chosen}
                    disabled={preparing}
                    onClick={() => {
                      if (o.speed === prepared.review.fee.chosen) return;
                      setSpeed(o.speed as FeeSpeed);
                      void prepare(o.speed as FeeSpeed);
                    }}
                    className={cn("rounded-2xl p-3 text-left ring-1 transition-colors", o.speed === prepared.review.fee.chosen ? "bg-obsidian text-paper ring-obsidian" : "bg-card ring-ink/10 hover:bg-mist")}
                  >
                    <span className="block text-[12.5px] font-medium capitalize">{o.speed}</span>
                    <span className="block text-[13px] tabular">
                      {o.expected} {prepared.review.fee.symbol}
                    </span>
                    <span className={cn("block text-[11px]", o.speed === prepared.review.fee.chosen ? "text-silver" : "text-ink-muted")}>max {o.max}</span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11.5px] text-ink-muted">{prepared.review.fee.method}. Changing speed prepares the transaction again.</p>
            </div>

            {needsTyped && (
              <Field label={<span className="flex items-center gap-1.5"><ShieldCheck className="size-4 text-emerald-deep" /> Safe Mode: type SEND to confirm</span>} htmlFor="ls-typed" hint="Safe Mode asks for this on new recipients and risky transfers.">
                <Input id="ls-typed" value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} placeholder="SEND" autoComplete="off" />
              </Field>
            )}

            {!sendIntent ? (
              <ErrorNote err={intentErr} />
            ) : (
              <SignAndSubmit
                walletId={wallet.id}
                intent={sendIntent}
                intentId={prepared.intentId}
                unsigned={prepared.unsignedTransaction}
                expiresAt={prepared.expiresAt}
                label="Sign and send"
                disabled={(needsTyped && typed !== "SEND") || preparing}
                onSubmitted={(tx) => {
                  setSubmitted(tx);
                  setStep("tracking");
                  void useLive.getState().sync(["transactions", "notifications"]);
                }}
              />
            )}
            <Button variant="soft" leading={<ArrowLeft />} onClick={() => setStep("details")}>
              Edit details
            </Button>
          </div>
        )}

        {step === "tracking" && submitted && (
          <div className="space-y-5">
            <div className="text-center">
              <span className={cn("mx-auto grid size-14 place-items-center rounded-full", final?.uiStatus === "confirmed" ? "bg-emerald/15" : final?.uiStatus === "failed" ? "bg-danger/10" : "bg-mist")}>
                {final?.uiStatus === "confirmed" ? <Check className="size-7 text-emerald-deep" strokeWidth={2.6} /> : final?.uiStatus === "failed" ? <XCircle className="size-7 text-danger" /> : <span className="size-6 animate-spin rounded-full border-2 border-emerald/30 border-t-emerald" />}
              </span>
              <h2 className="mt-3 text-[22px] font-medium tracking-heading text-ink" role="status">
                {final?.uiStatus === "confirmed" ? "Transfer confirmed" : final?.uiStatus === "failed" ? "Transfer failed" : "Waiting for the network"}
              </h2>
              <p className="text-[14px] text-ink-muted">
                {submitted.amount.formatted} {submitted.asset.symbol} to {shortAddress(submitted.to)} on {submitted.networkName}
              </p>
            </div>
            <TxProgress
              initial={submitted}
              onFinal={(t) => {
                setFinal(t);
                void useLive.getState().refreshBalances();
              }}
            />
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  setStep("details");
                  setPrepared(null);
                  setSubmitted(null);
                  setFinal(null);
                  setAmount("");
                }}
              >
                Send another
              </Button>
              <Button className="flex-1" href="/activity">
                Activity
              </Button>
            </div>
          </div>
        )}
      </Card>
      <QrScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onResult={(v) => {
          setScanOpen(false);
          // Accept a bare address or an EIP-681 "ethereum:0x…" URI; anything else is shown for the user to check.
          const m = v.match(/0x[0-9a-fA-F]{40}/);
          setTo(m ? m[0] : v);
        }}
      />
    </div>
  );
}
