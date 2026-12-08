"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Check, Copy, ExternalLink, Flame, Info, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Pill, Segmented, Skeleton } from "@/components/ui/primitives";
import { CoinLogo } from "@/components/ui/token-badge";
import { PriceChart } from "@/components/app/lazy-charts";
import { CurrencyToggle, FavoriteButton, MarketError, MarketLogo, MarketSourceNote, NetworkLabel, PriceChangeIndicator } from "./market-ui";
import { BuyCryptoModal, SellCryptoModal } from "@/components/trade/trade-modals";
import { useCoinChart, useCoinDetail, useMarkets } from "@/hooks/use-market";
import { getNetwork } from "@/lib/data/catalog";
import { CATEGORY_LABEL, getCoin, isWalletSupported } from "@/lib/market/catalog";
import { memeRisk } from "@/lib/market/derive";
import { formatCompactMoney, formatPrice, formatSupply } from "@/lib/market/format";
import type { ChartRange, ContractDeployment } from "@/lib/market/types";
import { shortAddress } from "@/lib/format";
import { useWallet } from "@/lib/store/wallet";
import { copyToClipboard } from "@/lib/utils";
import { cn } from "@/lib/utils";

const RANGES: ChartRange[] = ["1H", "24H", "7D", "1M", "1Y", "ALL"];

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-2xl bg-mist px-4 py-3">
      <dt className="text-[12px] text-ink-muted">{label}</dt>
      <dd className="tabular mt-0.5 text-[15px] font-medium text-ink">{value}</dd>
      {hint && <dd className="text-[11.5px] text-ink-muted">{hint}</dd>}
    </div>
  );
}

function ContractRow({ c }: { c: ContractDeployment }) {
  const [copied, setCopied] = useState(false);
  const label = c.network ? getNetwork(c.network).name : c.platform.replace(/-/g, " ");
  return (
    <li className="flex items-center gap-3 py-2.5">
      {c.network ? <CoinLogo src={getNetwork(c.network).logo} alt="" size={26} fallback={label} /> : <span className="grid size-[26px] place-items-center rounded-full bg-mist text-[10px] font-medium uppercase text-ink-muted">{label.slice(0, 2)}</span>}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[13.5px] font-medium capitalize text-ink">
          {label}
          {c.network ? <Pill tone="emerald">PAYZEN network</Pill> : <Pill>Other network</Pill>}
        </span>
        <span className="block truncate font-mono text-[12px] text-ink-muted" title={c.address}>
          {shortAddress(c.address, 10, 8)}
        </span>
      </span>
      <button
        type="button"
        aria-label={`Copy ${label} contract address`}
        onClick={async () => {
          setCopied(await copyToClipboard(c.address));
          window.setTimeout(() => setCopied(false), 1500);
        }}
        className="grid size-9 place-items-center rounded-full text-ink-soft hover:bg-ink/[0.06] hover:text-ink"
      >
        {copied ? <Check className="size-4 text-emerald-deep" /> : <Copy className="size-4" />}
      </button>
    </li>
  );
}

