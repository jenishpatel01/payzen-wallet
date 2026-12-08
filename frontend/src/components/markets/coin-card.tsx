"use client";

import Link from "next/link";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { Sparkline } from "@/components/app/sparkline";
import { FavoriteButton, MarketLogo, MarketOnlyPill, NetworkLabel, PriceChangeIndicator } from "./market-ui";
import { formatCompactMoney, formatPrice } from "@/lib/market/format";
import { memeRisk, type MarketRow } from "@/lib/market/derive";
import type { TradeCurrency } from "@/lib/market/types";
import { cn } from "@/lib/utils";

/** Premium coin card: identity, live price, 24h change, 7d sparkline, market cap, Buy and favourite. */
export function CoinCard({ row, currency, onBuy, className }: { row: MarketRow; currency: TradeCurrency; onBuy: (id: string) => void; className?: string }) {
  const m = row.market;
  const href = `/markets/${row.coin.id}`;
  return (
    <Card tone="white" className={cn("group relative flex flex-col p-4 transition-[box-shadow,transform] duration-300 ease-[var(--ease-out-soft)] hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift,0_18px_40px_-22px_rgb(16_19_19/0.45))]", className)}>
      <div className="flex items-start gap-3">
        <Link href={href} className="flex min-w-0 flex-1 items-center gap-3 after:absolute after:inset-0 after:rounded-[var(--radius-card)] after:content-['']">
          <MarketLogo src={m?.image} symbol={row.symbol} name={row.name} size={40} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-medium tracking-snug text-ink">{row.name}</span>
            <span className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
              <span className="font-mono">{row.symbol}</span>
              {m?.marketCapRank ? <span>· #{m.marketCapRank}</span> : null}
            </span>
          </span>
          {/* The link's name starts with the visible text (WCAG 2.5.3), then says where it goes. */}
          <span className="sr-only"> details</span>
        </Link>
        <FavoriteButton id={row.coin.id} name={row.name} className="relative z-10 -mr-1 -mt-1" />
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="tabular truncate text-[19px] font-medium tracking-snug text-ink">{formatPrice(m?.price ?? null, currency)}</p>
          <PriceChangeIndicator value={m?.change24h} />
          <span className="ml-1 text-[11.5px] text-ink-muted">24h</span>
        </div>
        <div className="shrink-0 opacity-90">{m?.sparkline.length ? <Sparkline values={m.sparkline} width={96} height={36} /> : <span className="text-[11px] text-ink-muted">No chart</span>}</div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 text-[12px] text-ink-muted">
        <span>
          Mkt cap <span className="tabular text-ink-soft">{formatCompactMoney(m?.marketCap ?? null, currency)}</span>
        </span>
        <NetworkLabel coin={row.coin} className="max-w-[55%]" />
      </div>

      <div className="relative z-10 mt-4 flex items-center gap-2">
        {row.buyable ? (
          <Button size="sm" block onClick={() => onBuy(row.coin.id)} disabled={m?.price == null} aria-label={`Buy ${row.name}`}>
            Buy
          </Button>
        ) : (
          <div className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-ink/[0.04] text-[12.5px] text-ink-muted" title={`${row.coin.homeChain ?? "This network"} isn't supported in PAYZEN wallets yet`}>
            <Info className="size-3.5" aria-hidden /> Not supported in PAYZEN yet
          </div>
        )}
      </div>
    </Card>
  );
}

/** Meme coin card: CoinCard plus live-data risk indicators. Never says "safe". */
export function MemeCoinCard({ row, currency, onBuy }: { row: MarketRow; currency: TradeCurrency; onBuy: (id: string) => void }) {
  const risk = memeRisk(row.market);
  return (
    <div className="flex flex-col">
      <CoinCard row={row} currency={currency} onBuy={onBuy} className="rounded-b-none" />
      <div className="rounded-b-[var(--radius-card)] border-t border-line bg-card px-4 py-3 shadow-[var(--shadow-card)]">
        <p className="flex items-center gap-2 text-[12px]">
          <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium", risk.level === "Very high" ? "bg-danger/10 text-danger" : "bg-warning/12 text-warning")}>
            <span className={cn("size-1.5 rounded-full", risk.level === "Very high" ? "bg-danger" : "bg-warning")} aria-hidden />
            {risk.level} risk
          </span>
          <span className="truncate text-ink-muted">{risk.factors.length ? risk.factors.join(" · ") : "Volatile asset class"}</span>
        </p>
      </div>
    </div>
  );
}

export { MarketOnlyPill };
