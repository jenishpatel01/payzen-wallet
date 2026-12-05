"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, ChartCandlestick } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState } from "@/components/ui/primitives";
import { NetworkDot, TokenBadge } from "@/components/ui/token-badge";
import { TxRow } from "@/components/app/tx-row";
import { TxDetailSheet } from "@/components/app/tx-detail-sheet";
import { RefreshBalancesButton } from "@/components/app/live-ui";
import { getNetwork } from "@/lib/data/catalog";
import { getCoinBySymbol } from "@/lib/market/catalog";
import { useWallet } from "@/lib/store/wallet";
import type { Transaction } from "@/lib/types";

/** Live asset page: exact balances per wallet and network, and this asset's transactions. No invented price chart. */
export function LiveAssetView({ symbol }: { symbol: string }) {
  const wallets = useWallet((s) => s.wallets);
  const txs = useWallet((s) => s.transactions).filter((t) => t.symbol === symbol || t.toSymbol === symbol);
  const [open, setOpen] = useState<Transaction | null>(null);
  const positions = wallets.flatMap((w) => w.holdings.filter((h) => h.symbol === symbol).map((h) => ({ wallet: w.name, ...h })));
  const coin = getCoinBySymbol(symbol);

  return (
    <div className="space-y-4">
      <Link href="/portfolio" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Portfolio
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <TokenBadge symbol={symbol} size={56} />
          <div>
            <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">{symbol}</h1>
            <p className="text-[14px] text-ink-muted">Testnet balances · no market value</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button href="/send" size="sm" leading={<ArrowUpRight />}>
            Send
          </Button>
          <Button href={`/receive?asset=${symbol}`} size="sm" variant="secondary" leading={<ArrowDownLeft />}>
            Receive
          </Button>
          <RefreshBalancesButton />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <Card className="p-5">
          <CardHeader title="Positions" subtitle="Exact balances read from each network" />
          {positions.length === 0 ? (
            <EmptyState title={`No ${symbol} yet`} body="Receive some on a supported testnet, then refresh balances." className="py-8" />
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {positions.map((p) => (
                <li key={`${p.live?.accountId}-${p.live?.networkId}`} className="flex items-center gap-3 py-3">
                  <NetworkDot id={p.network} size={22} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-ink">{getNetwork(p.network).name}</span>
                    <span className="text-[12px] text-ink-muted" suppressHydrationWarning>
                      {p.wallet}
                      {p.live?.fetchedAt ? ` · read ${new Date(p.live.fetchedAt).toLocaleString()}` : ""}
                    </span>
                  </span>
                  <span className="tabular text-[14px] font-medium text-ink">
                    {p.live?.amountExact ?? p.amount} {symbol}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card tone="dark" className="p-5">
          <p className="flex items-center gap-2 text-[15px] font-medium text-paper">
            <ChartCandlestick className="size-4 text-mint" /> Market price
          </p>
          <p className="mt-2 text-[13px] text-silver">Test tokens have no price, so PAYZEN shows no value or chart for them.</p>
          {coin && (
            <Button className="mt-4" size="sm" variant="secondary" href={`/markets/${coin.id}`}>
              See {coin.name} on mainnet markets
            </Button>
          )}
        </Card>
      </div>

      <Card className="p-3 sm:p-4">
        <CardHeader className="px-2 pt-1" title="Transactions" subtitle={`${txs.length} with ${symbol}`} />
        {txs.length ? (
          <div className="mt-2">
            {txs.map((t) => (
              <TxRow key={t.id} tx={t} onClick={() => setOpen(t)} />
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-[13px] text-ink-muted">No transactions with {symbol} yet.</p>
        )}
      </Card>
      <TxDetailSheet tx={open} onClose={() => setOpen(null)} />
    </div>
  );
}