export function CoinDetail({ id }: { id: string }) {
  const coin = getCoin(id)!;
  const markets = useMarkets();
  const currency = markets.currency;
  const detail = useCoinDetail(id, currency);
  const [range, setRange] = useState<ChartRange>("7D");
  const chart = useCoinChart(id, range, currency);
  const [modal, setModal] = useState<"buy" | "sell" | null>(null);
  const holdsIt = useWallet((s) => s.wallets.some((w) => w.holdings.some((h) => h.symbol === coin.symbol && h.amount > 0)));

  // The per-coin call can be rate-limited on the free API tier; the catalogue snapshot
  // (same provider, same currency) is a live fallback for the price and stats.
  const m = detail.data?.market ?? markets.byId.get(id);
  const p = detail.data?.profile;
  const supported = isWalletSupported(coin);
  const name = m?.name ?? coin.name;
  const symbol = m?.symbol || coin.symbol;
  const isMeme = coin.categories.includes("meme");
  const risk = isMeme ? memeRisk(m ?? null) : null;
  const sendReceiveSymbol = ["BTC", "ETH", "SOL", "USDC", "USDT", "ARB", "POL", "LINK", "AAVE"].includes(coin.symbol);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Link href="/markets" className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-soft hover:text-ink">
          <ArrowLeft className="size-4" /> Markets
        </Link>
        <CurrencyToggle />
      </div>

      {detail.status === "error" && !m ? (
        <MarketError message={detail.error} onRetry={detail.retry} />
      ) : (
        <>
          <Card className="p-5 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                {m ? <MarketLogo src={m.image} symbol={symbol} name={name} size={60} /> : <Skeleton className="size-[60px] rounded-full" />}
                <div>
                  <h1 className="flex flex-wrap items-center gap-2 text-[clamp(1.5rem,2.6vw,2rem)] font-medium tracking-display text-ink">
                    {name}
                    <span className="font-mono text-[15px] font-normal text-ink-muted">{symbol}</span>
                  </h1>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {m?.marketCapRank ? <Pill tone="dark">Rank #{m.marketCapRank}</Pill> : null}
                    <Pill>{coin.kind === "native" ? "Native coin" : "Token"}</Pill>
                    {coin.categories.map((c) => (
                      <Pill key={c}>{CATEGORY_LABEL[c]}</Pill>
                    ))}
                  </div>
                </div>
              </div>
              <FavoriteButton id={coin.id} name={name} className="size-10" />
            </div>

            <div className="mt-6 flex flex-wrap items-end gap-x-4 gap-y-1">
              {m ? (
                <>
                  <p className="tabular text-[clamp(2rem,4.4vw,2.75rem)] font-medium leading-none tracking-display text-ink">{formatPrice(m.price, currency)}</p>
                  <p className="pb-1">
                    <PriceChangeIndicator value={m.change24h} size="md" /> <span className="text-[12.5px] text-ink-muted">24h</span>
                  </p>
                </>
              ) : (
                <Skeleton className="h-11 w-56" />
              )}
            </div>
            {m && <MarketSourceNote asOf={detail.data ? detail.asOf : markets.asOf} stale={detail.data ? detail.stale : markets.stale} className="mt-2" />}
            {detail.status === "error" && m && <p className="mt-1 text-[12px] text-ink-muted">Some details (description, contracts) couldn&apos;t load right now. <button type="button" onClick={detail.retry} className="font-medium text-ink-soft underline-offset-4 hover:underline">Retry</button></p>}

            <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Button onClick={() => setModal("buy")} disabled={!supported || !m?.price} leading={<Plus />}>
                Buy
              </Button>
              <Button variant="secondary" onClick={() => setModal("sell")} disabled={!supported || !holdsIt || !m?.price} leading={<Minus />} title={!holdsIt ? `You don't hold ${symbol}` : undefined}>
                Sell
              </Button>
              <Button variant="secondary" href={sendReceiveSymbol ? `/send?asset=${coin.symbol}` : undefined} disabled={!sendReceiveSymbol} leading={<ArrowUpRight />}>
                Send
              </Button>
              <Button variant="secondary" href={sendReceiveSymbol ? `/receive?asset=${coin.symbol}` : undefined} disabled={!sendReceiveSymbol} leading={<ArrowDownLeft />}>
                Receive
              </Button>
            </div>
            {!supported ? (
              <p className="mt-3 flex items-start gap-2 text-[12.5px] text-ink-muted">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {symbol} lives on {coin.homeChain}, which PAYZEN wallets don&apos;t support yet. You can follow its market here, but not buy, hold, send or receive it in PAYZEN.
              </p>
            ) : !sendReceiveSymbol ? (
              <p className="mt-3 flex items-start gap-2 text-[12.5px] text-ink-muted">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Send and Receive for {symbol} arrive with real wallet balances. In this demo they cover the original wallet assets only.
              </p>
            ) : null}
          </Card>

          {risk && (
            <Card className="flex items-start gap-3 bg-warning/10 p-4 ring-1 ring-warning/25">
              <Flame className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
              <div className="text-[13px] text-ink-soft">
                <p className="font-medium text-ink">{risk.level} risk: meme coins are extremely volatile.</p>
                <p className="mt-0.5">Prices can fall sharply, liquidity can be thin and you can lose everything you put in. {risk.factors.length ? `Live signals: ${risk.factors.join(", ").toLowerCase()}.` : ""}</p>
              </div>
            </Card>
          )}

          <Card className="p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardHeader title="Price history" subtitle={chart.data?.length ? `${range} · ${chart.data.length} data points` : undefined} />
              <Segmented label="Chart range" size="sm" value={range} onChange={setRange} options={RANGES} />
            </div>
            <div className="mt-4">
              {chart.status === "error" ? (
                <div className="grid h-[300px] place-items-center text-center">
                  <div>
                    <p className="text-[14px] font-medium text-ink">Chart unavailable</p>
                    <p className="mt-1 text-[13px] text-ink-muted">{chart.error}</p>
                    <Button className="mt-3" size="sm" variant="secondary" onClick={chart.retry}>
                      Try again
                    </Button>
                  </div>
                </div>
              ) : chart.data && chart.data.length > 1 ? (
                <div className={cn("transition-opacity", chart.status === "loading" && "opacity-50")}>
                  <PriceChart data={chart.data} range={range} currency={currency} />
                </div>
              ) : chart.status === "ready" ? (
                <div className="grid h-[300px] place-items-center text-[13px] text-ink-muted">No price history for this range.</div>
              ) : (
                <Skeleton className="h-[300px] w-full" />
              )}
            </div>
          </Card>

          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <Card className="p-4 sm:p-6">
              <CardHeader title="Market stats" />
              <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Stat label="Market cap" value={formatCompactMoney(m?.marketCap ?? null, currency)} />
                <Stat label="Volume 24h" value={formatCompactMoney(m?.volume24h ?? null, currency)} />
                <Stat label="7d change" value={<PriceChangeIndicator value={m?.change7d} size="md" />} />
                <Stat label="24h high" value={formatPrice(m?.high24h ?? null, currency)} />
                <Stat label="24h low" value={formatPrice(m?.low24h ?? null, currency)} />
                <Stat label="1h change" value={<PriceChangeIndicator value={m?.change1h} size="md" />} />
                <Stat label="Circulating supply" value={formatSupply(m?.circulatingSupply ?? null, symbol)} />
                <Stat label="Total supply" value={formatSupply(m?.totalSupply ?? null, symbol)} />
                <Stat label="Max supply" value={m?.maxSupply ? formatSupply(m.maxSupply, symbol) : "No fixed cap"} />
              </dl>
              {p?.description && (
                <div className="mt-5">
                  <h3 className="text-[14px] font-medium text-ink">About {name}</h3>
                  <p className="mt-1.5 line-clamp-6 whitespace-pre-line text-[13.5px] leading-relaxed text-ink-soft">{p.description}</p>
                  {p.homepage && (
                    <a href={p.homepage} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-ink-soft hover:text-ink">
                      Official website <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </div>
              )}
            </Card>

            <Card className="p-4 sm:p-6">
              <CardHeader title="Networks and contracts" subtitle={coin.kind === "native" ? `${symbol} is the native coin of its network` : `${symbol} is a token issued by a contract`} />
              <div className="mt-3">
                <p className="text-[12px] font-medium uppercase tracking-eyebrow text-ink-muted">In PAYZEN</p>
                <div className="mt-2">
                  <NetworkLabel coin={coin} max={6} className="text-[13px]" />
                </div>
              </div>
              {coin.kind === "token" && (
                <div className="mt-4">
                  <p className="text-[12px] font-medium uppercase tracking-eyebrow text-ink-muted">Contract addresses</p>
                  {!p ? (
                    <div className="mt-2 space-y-2">
                      <Skeleton className="h-10" />
                      <Skeleton className="h-10" />
                    </div>
                  ) : p.contracts.length ? (
                    <ul className="mt-1 max-h-80 divide-y divide-line overflow-y-auto">
                      {p.contracts.slice(0, 12).map((c) => (
                        <ContractRow key={c.platform} c={c} />
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-[13px] text-ink-muted">The data provider lists no contract deployments for this token.</p>
                  )}
                  <p className="mt-3 text-[11.5px] text-ink-muted">“PAYZEN network” means PAYZEN supports that network; you can buy and hold {symbol} in PAYZEN only on the networks listed above. Addresses come from CoinGecko. Always confirm a contract on the network&apos;s block explorer before sending funds; scam tokens copy names and tickers.</p>
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      <BuyCryptoModal open={modal === "buy"} onClose={() => setModal(null)} assetId={coin.id} />
      <SellCryptoModal open={modal === "sell"} onClose={() => setModal(null)} assetId={coin.id} />
    </div>
  );
}
