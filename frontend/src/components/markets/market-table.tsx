"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sparkline } from "@/components/app/sparkline";
import { FavoriteButton, MarketLogo, NetworkLabel, PriceChangeIndicator } from "./market-ui";
import { formatCompactMoney, formatPrice } from "@/lib/market/format";
import type { MarketRow } from "@/lib/market/derive";
import type { TradeCurrency } from "@/lib/market/types";
import { cn } from "@/lib/utils";

type SortKey = "rank" | "price" | "change24h" | "change7d" | "marketCap" | "volume";

const value = (r: MarketRow, k: SortKey): number | null => {
  const m = r.market;
  if (!m) return null;
  switch (k) {
    case "rank":
      return m.marketCapRank == null ? null : -m.marketCapRank;
    case "price":
      return m.price;
    case "change24h":
      return m.change24h;
    case "change7d":
      return m.change7d;
    case "marketCap":
      return m.marketCap;
    case "volume":
      return m.volume24h;
  }
};

type Sort = { key: SortKey; dir: 1 | -1 } | null;

function Th({ k, children, className, sort, onSort }: { k: SortKey; children: string; className?: string; sort: Sort; onSort: (k: SortKey) => void }) {
  const active = sort?.key === k;
  return (
    <th className={cn("pb-2 font-medium", className)} aria-sort={active ? (sort!.dir === 1 ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={() => onSort(k)} className={cn("inline-flex items-center gap-1 rounded-md hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/60", active && "text-ink")}>
        {children}
        <ArrowUpDown className="size-3" aria-hidden />
      </button>
    </th>
  );
}

/** Sortable market table (desktop-first; scrolls horizontally on narrow screens). */
export function CoinMarketTable({ rows, currency, onBuy, keepOrder = false }: { rows: MarketRow[]; currency: TradeCurrency; onBuy: (id: string) => void; keepOrder?: boolean }) {
  const [sort, setSort] = useState<Sort>(null);
  const onSort = (k: SortKey) => setSort((s) => (s?.key === k ? (s.dir === 1 ? { key: k, dir: -1 } : null) : { key: k, dir: 1 }));
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const va = value(a, sort.key);
      const vb = value(b, sort.key);
      if (va == null) return 1;
      if (vb == null) return -1;
      return (vb - va) * sort.dir;
    });
  }, [rows, sort]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-left text-[14px]">
        <caption className="sr-only">Cryptocurrency markets{keepOrder ? "" : ", sortable"}</caption>
        <thead>
          <tr className="text-[12px] text-ink-muted">
            <th className="w-10 pb-2 pl-2 font-medium">
              <span className="sr-only">Favourite</span>
            </th>
            <Th sort={sort} onSort={onSort} k="rank" className="w-12">#</Th>
            <th className="pb-2 font-medium">Asset</th>
            <Th sort={sort} onSort={onSort} k="price" className="text-right">Price</Th>
            <Th sort={sort} onSort={onSort} k="change24h" className="text-right">24h</Th>
            <Th sort={sort} onSort={onSort} k="change7d" className="text-right">7d</Th>
            <Th sort={sort} onSort={onSort} k="marketCap" className="text-right">Market cap</Th>
            <Th sort={sort} onSort={onSort} k="volume" className="text-right">Volume 24h</Th>
            <th className="pb-2 pl-6 font-medium">7d chart</th>
            <th className="pb-2 pr-3 text-right font-medium">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const m = r.market;
            return (
              <tr key={r.coin.id} className="group border-t border-line transition-colors hover:bg-ink/[0.02]">
                <td className="py-3 pl-2">
                  <FavoriteButton id={r.coin.id} name={r.name} />
                </td>
                <td className="tabular text-[13px] text-ink-muted">{m?.marketCapRank ?? "—"}</td>
                <td>
                  <Link href={`/markets/${r.coin.id}`} className="flex items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/60">
                    <MarketLogo src={m?.image} symbol={r.symbol} name={r.name} size={34} />
                    <span className="min-w-0">
                      <span className="block font-medium text-ink group-hover:underline">
                        {r.name} <span className="font-mono text-[12px] font-normal text-ink-muted">{r.symbol}</span>
                      </span>
                      <NetworkLabel coin={r.coin} />
                    </span>
                  </Link>
                </td>
                <td className="tabular text-right font-medium text-ink">{formatPrice(m?.price ?? null, currency)}</td>
                <td className="text-right">
                  <PriceChangeIndicator value={m?.change24h} />
                </td>
                <td className="text-right">
                  <PriceChangeIndicator value={m?.change7d} />
                </td>
                <td className="tabular text-right text-ink-soft">{formatCompactMoney(m?.marketCap ?? null, currency)}</td>
                <td className="tabular text-right text-ink-soft">{formatCompactMoney(m?.volume24h ?? null, currency)}</td>
                <td className="pl-6">{m?.sparkline.length ? <Sparkline values={m.sparkline} width={96} height={30} /> : <span className="text-[12px] text-ink-muted">—</span>}</td>
                <td className="pr-3 text-right">
                  {r.buyable ? (
                    <Button size="sm" variant="secondary" onClick={() => onBuy(r.coin.id)} disabled={m?.price == null} aria-label={`Buy ${r.name}`}>
                      Buy
                    </Button>
                  ) : (
                    <span className="text-[12px] text-ink-muted">Market data only</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
