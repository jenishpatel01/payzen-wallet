"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Flame, LayoutGrid, List, Star, TrendingDown, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Segmented } from "@/components/ui/primitives";
import { Reveal } from "@/components/motion/reveal";
import { CoinCard } from "./coin-card";
import { CoinMarketTable } from "./market-table";
import { CoinSearch } from "./coin-search";
import { MarketCategoryTabs } from "./category-tabs";
import { CoinCardSkeleton, CoinRowSkeleton, CurrencyToggle, MarketError, MarketLogo, MarketSourceNote, PriceChangeIndicator } from "./market-ui";
import { BuyCryptoModal } from "@/components/trade/trade-modals";
import { useMarkets, useTrending } from "@/hooks/use-market";
import { SUPPORTED_NETWORKS } from "@/lib/market/catalog";
import { MARKET_TABS, joinRows, searchRows, selectTab, type MarketRow, type MarketTab } from "@/lib/market/derive";
import { formatPrice } from "@/lib/market/format";
import { usePrefs } from "@/lib/store/prefs";
import type { TradeCurrency } from "@/lib/market/types";

const isTab = (v: string | null): v is MarketTab => !!v && MARKET_TABS.some((t) => t.value === v);

function Mover({ label, icon: Icon, row, currency }: { label: string; icon: typeof TrendingUp; row: MarketRow | undefined; currency: TradeCurrency }) {
  return (
    <Card tone="white" className="relative flex min-w-[82%] snap-start items-center gap-3 p-4 sm:min-w-0">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-mist text-ink-soft">
        <Icon className="size-4" aria-hidden />
      </span>
      {row?.market ? (
        <Link href={`/markets/${row.coin.id}`} className="flex min-w-0 flex-1 items-center gap-2.5 after:absolute after:inset-0 after:content-['']">
          <MarketLogo src={row.market.image} symbol={row.symbol} name={row.name} size={30} />
          <span className="min-w-0">
            <span className="block text-[11.5px] font-medium uppercase tracking-eyebrow text-ink-muted">{label}</span>
            <span className="flex items-baseline gap-2">
              <span className="truncate text-[14px] font-medium text-ink">{row.symbol}</span>
              <span className="tabular truncate text-[12.5px] text-ink-muted">{formatPrice(row.market.price, currency)}</span>
            </span>
          </span>
          <PriceChangeIndicator value={row.market.change24h} className="ml-auto" />
        </Link>
      ) : (
        <span className="text-[12.5px] text-ink-muted">{label}: loading…</span>
      )}
    </Card>
  );
}

