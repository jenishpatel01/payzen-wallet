"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, Flame } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/primitives";
import { Reveal } from "@/components/motion/reveal";
import { MemeCoinCard } from "./coin-card";
import { MarketCategoryTabs } from "./category-tabs";
import { CoinCardSkeleton, CurrencyToggle, MarketError, MarketSourceNote } from "./market-ui";
import { BuyCryptoModal } from "@/components/trade/trade-modals";
import { useMarkets, useTrending } from "@/hooks/use-market";
import { joinRows, type MarketRow } from "@/lib/market/derive";

type MemeTab = "trending" | "new" | "searched" | "gainers" | "losers";
const TABS: { value: MemeTab; label: string }[] = [
  { value: "trending", label: "Trending" },
  { value: "new", label: "New listings" },
  { value: "searched", label: "Most searched" },
  { value: "gainers", label: "Biggest gainers" },
  { value: "losers", label: "Biggest losers" },
];

const turnover = (r: MarketRow) => (r.market?.volume24h && r.market.marketCap ? r.market.volume24h / r.market.marketCap : -1);
const ch = (r: MarketRow) => r.market?.change24h ?? 0;

export function MemesView() {
  const market = useMarkets();
  const trending = useTrending();
  const [tab, setTab] = useState<MemeTab>("trending");
  const [buyId, setBuyId] = useState<string | null>(null);

  const memes = useMemo(() => joinRows(market.byId).filter((r) => r.coin.categories.includes("meme")), [market.byId]);
  const { rows, basis } = useMemo(() => {
    switch (tab) {
      case "trending":
        return { rows: [...memes].sort((a, b) => turnover(b) - turnover(a)), basis: "Most traded relative to their size: 24h volume ÷ market cap." };
      case "new": {
        const latest = memes.reduce((d, r) => (r.coin.addedAt > d ? r.coin.addedAt : d), "");
        return { rows: memes.filter((r) => r.coin.addedAt === latest).sort((a, b) => (b.market?.marketCap ?? 0) - (a.market?.marketCap ?? 0)), basis: "Meme coins added in PAYZEN's latest catalogue update (not their launch dates)." };
      }
      case "searched": {
        const ids = trending.data ?? [];
        const hits = memes.filter((r) => ids.includes(r.coin.id)).sort((a, b) => ids.indexOf(a.coin.id) - ids.indexOf(b.coin.id));
        return { rows: hits, basis: trending.status === "error" ? "Search data is unavailable right now." : "Among CoinGecko's most-searched coins in the last 24 hours." };
      }
      case "gainers":
        return { rows: memes.filter((r) => ch(r) > 0).sort((a, b) => ch(b) - ch(a)), basis: "Biggest 24h price rises. Sharp rises often reverse." };
      case "losers":
        return { rows: memes.filter((r) => ch(r) < 0).sort((a, b) => ch(a) - ch(b)), basis: "Biggest 24h price falls." };
    }
  }, [memes, tab, trending.data, trending.status]);

  return (
    <div className="space-y-5">
      <Link href="/markets" className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Markets
      </Link>
      <Reveal>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">
              Meme coins <Flame className="size-6 text-warning" aria-hidden />
            </h1>
            <p className="text-[14px] text-ink-muted">{memes.length} community coins, tracked with live prices and risk signals.</p>
          </div>
          <CurrencyToggle />
        </div>
      </Reveal>

      <Card className="flex items-start gap-3 bg-warning/10 p-4 ring-1 ring-warning/30" role="note">
        <Flame className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
        <div className="text-[13.5px] text-ink-soft">
          <p className="font-medium text-ink">Meme coins are highly volatile and can lose most or all of their value.</p>
          <p className="mt-0.5">Prices are driven by attention, not cash flows. Liquidity can be thin, so selling may move the price against you. None of these coins is a safe investment, and nothing here is advice. Only use money you can afford to lose.</p>
        </div>
      </Card>

      <div className="space-y-2">
        <MarketCategoryTabs value={tab} onChange={setTab} tabs={TABS} label="Meme coin lists" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12.5px] text-ink-muted">{basis}</p>
          {market.data && <MarketSourceNote asOf={market.asOf} stale={market.stale} />}
        </div>
      </div>

      {market.status === "error" && !market.data ? (
        <MarketError message={market.error} onRetry={market.refresh} />
      ) : !market.data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <CoinCardSkeleton key={i} />)}</div>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState icon={Flame} title="Nothing in this list right now" body={tab === "searched" ? "None of PAYZEN's meme coins is among the most-searched coins today." : "No meme coin qualifies for this list at the moment."} action={<Button size="sm" variant="soft" onClick={() => setTab("trending")}>Show trending</Button>} />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <MemeCoinCard key={r.coin.id} row={r} currency={market.currency} onBuy={setBuyId} />
          ))}
        </div>
      )}

      <p className="text-[12px] text-ink-muted">Risk levels are computed from live data (market cap rank, 24h volume vs market cap, 24h and 7-day price swings). Every meme coin starts at High; there is no low-risk rating.</p>

      <BuyCryptoModal open={!!buyId} onClose={() => setBuyId(null)} assetId={buyId ?? undefined} />
    </div>
  );
}
