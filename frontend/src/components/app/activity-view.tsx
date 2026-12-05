"use client";

import { SelectMenu } from "@/components/ui/select-menu";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Input, Segmented } from "@/components/ui/primitives";
import { TxRow } from "@/components/app/tx-row";
import { TxDetailSheet } from "@/components/app/tx-detail-sheet";
import { OrderDetailSheet, OrderRow } from "@/components/trade/order-row";
import { useOrders } from "@/lib/store/orders";
import { formatFiat } from "@/lib/format";
import { usePrefs } from "@/lib/store/prefs";
import { usePortfolio } from "@/hooks/use-portfolio";
import { downloadText, transactionsToCsv } from "@/lib/csv";
import { formatDate } from "@/lib/format";
import { toast } from "@/lib/store/toast";
import type { Transaction, TxDirection, TxStatus } from "@/lib/types";

/** "buy"/"sell" show on-ramp orders; "fees" shows transactions that paid a network fee. */
type TypeFilter = "all" | TxDirection | "buy" | "sell" | "fees";
const TYPES: TypeFilter[] = ["all", "out", "in", "swap", "approval", "contract", "buy", "sell", "fees"];
type RangeFilter = "7d" | "30d" | "90d" | "all" | "custom";

export function ActivityView() {
  const params = useSearchParams();
  const { transactions } = usePortfolio();
  const [q, setQ] = useState("");
  const [type, setType] = useState<TypeFilter>(() => {
    const t = params.get("type") as TypeFilter | null;
    return t && TYPES.includes(t) ? t : "all";
  });
  const orders = useOrders((s) => s.orders);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const currency = usePrefs((s) => s.currency);
  const [status, setStatus] = useState<TxStatus | "all">("all");
  const [range, setRange] = useState<RangeFilter>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const initial = params.get("tx");
  const [openId, setOpenId] = useState<string | null>(initial);
  // Captured once per visit so filtering stays pure during render.
  const [now] = useState(() => Date.now());

  const filtered = useMemo(() => {
    const days = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;
    const from = range === "custom" && fromDate ? new Date(fromDate).getTime() : days ? now - days * 86_400_000 : -Infinity;
    const to = range === "custom" && toDate ? new Date(toDate).getTime() + 86_400_000 : Infinity;
    const query = q.trim().toLowerCase();
    return transactions.filter((t) => {
      const ts = new Date(t.timestamp).getTime();
      if (ts < from || ts > to) return false;
      if (type === "fees") {
        if (!(t.feeUsd > 0)) return false;
      } else if (type !== "all" && t.direction !== type) return false;
      if (status !== "all" && t.status !== status) return false;
      if (!query) return true;
      return [t.symbol, t.toSymbol, t.counterparty, t.counterpartyLabel, t.note, t.hash, t.category].some((v) => v?.toLowerCase().includes(query));
    });
  }, [transactions, q, type, status, range, fromDate, toDate, now]);

  const groups = useMemo(() => {
    const m = new Map<string, Transaction[]>();
    filtered.forEach((t) => {
      const key = formatDate(t.timestamp);
      m.set(key, [...(m.get(key) ?? []), t]);
    });
    return [...m.entries()];
  }, [filtered]);

  const open = transactions.find((t) => t.id === openId) ?? null;
  const orderMode = type === "buy" || type === "sell";
  const shownOrders = useMemo(() => {
    const query = q.trim().toLowerCase();
    return orders.filter((o) => o.side === type && (!query || [o.quote.symbol, o.reference, o.methodLabel].some((v) => v.toLowerCase().includes(query))));
  }, [orders, type, q]);
  const feeTotal = type === "fees" ? filtered.reduce((sum, t) => sum + t.feeUsd, 0) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Activity</h1>
          <p className="text-[14px] text-ink-muted">Every transfer, swap, approval, buy and sell, explained.</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          leading={<Download />}
          disabled={!filtered.length}
          onClick={() => {
            downloadText(`payzen-transactions-${new Date().toISOString().slice(0, 10)}.csv`, transactionsToCsv(filtered));
            toast.success("CSV exported", `${filtered.length} transactions`);
          }}
        >
          Export CSV
        </Button>
      </div>

      <Card className="space-y-3 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <Input aria-label="Search transactions" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, asset, note or hash" className="pl-11" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
            <Segmented
              label="Type"
              size="sm"
              value={type}
              onChange={setType}
              options={[
                { value: "all", label: "All" },
                { value: "out", label: "Sent" },
                { value: "in", label: "Received" },
                { value: "swap", label: "Swaps" },
                { value: "approval", label: "Approvals" },
                { value: "contract", label: "Contracts" },
                { value: "buy", label: "Buys" },
                { value: "sell", label: "Sells" },
                { value: "fees", label: "Fees" },
              ]}
            />
          </div>
          <SelectMenu size="chip" label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "Any status" }, { value: "confirmed", label: "Confirmed" }, { value: "pending", label: "Pending" }, { value: "failed", label: "Failed" }] as const} />
          <SelectMenu size="chip" label="Date range" value={range} onChange={setRange} options={[{ value: "7d", label: "Last 7 days" }, { value: "30d", label: "Last 30 days" }, { value: "90d", label: "Last 90 days" }, { value: "all", label: "All time" }, { value: "custom", label: "Custom range" }] as const} />
          {range === "custom" && (
            <span className="flex items-center gap-2 text-[13px]">
              <label className="sr-only" htmlFor="from-date">From</label>
              <input id="from-date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="h-9 rounded-full bg-card px-3 ring-1 ring-ink/10" />
              <span className="text-ink-muted">to</span>
              <label className="sr-only" htmlFor="to-date">To</label>
              <input id="to-date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="h-9 rounded-full bg-card px-3 ring-1 ring-ink/10" />
            </span>
          )}
        </div>
      </Card>

      {type === "fees" && filtered.length > 0 && (
        <p className="px-2 text-[13px] text-ink-muted">
          {filtered.length} transactions paid <span className="tabular font-medium text-ink">{formatFiat(feeTotal, currency)}</span> in network fees. Open one to see its fee.
        </p>
      )}

      {orderMode ? (
        shownOrders.length === 0 ? (
          <Card>
            <EmptyState
              title={type === "buy" ? "No buy orders yet" : "No sell orders yet"}
              body="Orders you place in Buy & sell appear here. Until a payment provider is connected they are simulated and never change your balances."
              action={<Button size="sm" variant="soft" href={type === "buy" ? "/buy" : "/buy?mode=sell"}>{type === "buy" ? "Buy crypto" : "Sell crypto"}</Button>}
            />
          </Card>
        ) : (
          <Card className="p-1.5 sm:p-2">
            {shownOrders.map((o) => (
              <OrderRow key={o.id} order={o} onClick={() => setOpenOrderId(o.id)} />
            ))}
          </Card>
        )
      ) : groups.length === 0 ? (
        <Card>
          <EmptyState title="No transactions match" body="Try a different search, type or date range." action={<Button size="sm" variant="soft" onClick={() => { setQ(""); setType("all"); setStatus("all"); setRange("all"); }}>Clear filters</Button>} />
        </Card>
      ) : (
        groups.map(([day, txs]) => (
          <section key={day} aria-label={day}>
            <h2 className="mb-1.5 px-2 text-[12.5px] font-medium text-ink-muted" suppressHydrationWarning>
              {day}
            </h2>
            <Card className="p-1.5 sm:p-2">
              {txs.map((t) => (
                <TxRow key={t.id} tx={t} onClick={() => setOpenId(t.id)} />
              ))}
            </Card>
          </section>
        ))
      )}
      <TxDetailSheet tx={open} onClose={() => setOpenId(null)} />
      <OrderDetailSheet order={orders.find((o) => o.id === openOrderId) ?? null} onClose={() => setOpenOrderId(null)} />
    </div>
  );
}