export function MarketsView() {
  const params = useSearchParams();
  const router = useRouter();
  const market = useMarkets();
  const trending = useTrending();
  const favorites = usePrefs((s) => s.favoriteCoins);
  const [tab, setTabState] = useState<MarketTab>(() => (isTab(params.get("tab")) ? (params.get("tab") as MarketTab) : "all"));
  const [q, setQ] = useState("");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [buyId, setBuyId] = useState<string | null>(null);

  const setTab = (t: MarketTab) => {
    setTabState(t);
    router.replace(t === "all" ? "/markets" : `/markets?tab=${t}`, { scroll: false });
  };

  const rows = useMemo(() => joinRows(market.byId), [market.byId]);
  const { rows: tabRows, basis } = useMemo(() => selectTab(rows, tab, { favorites, trending: trending.data }), [rows, tab, favorites, trending.data]);
  const shown = useMemo(() => searchRows(tabRows, q), [tabRows, q]);
  const counts = useMemo(() => ({ all: rows.length, favorites: favorites.length }) as Partial<Record<MarketTab, number>>, [rows.length, favorites.length]);

  const withData = rows.filter((r) => r.market?.change24h != null);
  const gainer = [...withData].sort((a, b) => b.market!.change24h! - a.market!.change24h!)[0];
  const loser = [...withData].sort((a, b) => a.market!.change24h! - b.market!.change24h!)[0];
  const hot = trending.data?.length ? rows.find((r) => r.coin.id === trending.data![0]) : undefined;
  const loading = !market.data && market.status !== "error";

  return (
    <div className="space-y-5">
      <Reveal>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Markets</h1>
            <p className="text-[14px] text-ink-muted">
              {rows.length} assets across {SUPPORTED_NETWORKS.length} networks. Live prices, favourites, and buy in a few taps.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CurrencyToggle />
            <Button size="sm" variant="secondary" href="/markets/memes" leading={<Flame />}>
              Meme coins
            </Button>
            <Button size="sm" href="/buy">
              Buy crypto
            </Button>
          </div>
        </div>
      </Reveal>

      <div className="-mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0 [&::-webkit-scrollbar]:hidden">
        <Mover label="Top gainer 24h" icon={TrendingUp} row={gainer} currency={market.currency} />
        <Mover label="Top loser 24h" icon={TrendingDown} row={loser} currency={market.currency} />
        <Mover label="Most searched" icon={Flame} row={hot ?? rows.find((r) => r.coin.id === "bitcoin")} currency={market.currency} />
      </div>

      <Card className="space-y-3 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <CoinSearch value={q} onChange={setQ} className="flex-1" />
          <Segmented label="Layout" size="sm" value={view} onChange={setView} options={[{ value: "cards", label: <span className="flex items-center gap-1.5"><LayoutGrid className="size-3.5" />Cards</span> }, { value: "table", label: <span className="flex items-center gap-1.5"><List className="size-3.5" />Table</span> }]} />
        </div>
        <MarketCategoryTabs value={tab} onChange={setTab} tabs={MARKET_TABS} counts={counts} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12.5px] text-ink-muted">{basis || " "}</p>
          {market.data && <MarketSourceNote asOf={market.asOf} stale={market.stale} />}
        </div>
      </Card>

      {market.status === "error" && !market.data ? (
        <MarketError message={market.error} onRetry={market.refresh} />
      ) : loading ? (
        view === "cards" ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <CoinCardSkeleton key={i} />)}</div>
        ) : (
          <Card className="p-2"><CoinRowSkeleton rows={10} /></Card>
        )
      ) : shown.length === 0 ? (
        <Card>
          {tab === "favorites" && !q ? (
            <EmptyState icon={Star} title="No favourites yet" body="Tap the star on any asset to keep it here." action={<Button size="sm" variant="soft" onClick={() => setTab("all")}>Browse all assets</Button>} />
          ) : (
            <EmptyState title="No assets match" body={q ? `Nothing in this list matches “${q}”. PAYZEN lists 50 assets.` : "Nothing qualifies for this list right now."} action={<Button size="sm" variant="soft" onClick={() => { setQ(""); setTab("all"); }}>Show all assets</Button>} />
          )}
        </Card>
      ) : view === "cards" ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {shown.map((r) => (
            <CoinCard key={r.coin.id} row={r} currency={market.currency} onBuy={setBuyId} />
          ))}
        </div>
      ) : (
        <Card className="p-2 sm:p-3">
          <CoinMarketTable rows={shown} currency={market.currency} onBuy={setBuyId} />
        </Card>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-[12.5px] text-ink-muted">
        <p className="max-w-3xl">
          Prices come from CoinGecko and can lag exchanges by a minute. Assets marked <span className="font-medium text-ink-soft">Market data only</span> live on networks PAYZEN wallets don&apos;t support yet, so they can&apos;t be bought or held here. Nothing on this page is investment advice.
        </p>
        <Link href="/markets/memes" className="inline-flex items-center gap-1 font-medium text-ink-soft hover:text-ink">
          Meme coin risks <ArrowRight className="size-3.5" />
        </Link>
      </Card>

      <BuyCryptoModal open={!!buyId} onClose={() => setBuyId(null)} assetId={buyId ?? undefined} />
    </div>
  );
}
