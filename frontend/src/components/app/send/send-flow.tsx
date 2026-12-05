"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { SelectMenu } from "@/components/ui/select-menu";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Check,
  ChevronRight,
  Clock,
  Loader2,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  XCircle,
} from "lucide-react";
import { WaveTransition } from "@/components/ui/wave-transition";
import { Button } from "@/components/ui/button";
import { Avatar, Card, Field, Input, RiskBadge, Switch } from "@/components/ui/primitives";
import { TokenAmount } from "@/components/ui/amount";
import { NetworkDot, TokenBadge } from "@/components/ui/token-badge";
import { QrScanner } from "@/components/app/qr-scanner";
import { TransactionReceipt } from "@/components/app/receipt";
import { usePrefs } from "@/lib/store/prefs";
import { useWallet } from "@/lib/store/wallet";
import { getAsset, getNetwork } from "@/lib/data/catalog";
import { analyzeTransfer } from "@/lib/services/copilot";
import {
  awaitConfirmation,
  checkRecipient,
  estimateFees,
  submitTransfer,
  type AddressCheck,
  type FeeOption,
  type FeeSpeed,
} from "@/lib/services/transactions";
import { formatAmount, formatDuration, formatFiat, shortAddress } from "@/lib/format";
import type { NetworkId, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

type Step = "recipient" | "amount" | "review" | "pending" | "success" | "failed";

/** Pale mint + soft-white refraction: visible as a transition, never hides status text. */
const WAVE_PALETTE: [string, string, string] = ["#D6F7E9", "#F5F7F6", "#8FF0C9"];

const STEP_LABEL: Record<Step, string> = {
  recipient: "Recipient",
  amount: "Amount",
  review: "Review",
  pending: "Sending",
  success: "Done",
  failed: "Failed",
};

function Stepper({ step }: { step: Step }) {
  const order: Step[] = ["recipient", "amount", "review"];
  const idx = step === "recipient" ? 0 : step === "amount" ? 1 : 2;
  return (
    <ol className="flex items-center gap-2" aria-label="Progress">
      {order.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span
            aria-current={i === idx ? "step" : undefined}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors",
              i < idx ? "bg-emerald/12 text-emerald-deep" : i === idx ? "bg-obsidian text-paper" : "bg-mist text-ink-muted",
            )}
          >
            {i < idx ? <Check className="size-3.5" /> : <span className="font-mono">{i + 1}</span>}
            {STEP_LABEL[s]}
          </span>
          {i < order.length - 1 && <span className="h-px w-4 bg-ink/15" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

export function SendFlow() {
  const params = useSearchParams();
  const wallets = useWallet((s) => s.wallets);
  const contacts = useWallet((s) => s.contacts);
  const transactions = useWallet((s) => s.transactions);
  const addTx = useWallet((s) => s.addTransaction);
  const updateTx = useWallet((s) => s.updateTransaction);
  const pushNotification = useWallet((s) => s.pushNotification);
  const safeMode = usePrefs((s) => s.safeMode);
  const autoExplain = usePrefs((s) => s.copilotAutoExplain);
  const defaultNetwork = usePrefs((s) => s.defaultNetwork);

  const [step, setStep] = useState<Step>("recipient");
  const [walletId, setWalletId] = useState("w-main");
  const [network, setNetwork] = useState<NetworkId>(defaultNetwork);
  const [recipientInput, setRecipientInput] = useState(params.get("to") ?? "");
  const [query, setQuery] = useState("");
  const [check, setCheck] = useState<AddressCheck | null>(null);
  const [symbol, setSymbol] = useState(params.get("asset") ?? "USDC");
  const [amountRaw, setAmountRaw] = useState(params.get("amount") ?? "");
  const [inFiat, setInFiat] = useState(false);
  const [note, setNote] = useState("");
  const [fees, setFees] = useState<FeeOption[] | null>(null);
  const [speed, setSpeed] = useState<FeeSpeed>("standard");
  const [scanOpen, setScanOpen] = useState(params.get("scan") === "1");
  const [forceFailure, setForceFailure] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [explainRequested, setExplainRequested] = useState(false);
  const [outerDone, setOuterDone] = useState(false);
  const [innerDone, setInnerDone] = useState(false);
  const [tx, setTx] = useState<Transaction | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const waveSource = useRef<HTMLButtonElement>(null);

  const wallet = wallets.find((w) => w.id === walletId) ?? wallets[0];
  const holdingsOnNet = wallet.holdings.filter((h) => h.network === network);
  const holding = holdingsOnNet.find((h) => h.symbol === symbol);
  const balance = holding?.amount ?? 0;
  const asset = getAsset(symbol);
  const net = getNetwork(network);

  // Keep the asset valid for the chosen wallet + network.
  useEffect(() => {
    if (holdingsOnNet.length && !holdingsOnNet.some((h) => h.symbol === symbol)) {
      const id = requestAnimationFrame(() => setSymbol(holdingsOnNet[0].symbol));
      return () => cancelAnimationFrame(id);
    }
  }, [holdingsOnNet, symbol]);

  // Live recipient validation.
  useEffect(() => {
    const id = requestAnimationFrame(() => setCheck(recipientInput.trim() ? checkRecipient(recipientInput, network) : null));
    return () => cancelAnimationFrame(id);
  }, [recipientInput, network]);

  // Fee estimates whenever the network changes (loading → ready).
  useEffect(() => {
    let alive = true;
    const id = requestAnimationFrame(() => setFees(null));
    estimateFees(network).then((f) => alive && setFees(f));
    return () => {
      alive = false;
      cancelAnimationFrame(id);
    };
  }, [network]);

  const amount = useMemo(() => {
    const n = Number(amountRaw.replace(/,/g, ""));
    if (!Number.isFinite(n) || n <= 0) return 0;
    return inFiat ? n / (asset.priceUsd || 1) : n;
  }, [amountRaw, inFiat, asset.priceUsd]);

  const fee = fees?.find((f) => f.speed === speed) ?? null;
  const usd = amount * asset.priceUsd;
  const amountError =
    amountRaw && amount <= 0 ? "Enter an amount greater than zero" : amount > balance ? `Insufficient ${symbol}. Available: ${formatAmount(balance, symbol)}` : null;

  const knownContact = !!(check?.ok && (check.kind === "handle" || check.label));
  const analysis = useMemo(
    () =>
      check?.ok && fee
        ? analyzeTransfer({ symbol, amount, network, recipient: check.address, recipientLabel: check.label, knownContact, feeUsd: fee.feeUsd, warning: check.warning, balance })
        : null,
    [check, fee, symbol, amount, network, knownContact, balance],
  );
  const needsTypedConfirm = safeMode && (usd >= 1000 || !knownContact || analysis?.risk === "high");

  const filteredContacts = contacts.filter((c) => {
    const q = query.toLowerCase();
    return !q || c.name.toLowerCase().includes(q) || c.handle?.toLowerCase().includes(q) || c.address.toLowerCase().includes(q);
  });
  const recentAddresses = [...new Set(transactions.filter((t) => t.direction === "out").map((t) => t.counterparty))].slice(0, 3);

  const onScan = useCallback((value: string) => {
    setScanOpen(false);
    setRecipientInput(value);
  }, []);

  const submit = async () => {
    if (!check?.ok || !fee) return;
    setSubmitting(true);
    setFailure(null);
    try {
      const created = await submitTransfer({ walletId, network, symbol, amount, recipient: check.address, recipientLabel: check.label ?? (recipientInput.startsWith("@") ? recipientInput : undefined), fee, note: note || undefined });
      addTx(created);
      setTx(created);
      setStep("pending");
      const result = await awaitConfirmation(created, { forceFailure });
      if (result.status === "confirmed") {
        const confirmed = { ...created, status: "confirmed" as const };
        updateTx(created.id, { status: "confirmed" });
        useWallet.setState((s) => ({
          wallets: s.wallets.map((w) => (w.id === walletId ? { ...w, holdings: w.holdings.map((h) => (h.symbol === symbol && h.network === network ? { ...h, amount: Math.max(0, h.amount - amount) } : h)) } : w)),
        }));
        pushNotification({ title: `Sent ${formatAmount(amount, symbol)}`, body: `To ${check.label ?? shortAddress(check.address)} on ${net.name}. Confirmed.`, kind: "transaction" });
        setTx(confirmed);
        setStep("success");
      } else {
        updateTx(created.id, { status: "failed" });
        setTx({ ...created, status: "failed" });
        setFailure(result.reason);
        setStep("failed");
      }
    } catch {
      setFailure("We couldn't submit the transaction. Check your connection and try again.");
      setStep("failed");
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setStep("recipient");
    setRecipientInput("");
    setAmountRaw("");
    setNote("");
    setTx(null);
    setFailure(null);
    setConfirmText("");
    setForceFailure(false);
  };

  /* ───────────── Step views ───────────── */

  const recipientView = (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From wallet" htmlFor="send-wallet">
          <SelectMenu id="send-wallet" value={walletId} onChange={setWalletId} options={wallets.map((w) => ({ value: w.id, label: w.name }))} />
        </Field>
        <Field label="Network" htmlFor="send-network">
          <SelectMenu id="send-network" value={network} onChange={setNetwork} options={[...new Set(wallet.holdings.map((h) => h.network))].map((n) => ({ value: n, label: getNetwork(n).name }))} />
        </Field>
      </div>

      <Field
        label="Send to"
        htmlFor="send-to"
        error={check && !check.ok ? check.reason : undefined}
        hint={check?.ok ? undefined : "Wallet address or PAYZEN @username"}
        trailing={
          <RippleButton type="button" onClick={() => setScanOpen(true)} className="inline-flex items-center gap-1 text-[13px] font-medium text-ink hover:text-emerald-deep">
            <QrCode className="size-4" /> Scan QR
          </RippleButton>
        }
      >
        <Input
          id="send-to"
          value={recipientInput}
          onChange={(e) => setRecipientInput(e.target.value)}
          placeholder={net.kind === "evm" ? "0x… or @username" : net.kind === "solana" ? "Solana address or @username" : "bc1… address"}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={check ? !check.ok : undefined}
          className="font-mono text-[14px]"
        />
      </Field>

      <AnimatePresence initial={false}>
        {check?.ok && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <div className="flex items-start gap-3 rounded-2xl bg-card p-3.5 shadow-[var(--shadow-card)]">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald/12">
                {check.kind === "handle" || check.label ? <BadgeCheck className="size-5 text-emerald-deep" /> : <ShieldCheck className="size-5 text-ink-soft" />}
              </span>
              <div className="min-w-0 text-[13.5px]">
                <p className="font-medium text-ink">{check.label ?? "Valid address"}</p>
                <p className="truncate font-mono text-[12px] text-ink-muted">{check.address}</p>
                {check.warning && (
                  <p className="mt-1.5 flex gap-1.5 text-[12.5px] text-warning">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {check.warning}
                  </p>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[14px] font-medium text-ink">Contacts</h3>
          <label className="relative w-44">
            <span className="sr-only">Search contacts</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="h-9 w-full rounded-full bg-card pl-8 pr-3 text-[13px] ring-1 ring-ink/10 outline-none focus:ring-2 focus:ring-emerald/50" />
          </label>
        </div>
        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
          {filteredContacts.map((c) => (
            <li key={c.id}>
              <RippleButton
                type="button"
                onClick={() => {
                  setNetwork(wallet.holdings.some((h) => h.network === c.network) ? c.network : network);
                  setRecipientInput(c.handle ? `@${c.handle}` : c.address);
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-mist p-2.5 text-left transition-colors hover:bg-mist-strong"
              >
                <Avatar initials={c.initials} tone={c.tone} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-[13.5px] font-medium text-ink">
                    {c.name} {c.favorite && <Star className="size-3 fill-warning text-warning" aria-label="Favourite" />}
                  </span>
                  <span className="block truncate text-[12px] text-ink-muted">{c.handle ? `@${c.handle}` : shortAddress(c.address)}</span>
                </span>
                <NetworkDot id={c.network} size={16} />
              </RippleButton>
            </li>
          ))}
        </ul>
        {filteredContacts.length === 0 && <p className="py-4 text-center text-[13px] text-ink-muted">No contacts match “{query}”.</p>}
        {recentAddresses.length > 0 && (
          <p className="mt-3 text-[12px] text-ink-muted">
            Recent:{" "}
            {recentAddresses.map((a, i) => (
              <RippleButton key={a} type="button" onClick={() => setRecipientInput(a)} className="font-mono underline-offset-2 hover:underline">
                {shortAddress(a)}
                {i < recentAddresses.length - 1 ? ", " : ""}
              </RippleButton>
            ))}
          </p>
        )}
      </div>

      <Button block arrow disabled={!check?.ok} onClick={() => setStep("amount")}>
        Continue
      </Button>
    </div>
  );

  const amountView = (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-[13px] font-medium text-ink-soft">Asset on {net.name}</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Asset">
          {holdingsOnNet.map((h) => (
            <RippleButton
              key={h.symbol}
              type="button"
              role="radio"
              aria-checked={h.symbol === symbol}
              onClick={() => setSymbol(h.symbol)}
              className={cn("flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 text-[13.5px] font-medium ring-1 transition-colors", h.symbol === symbol ? "bg-obsidian text-paper ring-obsidian" : "bg-card text-ink ring-ink/10 hover:bg-mist")}
            >
              <TokenBadge symbol={h.symbol} size={26} />
              {h.symbol}
              <TokenAmount amount={h.amount} className={h.symbol === symbol ? "text-silver" : "text-ink-muted"} />
            </RippleButton>
          ))}
          {holdingsOnNet.length === 0 && <p className="text-[13px] text-ink-muted">This wallet has no assets on {net.name}. Choose another network.</p>}
        </div>
      </div>

      <Card className="p-5 text-center">
        <label htmlFor="send-amount" className="sr-only">
          Amount
        </label>
        <div className="flex items-center justify-center gap-2">
          {inFiat && <span className="text-[34px] font-medium text-ink-muted">$</span>}
          <input
            id="send-amount"
            inputMode="decimal"
            value={amountRaw}
            onChange={(e) => setAmountRaw(e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))}
            placeholder="0"
            aria-invalid={!!amountError}
            aria-describedby="amount-help"
            className="w-full max-w-[14ch] bg-transparent text-center text-[clamp(2.5rem,7vw,3.5rem)] font-medium tracking-display text-ink outline-none placeholder:text-ink/20"
          />
          {!inFiat && <span className="text-[22px] font-medium text-ink-muted">{symbol}</span>}
        </div>
        <p id="amount-help" className="mt-1 text-[14px] text-ink-muted">
          {inFiat ? `≈ ${formatAmount(amount, symbol)}` : `≈ ${formatFiat(usd)}`}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="soft" onClick={() => setInFiat((v) => !v)}>
            Enter in {inFiat ? symbol : "USD"}
          </Button>
          {[0.25, 0.5].map((p) => (
            <Button key={p} size="sm" variant="soft" onClick={() => setAmountRaw(String(+(balance * p).toFixed(6)))} disabled={!balance}>
              {p * 100}%
            </Button>
          ))}
          <Button size="sm" variant="soft" onClick={() => setAmountRaw(String(+balance.toFixed(6)))} disabled={!balance}>
            Max
          </Button>
        </div>
        {amountError && (
          <p role="alert" className="mt-3 text-[13px] text-danger">
            {amountError}
          </p>
        )}
      </Card>

      <div>
        <p className="mb-2 flex items-center justify-between text-[13px] font-medium text-ink-soft">
          Network fee <span className="text-[12px] font-normal text-ink-muted">Goes to {net.name} validators, not PAYZEN</span>
        </p>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Fee speed">
          {(fees ?? [null, null, null]).map((f, i) =>
            f ? (
              <RippleButton
                key={f.speed}
                type="button"
                role="radio"
                aria-checked={speed === f.speed}
                onClick={() => setSpeed(f.speed)}
                className={cn("rounded-2xl p-3 text-left ring-1 transition-colors", speed === f.speed ? "bg-obsidian text-paper ring-obsidian" : "bg-card ring-ink/10 hover:bg-mist")}
              >
                <span className="block text-[12.5px] font-medium capitalize">{f.speed}</span>
                <span className="block text-[14px] font-medium tabular">{formatFiat(f.feeUsd, "USD", { decimals: f.feeUsd < 0.1 ? 4 : 2 })}</span>
                <span className={cn("flex items-center gap-1 text-[11.5px]", speed === f.speed ? "text-silver" : "text-ink-muted")}>
                  <Clock className="size-3" /> {formatDuration(f.etaSeconds)}
                </span>
              </RippleButton>
            ) : (
              <div key={i} className="pz-skeleton h-[74px] rounded-2xl" aria-hidden />
            ),
          )}
        </div>
        {!fees && <p className="sr-only" role="status">Estimating network fees</p>}
      </div>

      <Field label="Note (optional, only visible to you)" htmlFor="send-note">
        <Input id="send-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder="e.g. Dinner split" />
      </Field>

      <div className="flex gap-2">
        <Button variant="soft" leading={<ArrowLeft />} onClick={() => setStep("recipient")}>
          Back
        </Button>
        <Button className="flex-1" arrow disabled={!amount || !!amountError || !fee} onClick={() => setStep("review")}>
          Review
        </Button>
      </div>
    </div>
  );

  const reviewView = check?.ok && fee && (
    <div className="space-y-4">
      <div className="flex flex-col items-center rounded-[1.75rem] bg-mist px-4 py-6 text-center">
        <TokenBadge symbol={symbol} size={48} network={network} />
        <p className="mt-3 text-[34px] font-medium leading-none tracking-display text-ink">{formatAmount(amount, symbol)}</p>
        <p className="mt-1 text-[14px] text-ink-muted">≈ {formatFiat(usd)}</p>
        <p className="mt-3 flex items-center gap-1.5 text-[14px] text-ink">
          to <span className="font-medium">{check.label ?? shortAddress(check.address)}</span>
          {knownContact && <BadgeCheck className="size-4 text-emerald-deep" />}
        </p>
      </div>

      {analysis && !autoExplain && !explainRequested && (
        <Button variant="secondary" block leading={<Sparkles />} onClick={() => setExplainRequested(true)}>
          Explain this transaction with Copilot
        </Button>
      )}

      {analysis && (autoExplain || explainRequested) && (
        <section aria-label="Transaction Copilot" className="rounded-[1.75rem] bg-obsidian p-5 text-paper">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
              <Sparkles className="size-4 text-mint" /> Copilot: before you sign
            </span>
            <RiskBadge risk={analysis.risk} />
          </div>
          <p className="mt-2.5 text-[14.5px] leading-relaxed">{analysis.summary}</p>
          <ul className="mt-3 space-y-1.5 text-[13px] text-paper/80">
            {analysis.riskReasons.map((r) => (
              <li key={r} className="flex gap-2">
                <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", analysis.risk === "low" ? "bg-emerald" : analysis.risk === "medium" ? "bg-warning" : "bg-danger")} />
                {r}
              </li>
            ))}
          </ul>
          <p className="mt-3 rounded-xl bg-white/[0.07] px-3 py-2 text-[13px] text-mint">{analysis.recommendation}</p>
        </section>
      )}

      <dl className="divide-y divide-line rounded-[1.75rem] bg-card px-5 shadow-[var(--shadow-card)]">
        {[
          ["From", wallet.name],
          ["Recipient address", <span key="a" className="break-all font-mono text-[12.5px]">{check.address}</span>],
          ["Network", <span key="n" className="inline-flex items-center gap-1.5"><NetworkDot id={network} size={14} />{net.name}</span>],
          ["Network fee", `${formatFiat(fee.feeUsd, "USD", { decimals: fee.feeUsd < 0.1 ? 4 : 2 })} · ${fee.speed} · ${formatDuration(fee.etaSeconds)}`],
          ["Total", <span key="t" className="font-semibold">{formatFiat(usd + fee.feeUsd)}</span>],
          ...(note ? [["Note", note] as [string, string]] : []),
        ].map(([k, v]) => (
          <div key={String(k)} className="flex items-start justify-between gap-4 py-3 text-[14px]">
            <dt className="shrink-0 text-ink-muted">{k}</dt>
            <dd className="text-right text-ink">{v}</dd>
          </div>
        ))}
      </dl>

      {needsTypedConfirm && (
        <Field
          label={
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-emerald-deep" /> Safe Mode: type SEND to confirm
            </span>
          }
          htmlFor="safe-confirm"
          hint="Safe Mode asks for this on large, first-time or risky transfers."
        >
          <Input id="safe-confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value.toUpperCase())} placeholder="SEND" autoComplete="off" />
        </Field>
      )}

      <details className="rounded-2xl bg-mist px-4 py-3 text-[13px] text-ink-soft">
        <summary className="cursor-pointer font-medium text-ink">Demo controls</summary>
        <div className="mt-3">
          <Switch checked={forceFailure} onChange={setForceFailure} label="Simulate a network failure" description="Preview the failed-payment experience. No real transaction is ever made." />
        </div>
      </details>

      <div className="flex gap-2">
        <Button variant="soft" leading={<ArrowLeft />} onClick={() => setStep("amount")} disabled={submitting}>
          Edit
        </Button>
        <Button
          ref={waveSource}
          className="flex-1"
          loading={submitting}
          disabled={needsTypedConfirm && confirmText !== "SEND"}
          onClick={submit}
        >
          Confirm and send
        </Button>
      </div>
      <p className="text-center text-[12px] text-ink-muted">Simulated: no real funds move and nothing is signed.</p>
    </div>
  );

  const pendingView = tx && (
    <div className="flex min-h-[460px] flex-col items-center justify-center px-2 text-center">
      <div className="relative grid size-28 place-items-center">
        <motion.span className="absolute inset-0 rounded-full border-2 border-emerald/25" animate={{ scale: [1, 1.25], opacity: [0.8, 0] }} transition={{ duration: 1.6, repeat: Infinity }} />
        <span className="pz-tile grid size-24 place-items-center rounded-full">
          <Loader2 className="size-9 animate-spin text-mint" />
        </span>
      </div>
      <h3 className="mt-6 text-[24px] font-medium tracking-heading text-ink" role="status">
        Sending {formatAmount(tx.amount, tx.symbol)}
      </h3>
      <p className="mt-1 text-[14px] text-ink-muted">
        Waiting for {net.name} to confirm · usually {formatDuration(fee?.etaSeconds ?? net.avgConfirmSeconds)}
      </p>
      <p className="mt-4 rounded-full bg-mist px-3 py-1.5 font-mono text-[12px] text-ink-soft">{shortAddress(tx.hash, 10, 8)}</p>
      <p className="mt-6 max-w-sm text-[12.5px] text-ink-muted">You can leave this screen. The transaction keeps going and you&apos;ll get a notification when it confirms.</p>
    </div>
  );

  const successView = tx && tx.status === "confirmed" && (
    <div className="px-1">
      <div className="mb-4 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-emerald/15">
          <Check className="size-7 text-emerald-deep" strokeWidth={2.6} />
        </span>
        <h3 className="mt-3 text-[24px] font-medium tracking-heading text-ink" role="status">
          Payment confirmed
        </h3>
        <p className="text-[14px] text-ink-muted">
          {formatAmount(tx.amount, tx.symbol)} sent to {tx.counterpartyLabel ?? shortAddress(tx.counterparty)}
        </p>
      </div>
      <TransactionReceipt tx={tx} />
      <div className="mt-4 flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={reset}>
          Send another
        </Button>
        <Button className="flex-1" href="/dashboard">
          Done
        </Button>
      </div>
    </div>
  );

  const failedView = (
    <div className="flex min-h-[420px] flex-col items-center justify-center px-2 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-danger/10">
        <XCircle className="size-8 text-danger" />
      </span>
      <h3 className="mt-4 text-[24px] font-medium tracking-heading text-ink" role="alert">
        Payment didn&apos;t go through
      </h3>
      <p className="mt-2 max-w-md text-[14px] leading-relaxed text-ink-soft">{failure}</p>
      <div className="mt-5 w-full max-w-md rounded-2xl bg-mist p-4 text-left text-[13px] text-ink-soft">
        <p className="font-medium text-ink">What you can do</p>
        <ul className="mt-2 space-y-1.5">
          <li className="flex gap-2">
            <ChevronRight className="mt-0.5 size-3.5 shrink-0" /> Retry with the <strong className="font-medium text-ink">fast</strong> fee so validators pick it up.
          </li>
          <li className="flex gap-2">
            <ChevronRight className="mt-0.5 size-3.5 shrink-0" /> Check the amount and recipient, then try again.
          </li>
          <li className="flex gap-2">
            <ChevronRight className="mt-0.5 size-3.5 shrink-0" /> Ask Copilot to explain what happened.
          </li>
        </ul>
      </div>
      <div className="mt-6 flex w-full max-w-md flex-col gap-2 sm:flex-row">
        <Button
          className="flex-1"
          onClick={() => {
            setSpeed("fast");
            setForceFailure(false);
            setStep("review");
          }}
        >
          Retry with fast fee
        </Button>
        <Button variant="secondary" className="flex-1" onClick={() => setStep("amount")}>
          Edit payment
        </Button>
      </div>
      {tx && (
        <Button variant="ghost" size="sm" className="mt-2" href={`/copilot?tx=${tx.id}`} leading={<Sparkles />}>
          Ask Copilot why
        </Button>
      )}
    </div>
  );

  const preConfirm = step === "recipient" ? recipientView : step === "amount" ? amountView : reviewView;
  const confirmed = step === "pending" || step === "success" || step === "failed";

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Send</h1>
          <p className="text-[14px] text-ink-muted">Move money to anyone, on any supported network.</p>
        </div>
        {!confirmed && <Stepper step={step} />}
      </div>
      <Card tone="white" className="overflow-hidden p-0">
        {/* Wave 1: review → processing. Wave 2 (inside): processing → result. */}
        {/* Both views share one grid cell, so each revealed layer is opaque, and the
            view a wave leaves behind is collapsed once the wave finishes so the card
            shrinks to the new content. */}
        <WaveTransition
          revealed={confirmed}
          source={waveSource}
          duration={0.7}
          palette={WAVE_PALETTE}
          onFinish={(revealed) => setOuterDone(revealed)}
          revealedContent={
            <div className="min-h-full bg-card p-5 sm:p-7">
              <WaveTransition
                revealed={step === "success"}
                type="center"
                duration={0.6}
                palette={WAVE_PALETTE}
                onFinish={(revealed) => setInnerDone(revealed)}
                revealedContent={<div className="min-h-full bg-card">{successView}</div>}
              >
                <div className="bg-card">{step === "success" && innerDone ? null : step === "failed" ? failedView : pendingView}</div>
              </WaveTransition>
            </div>
          }
        >
          <div className="bg-card p-5 sm:p-7">
            {confirmed && outerDone ? null : (
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.25 }}>
                  {preConfirm}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </WaveTransition>
      </Card>
      {step === "review" && safeMode && (
        <p className="mt-3 flex items-center justify-center gap-1.5 text-[12.5px] text-ink-muted">
          <ShieldCheck className="size-3.5 text-emerald-deep" /> Safe Mode is on
        </p>
      )}
      <QrScanner open={scanOpen} onClose={() => setScanOpen(false)} onResult={onScan} />
      <span className="sr-only" aria-live="polite">
        {STEP_LABEL[step]}
      </span>
    </div>
  );
}
