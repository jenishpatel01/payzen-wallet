"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Card, EmptyState, Switch } from "@/components/ui/primitives";
import { CoinLogo, TokenBadge } from "@/components/ui/token-badge";
import { Fiat, TokenAmount } from "@/components/ui/amount";
import { Button } from "@/components/ui/button";
import { CoinSearch } from "@/components/markets/coin-search";
import { FavoriteButton, MarketLogo } from "@/components/markets/market-ui";
import { useMarkets } from "@/hooks/use-market";
import { usePortfolio } from "@/hooks/use-portfolio";
import { getNetwork } from "@/lib/data/catalog";
import { CATALOGUE, SUPPORTED_NETWORKS, getCoinBySymbol } from "@/lib/market/catalog";
import { valueHoldings } from "@/lib/portfolio";
import { usePrefs } from "@/lib/store/prefs";
import type { NetworkId } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Line {
  key: string;
  symbol: string;
  name: string;
  coinId: string | null;
  amount: number;
  valueUsd: number;
  image: string | null;
}

/**
 * Multi-chain wallet view: pick a NETWORK first, then browse the ASSETS on it.
 * Lists what the wallets hold on that network plus (unless hidden) every
 * catalogue asset PAYZEN supports there at a zero balance. A token is only
 * listed on networks it actually exists on.
 */
export function NetworkWallet() {
  const { allWallets } = usePortfolio();
  const market = useMarkets();
  const favorites = usePrefs((s) => s.favoriteCoins);
  const hideZero = usePrefs((s) => s.hideZeroBalances);
  const setHideZero = usePrefs((s) => s.setHideZeroBalances);
  const [network, setNetwork] = useState<NetworkId>("ethereum");
  const [q, setQ] = useState("");
  const [favOnly, setFavOnly] = useState(false);

  const holdings = useMemo(() => valueHoldings(allWallets.flatMap((w) => w.holdings)), [allWallets]);
  const valueByNetwork = useMemo(() => {
    const m = new Map<NetworkId, number>();
    for (const h of holdings) m.set(h.network, (m.get(h.network) ?? 0) + h.valueUsd);
    return m;
  }, [holdings]);

  const lines = useMemo(() => {
    const held = new Map<string, Line>();
    for (const h of holdings.filter((x) => x.network === network)) {
      const coin = getCoinBySymbol(h.symbol);
      const cur = held.get(h.symbol);
      held.set(h.symbol, {
        key: h.symbol,
        symbol: h.symbol,
        name: coin?.name ?? h.symbol,
        coinId: coin?.id ?? null,
        amount: (cur?.amount ?? 0) + h.amount,
        valueUsd: (cur?.valueUsd ?? 0) + h.valueUsd,
        image: null,
      });
    }
    const zero: Line[] = hideZero
      ? []
      : CATALOGUE.filter((c) => c.networks.includes(network) && !held.has(c.symbol)).map((c) => {
          const m = market.byId.get(c.id);
          return { key: c.id, symbol: m?.symbol || c.symbol, name: m?.name ?? c.name, coinId: c.id, amount: 0, valueUsd: 0, image: m?.image ?? null };
        });
    const s = q.trim().toLowerCase();
    return [...held.values(), ...zero]
      .filter((l) => !s || l.name.toLowerCase().includes(s) || l.symbol.toLowerCase().includes(s))
      .filter((l) => !favOnly || (l.coinId && favorites.includes(l.coinId)))
      .sort((a, b) => b.valueUsd - a.valueUsd || a.name.localeCompare(b.name));
  }, [holdings, network, hideZero, market.byId, q, favOnly, favorites]);

  const net = getNetwork(network);
  const supportedCount = CATALOGUE.filter((c) => c.networks.includes(network)).length;

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <p className="text-[13px] font-medium text-ink">Network</p>
        <p className="text-[12.5px] text-ink-muted">Each network is a separate blockchain. Assets on one network can&apos;t be spent on another.</p>
        <div role="radiogroup" aria-label="Network" className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {SUPPORTED_NETWORKS.map((id) => {
            const n = getNetwork(id);
            const active = id === network;
            const v = valueByNetwork.get(id) ?? 0;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setNetwork(id)}
                className={cn(
                  "flex items-center gap-2.5 rounded-2xl p-2.5 text-left ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/60",
                  active ? "bg-obsidian text-paper ring-obsidian" : "bg-card ring-ink/10 hover:ring-ink/25",
                )}
              >
                <CoinLogo src={n.logo} alt="" size={30} fallback={n.shortName} />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium">{n.name}</span>
                  <span className={cn("block text-[12px]", active ? "text-silver" : "text-ink-muted")}>{v > 0 ? <Fiat usd={v} /> : "No balance"}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <CoinSearch value={q} onChange={setQ} className="flex-1" placeholder={`Search assets on ${net.name}`} />
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-56">
              <Switch checked={hideZero} onChange={setHideZero} label="Hide zero balances" />
            </div>
            <button type="button" aria-pressed={favOnly} onClick={() => setFavOnly((v) => !v)} className={cn("h-9 rounded-full px-3.5 text-[13px] font-medium ring-1 transition-colors", favOnly ? "bg-obsidian text-paper ring-obsidian" : "bg-card text-ink-soft ring-ink/10 hover:text-ink")}>
              Favourites only
            </button>
          </div>
        </div>
        <p className="mt-2 text-[12px] text-ink-muted">
          {supportedCount} catalogue assets are available on {net.name}. Balances are demo wallet data; zero-balance rows come from the live catalogue.
        </p>

        {lines.length === 0 ? (
          <EmptyState
            title={hideZero ? `No balances on ${net.name}` : "No assets match"}
            body={hideZero ? `Your wallets hold nothing on ${net.name}. Turn off “Hide zero balances” to see the ${supportedCount} assets PAYZEN supports here.` : "Try a different search."}
            action={hideZero ? <Button size="sm" variant="soft" onClick={() => setHideZero(false)}>Show supported assets</Button> : undefined}
            className="py-10"
          />
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {lines.map((l) => (
              <li key={l.key} className="flex items-center gap-3 py-2.5">
                {l.amount > 0 ? <TokenBadge symbol={l.symbol} size={36} network={network} /> : <MarketLogo src={l.image} symbol={l.symbol} name={l.name} size={36} />}
                <span className="min-w-0 flex-1">
                  {l.coinId ? (
                    <Link href={`/markets/${l.coinId}`} className="block truncate text-[14.5px] font-medium text-ink hover:underline">
                      {l.name}
                    </Link>
                  ) : (
                    <span className="block truncate text-[14.5px] font-medium text-ink">{l.name}</span>
                  )}
                  <span className="font-mono text-[12px] text-ink-muted">
                    {l.symbol} · {net.name}
                  </span>
                </span>
                {l.amount > 0 ? (
                  <span className="text-right">
                    <Fiat usd={l.valueUsd} className="block text-[14px] font-medium text-ink" />
                    <TokenAmount amount={l.amount} symbol={l.symbol} className="text-[12px] text-ink-muted" />
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <span className="text-[12.5px] text-ink-muted">0</span>
                    {l.coinId && (
                      <Button size="sm" variant="ghost" href={`/buy?asset=${l.coinId}`}>
                        Buy
                      </Button>
                    )}
                  </span>
                )}
                {l.coinId && <FavoriteButton id={l.coinId} name={l.name} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
