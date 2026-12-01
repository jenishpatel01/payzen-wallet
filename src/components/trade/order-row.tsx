"use client";

import { Minus, Plus } from "lucide-react";
import { Pill } from "@/components/ui/primitives";
import { RippleButton } from "@/components/ui/ripple-button";
import { Sheet } from "@/components/ui/sheet";
import { NetworkDot } from "@/components/ui/token-badge";
import { SummaryRow } from "./trade-shared";
import { getNetwork } from "@/lib/data/catalog";
import { formatCrypto, formatMoney, formatPrice } from "@/lib/market/format";
import { formatDate, timeAgo } from "@/lib/format";
import type { PurchaseOrder } from "@/lib/payments/types";
import { cn } from "@/lib/utils";

export function OrderStatusPill({ order }: { order: PurchaseOrder }) {
  if (order.status === "failed") return <Pill tone="danger">Failed</Pill>;
  if (order.status === "processing") return <Pill tone="warning">Processing</Pill>;
  if (order.status === "simulated") return <Pill tone="info">Simulated</Pill>;
  return <Pill tone="emerald">Completed</Pill>;
}

/** Buy / sell order in a list (the on-ramp counterpart of TxRow). */
export function OrderRow({ order, onClick }: { order: PurchaseOrder; onClick: () => void }) {
  const q = order.quote;
  const buy = order.side === "buy";
  const Icon = buy ? Plus : Minus;
  return (
    <RippleButton type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-card">
      <span className="relative">
        <span className={cn("grid size-11 place-items-center rounded-full", buy ? "bg-emerald/12 text-emerald-deep" : "bg-ink/[0.06] text-ink")}>
          <Icon className="size-5" strokeWidth={2} />
        </span>
        <span className="absolute -bottom-0.5 -right-0.5">
          <NetworkDot id={q.network} size={16} />
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] font-medium text-ink">
          {buy ? "Buy" : "Sell"} {q.symbol} · {order.methodLabel}
        </span>
        <span className="flex items-center gap-2 text-[12.5px] text-ink-muted" suppressHydrationWarning>
          <OrderStatusPill order={order} /> {timeAgo(order.createdAt)}
        </span>
      </span>
      <span className="text-right">
        <span className="tabular block text-[14.5px] font-medium text-ink">{buy ? `+${formatCrypto(q.cryptoAmount, q.symbol)}` : `−${formatCrypto(q.cryptoAmount, q.symbol)}`}</span>
        <span className="tabular text-[12.5px] text-ink-muted">{formatMoney(buy ? q.fiatAmount : q.total, q.currency)}</span>
      </span>
    </RippleButton>
  );
}

/** Order details. Simulated orders have no transaction hash because they never reach a blockchain. */
export function OrderDetailSheet({ order, onClose }: { order: PurchaseOrder | null; onClose: () => void }) {
  const q = order?.quote;
  return (
    <Sheet open={!!order} onClose={onClose} title={order ? `${order.side === "buy" ? "Buy" : "Sell"} ${q!.symbol}` : "Order"} description={order ? formatDate(order.createdAt, true) : undefined} size="sm">
      {order && q && (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <OrderStatusPill order={order} />
            {order.mode === "simulated" && <span className="text-[12.5px] text-ink-muted">No payment was taken and nothing was delivered.</span>}
          </div>
          {order.failureReason && <p className="mb-3 rounded-2xl bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger">{order.failureReason}</p>}
          <dl className="divide-y divide-line">
            <SummaryRow label="Type" value={order.side === "buy" ? "Buy" : "Sell"} />
            <SummaryRow label="Asset" value={q.symbol} />
            <SummaryRow label="Amount" value={formatCrypto(q.cryptoAmount, q.symbol)} />
            <SummaryRow label={order.side === "buy" ? "Paid" : "Payout"} value={formatMoney(order.side === "buy" ? q.fiatAmount : q.total, q.currency)} />
            <SummaryRow label="Rate" value={`1 ${q.symbol} = ${formatPrice(q.rate, q.currency)}`} />
            <SummaryRow label="Provider fee" value={formatMoney(q.providerFee, q.currency)} />
            <SummaryRow label="Network fee (est.)" value={formatMoney(q.networkFee, q.currency)} />
            <SummaryRow label="Network" value={getNetwork(q.network).name} />
            <SummaryRow label={order.side === "buy" ? "Payment method" : "Paid to"} value={order.methodLabel} />
            <SummaryRow label="Provider" value={order.mode === "simulated" ? "Simulator" : q.provider} />
            <SummaryRow label="Reference" value={<span className="font-mono text-[12.5px]">{order.reference}</span>} />
            <SummaryRow label="Transaction hash" value={<span className="text-ink-muted">{order.mode === "simulated" ? "None (simulated)" : "Pending"}</span>} />
          </dl>
        </div>
      )}
    </Sheet>
  );
}
