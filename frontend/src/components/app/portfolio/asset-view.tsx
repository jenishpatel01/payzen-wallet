"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Repeat2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, ChangeText, EmptyState, Segmented } from "@/components/ui/primitives";
import { Fiat, TokenAmount } from "@/components/ui/amount";
import { NetworkDot, TokenBadge } from "@/components/ui/token-badge";
import { PerformanceChart } from "@/components/app/lazy-charts";
import { TxRow } from "@/components/app/tx-row";
import { TxDetailSheet } from "@/components/app/tx-detail-sheet";
import { useWallet } from "@/lib/store/wallet";
import { getAsset, getNetwork } from "@/lib/data/catalog";
import { historySeries, seriesChange } from "@/lib/portfolio";
import { formatFiat } from "@/lib/format";
import type { TimeRange, Transaction } from "@/lib/types";

const RANGES: TimeRange[] = ["1D", "1W", "1M", "3M", "1Y", "ALL"];

export function AssetView({ symbol }: { symbol: string }) {
  const asset = getAsset(symbol);
  const wallets = useWallet((s) => s.wallets);
  const allTx = useWallet((s) => s.transactions);
  const [range, setRange] = useState<TimeRange>("1M");
  const [open, setOpen] = useState<Transaction | null>(null);
  const seed = symbol.split("").reduce((s, c) => s + c.charCodeAt(0), 0);
  const series = useMemo(() => historySeries(asset.priceUsd, range, seed, asset.change24h / 100), [asset.priceUsd, range, seed, asset.change24h]);
  const change = seriesChange(series);

  const positions = wallets.flatMap((w) => w.holdings.filter((h) => h.symbol === symbol).map((h) => ({ wallet: w.name, ...h })));
  const totalAmount = positions.reduce((s, p) => s + p.amount, 0);
  const cost = positions.reduce((s, p) => s + p.amount * p.costBasisUsd, 0);
  const value = totalAmount * asset.priceUsd;
  const pnl = value - cost;
  const txs = allTx.filter((t) => t.symbol === symbol || t.toSymbol === symbol);

  if (!asset.priceUsd) {
    return <EmptyState title="Asset not found" body={`PAYZEN doesn't list “${symbol}” yet.`} action={<Button href="/portfolio" size="sm">Back to portfolio</Button>} />;
  }

  return (
    <div className="space-y-4">
      <Link href="/portfolio" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Portfolio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <TokenBadge symbol={symbol} size={56} />
          <div>
            <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">{asset.name}</h1>
            <p className="text-[14px] text-ink-muted">{symbol} · {asset.networks.map((n) => getNetwork(n).name).join(", ")}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button href={`/send?asset=${symbol}`} size="sm" leading={<ArrowUpRight />}>Send</Button>
          <Button href="/receive" size="sm" variant="secondary" leading={<ArrowDownLeft />}>Receive</Button>
          <Button href="/swap" size="sm" variant="soft" leading={<Repeat2 />}>Swap</Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="min-w-0 p-5 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[13px] text-ink-muted">Price (sample data)</p>
              <p className="text-[34px] font-medium tracking-display">{formatFiat(asset.priceUsd, "USD", { decimals: asset.priceUsd < 10 ? 4 : 2 })}</p>
              <p className="text-[13px]">
                <span className={change.pct >= 0 ? "text-emerald-deep" : "text-danger"}>{change.pct >= 0 ? "+" : ""}{change.pct.toFixed(2)}%</span>{" "}
                <span className="text-ink-muted">over {range}</span>
              </p>
            </div>
            <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
              <Segmented label="Range" size="sm" value={range} onChange={setRange} options={RANGES} />
            </div>
          </div>
          <div className="mt-4">
            <PerformanceChart data={series} range={range} positive={change.pct >= 0} height={280} />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["24h change", <ChangeText key="c" value={asset.change24h} />],
              ["Market cap", formatFiat(asset.marketCapUsd, "USD", { compact: true })],
              ["24h volume", formatFiat(asset.volume24hUsd, "USD", { compact: true })],
              ["Networks", asset.networks.length],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-2xl bg-card p-3 shadow-sm">
                <dt className="text-[12px] text-ink-muted">{k}</dt>
                <dd className="mt-0.5 text-[15px] font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card tone="dark" className="pz-dots p-5">
          <p className="relative text-[13px] text-silver">Your position</p>
          <p className="relative mt-1 text-[30px] font-medium tracking-display">
            <Fiat usd={value} className="font-sans" />
          </p>
          <TokenAmount amount={totalAmount} symbol={symbol} className="relative text-[13px] text-silver" />
          <div className="relative mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-white/[0.06] p-3">
              <p className="text-[11.5px] text-silver">Avg. cost</p>
              <p className="text-[14px] font-medium">{totalAmount ? <Fiat usd={cost / totalAmount} /> : "—"}</p>
            </div>
            <div className="rounded-2xl bg-white/[0.06] p-3">
              <p className="text-[11.5px] text-silver">Unrealised P&amp;L</p>
              <p className={pnl >= 0 ? "text-[14px] font-medium text-mint" : "text-[14px] font-medium text-[#f0848a]"}>
                <Fiat usd={pnl} signed />
              </p>
            </div>
          </div>
          <ul className="relative mt-4 space-y-2">
            {positions.length === 0 && <li className="text-[13px] text-silver">You don&apos;t hold {symbol} yet.</li>}
            {positions.map((p) => (
              <li key={`${p.wallet}-${p.network}`} className="flex items-center justify-between rounded-2xl bg-white/[0.06] px-3 py-2.5 text-[13px]">
                <span className="flex items-center gap-2">
                  <NetworkDot id={p.network} size={14} className="!bg-graphite !ring-graphite" />
                  {p.wallet} · {getNetwork(p.network).shortName}
                </span>
                <TokenAmount amount={p.amount} symbol={symbol} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card className="p-3 sm:p-4">
        <CardHeader className="px-2 pt-1" title={`${symbol} activity`} />
        <div className="mt-2">
          {txs.length === 0 ? <p className="px-3 py-8 text-center text-[13px] text-ink-muted">No {symbol} transactions yet.</p> : txs.map((t) => <TxRow key={t.id} tx={t} onClick={() => setOpen(t)} />)}
        </div>
      </Card>
      <TxDetailSheet tx={open} onClose={() => setOpen(null)} />
    </div>
  );
}
