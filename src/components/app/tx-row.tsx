"use client";

import { ArrowDownLeft, ArrowUpRight, FileCode2, KeyRound, Repeat2 } from "lucide-react";
import { Fiat, TokenAmount } from "@/components/ui/amount";
import { StatusBadge } from "@/components/ui/primitives";
import { RippleButton } from "@/components/ui/ripple-button";
import { NetworkDot } from "@/components/ui/token-badge";
import { shortAddress, timeAgo } from "@/lib/format";
import type { Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

const ICONS = { in: ArrowDownLeft, out: ArrowUpRight, swap: Repeat2, approval: KeyRound, contract: FileCode2 } as const;

export function txTitle(tx: Transaction) {
  const who = tx.counterpartyLabel ?? (tx.counterparty.length > 24 ? shortAddress(tx.counterparty) : tx.counterparty);
  switch (tx.direction) {
    case "in":
      return `From ${who}`;
    case "out":
      return `To ${who}`;
    case "swap":
      return `${tx.symbol} → ${tx.toSymbol}`;
    case "approval":
      return `Approval · ${who}`;
    default:
      return who;
  }
}

export function TxRow({ tx, onClick, compact = false }: { tx: Transaction; onClick?: () => void; compact?: boolean }) {
  const Icon = ICONS[tx.direction];
  const incoming = tx.direction === "in";
  const rowClass = cn("flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors", onClick && "hover:bg-card");
  const Comp = (onClick ? RippleButton : "div") as typeof RippleButton;
  return (
    <Comp {...(onClick ? { type: "button" as const, onClick } : {})} className={rowClass}>
      <span className="relative">
        <span
          className={cn(
            "grid size-11 place-items-center rounded-full",
            tx.status === "failed" ? "bg-danger/10 text-danger" : incoming ? "bg-emerald/12 text-emerald-deep" : "pz-tile text-paper",
          )}
        >
          <Icon className="size-[18px]" strokeWidth={2} />
        </span>
        <span className="absolute -bottom-0.5 -right-0.5">
          <NetworkDot id={tx.network} size={15} />
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-medium tracking-snug text-ink">{txTitle(tx)}</span>
        <span className="mt-0.5 flex items-center gap-2 text-[12.5px] text-ink-muted">
          <time suppressHydrationWarning>{timeAgo(tx.timestamp)}</time>
          {!compact && tx.note && <span className="truncate">· {tx.note}</span>}
        </span>
      </span>
      <span className="flex flex-col items-end gap-1">
        {tx.direction === "approval" ? (
          <span className="text-[14px] font-medium text-ink-soft">Permission</span>
        ) : tx.direction === "swap" ? (
          <TokenAmount amount={tx.toAmount ?? 0} symbol={tx.toSymbol} className="text-[14px] font-medium text-ink" />
        ) : (
          <span className={cn("text-[14px] font-medium", incoming ? "text-emerald-deep" : "text-ink")}>
            {incoming ? "+" : "−"}
            <TokenAmount amount={tx.amount} symbol={tx.symbol} />
          </span>
        )}
        {/* Live testnet transactions have no fiat value: show the status instead of a made-up $0.00 */}
        {tx.status !== "confirmed" || tx.valueKnown === false ? <StatusBadge status={tx.status} /> : <Fiat usd={tx.usdValue} className="text-[12px] text-ink-muted" />}
      </span>
    </Comp>
  );
}
