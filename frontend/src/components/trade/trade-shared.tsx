"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, CircleCheck, CircleX, FlaskConical, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCrypto, formatMoney } from "@/lib/market/format";
import { getNetwork } from "@/lib/data/catalog";
import type { PurchaseOrder } from "@/lib/payments/types";

export function StepHeader({ step, total, title, onBack }: { step: number; total: number; title: string; onBack?: () => void }) {
  return (
    <div className="mb-5">
      <div className="flex items-center gap-2">
        {onBack ? (
          <button type="button" onClick={onBack} aria-label="Back" className="-ml-2 grid size-9 place-items-center rounded-full text-ink-soft hover:bg-ink/[0.06] hover:text-ink">
            <ArrowLeft className="size-4" />
          </button>
        ) : null}
        <p className="text-[12px] font-medium uppercase tracking-eyebrow text-ink-muted">
          Step {step} of {total}
        </p>
      </div>
      <h3 className="mt-1 text-[20px] font-medium tracking-heading text-ink">{title}</h3>
      <div className="mt-3 flex gap-1.5" aria-hidden>
        {Array.from({ length: total }).map((_, i) => (
          <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i < step ? "bg-emerald" : "bg-ink/10")} />
        ))}
      </div>
    </div>
  );
}

/** Persistent banner: what mode the flow is in. */
export function SimulationBanner({ className }: { className?: string }) {
  return (
    <p className={cn("flex items-start gap-2 rounded-2xl bg-warning/10 px-3.5 py-2.5 text-[12.5px] text-ink-soft ring-1 ring-warning/25", className)}>
      <FlaskConical className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <span>
        <span className="font-medium text-ink">Simulated.</span> No payment provider is connected: nothing is charged, no crypto is delivered and balances don&apos;t change. Prices are live; fees are illustrative.
      </span>
    </p>
  );
}

export function SummaryRow({ label, value, strong, hint }: { label: ReactNode; value: ReactNode; strong?: boolean; hint?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <dt className="text-[13.5px] text-ink-muted">
        {label}
        {hint && <span className="block text-[11.5px] text-ink-muted/80">{hint}</span>}
      </dt>
      <dd className={cn("tabular text-right text-[14px]", strong ? "text-[15.5px] font-semibold text-ink" : "text-ink")}>{value}</dd>
    </div>
  );
}

/** Seconds until a quote expires; re-renders every second. */
export function useCountdown(iso: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const tick = () => setNow(Date.now());
    // Sync immediately: `now` may date from when the flow mounted, long before this quote.
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [iso]);
  return iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000)) : 0;
}

export function Processing({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center py-14 text-center" role="status" aria-live="polite">
      <span className="relative grid size-16 place-items-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-emerald/15" aria-hidden />
        <LoaderCircle className="size-9 animate-spin text-emerald" aria-hidden />
      </span>
      <p className="mt-5 text-[16px] font-medium text-ink">{label}</p>
      <p className="mt-1 max-w-xs text-[13px] text-ink-muted">Please keep this window open. In simulated mode this takes a couple of seconds and nothing is charged.</p>
    </div>
  );
}

/** Success / failure screen. Simulated success never claims money or crypto moved. */
export function OrderResult({ order, onAgain, onDone }: { order: PurchaseOrder; onAgain: () => void; onDone?: () => void }) {
  const q = order.quote;
  const ok = order.status !== "failed";
  const net = getNetwork(q.network).name;
  const title = !ok ? "Order failed" : order.mode === "simulated" ? "Simulation complete" : order.side === "buy" ? "Purchase complete" : "Sale complete";
  const body = !ok
    ? order.failureReason
    : order.mode === "simulated"
      ? order.side === "buy"
        ? `No payment was taken and no ${q.symbol} was delivered. With a connected provider, about ${formatCrypto(q.cryptoAmount, q.symbol)} would arrive in your PAYZEN wallet on ${net} once the payment clears.`
        : `No ${q.symbol} left your wallet and no money was paid out. With a connected provider, about ${formatMoney(q.total, q.currency)} would be sent to your ${order.methodLabel.toLowerCase()} after the sale settles.`
      : "Your order is confirmed by the provider.";
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center py-6 text-center" role="status" aria-live="polite">
      <span className={cn("grid size-16 place-items-center rounded-full", ok ? "bg-emerald/12" : "bg-danger/10")}>
        {ok ? <CircleCheck className="size-8 text-emerald-deep" strokeWidth={1.8} /> : <CircleX className="size-8 text-danger" strokeWidth={1.8} />}
      </span>
      <h3 className="mt-4 text-[21px] font-medium tracking-heading text-ink">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[13.5px] text-ink-muted">{body}</p>
      <dl className="mt-5 w-full max-w-sm divide-y divide-line rounded-2xl bg-mist px-4 text-left">
        <SummaryRow label={!ok ? "Amount" : order.side === "buy" ? (order.mode === "simulated" ? "Would pay" : "Paid") : order.mode === "simulated" ? "Would sell" : "Sold"} value={order.side === "buy" ? formatMoney(q.fiatAmount, q.currency) : formatCrypto(q.cryptoAmount, q.symbol)} />
        <SummaryRow label={order.mode === "simulated" || !ok ? "Would receive" : "Received"} value={order.side === "buy" ? `≈ ${formatCrypto(q.cryptoAmount, q.symbol)}` : formatMoney(q.total, q.currency)} />
        <SummaryRow label="Reference" value={<span className="font-mono text-[12.5px]">{order.reference}</span>} />
      </dl>
      {/* Each button gets its own flex cell: link-style primary buttons don't shrink inside a flex row */}
      <div className="mt-6 grid w-full max-w-sm gap-2 sm:grid-cols-2">
        <div className="min-w-0">
          <Button variant="secondary" block onClick={onAgain}>
            {ok ? (order.side === "buy" ? "Buy again" : "Sell again") : "Try again"}
          </Button>
        </div>
        <div className="min-w-0">
          {onDone ? (
            <Button block onClick={onDone}>
              Done
            </Button>
          ) : (
            <Button block href={`/activity?type=${order.side}`}>
              View in Activity
            </Button>
          )}
        </div>
      </div>
      {onDone && (
        <Link href={`/activity?type=${order.side}`} className="mt-3 text-[13px] font-medium text-ink-soft underline-offset-4 hover:text-ink hover:underline" onClick={onDone}>
          View in Activity
        </Link>
      )}
    </motion.div>
  );
}
