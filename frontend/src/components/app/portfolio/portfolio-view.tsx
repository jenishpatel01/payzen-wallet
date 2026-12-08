"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { ArrowUpRight, CalendarClock, Download, Repeat, TrendingDown, TrendingUp } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, ChangeText, EmptyState, Segmented } from "@/components/ui/primitives";
import { Fiat, TokenAmount } from "@/components/ui/amount";
import { NetworkDot, TokenBadge } from "@/components/ui/token-badge";
import { ALLOCATION_SHADES } from "@/components/app/chart-colors";
import { AllocationDonut, PerformanceChart } from "@/components/app/lazy-charts";
import { Sparkline } from "@/components/app/sparkline";
import { usePortfolio } from "@/hooks/use-portfolio";
import { usePortfolioHistory } from "@/hooks/use-history";
import { ChartUnavailable, LiveValueNote, RefreshBalancesButton } from "@/components/app/live-ui";
import { BACKEND_ENABLED } from "@/lib/api/client";
import { NetworkWallet } from "@/components/wallet/network-wallet";
import { TxRow } from "@/components/app/tx-row";
import { usePrefs } from "@/lib/store/prefs";
import { useWallet } from "@/lib/store/wallet";
import { seriesChange, valueHoldings } from "@/lib/portfolio";
import { getAsset, getNetwork } from "@/lib/data/catalog";
import { SPENDING_BY_MONTH } from "@/lib/data/account";
import { downloadText, transactionsToCsv } from "@/lib/csv";
import { formatDate, formatFiat } from "@/lib/format";
import { toast } from "@/lib/store/toast";
import type { NetworkId, TimeRange } from "@/lib/types";

const RANGES: TimeRange[] = ["1D", "1W", "1M", "3M", "1Y", "ALL"];
type Tab = "holdings" | "networks" | "allocation" | "insights";

function Holdings() {
  const { summary } = usePortfolio();
  if (!summary.rows.length) return <EmptyState title="No assets on this network" body="Switch to All networks or receive funds to get started." action={<Button href="/receive" size="sm">Receive</Button>} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-[14px]">
        <caption className="sr-only">Holdings</caption>
        <thead>
          <tr className="text-[12px] text-ink-muted">
            <th className="pb-2 pl-3 font-medium">Asset</th>
            <th className="pb-2 font-medium">Price</th>
            <th className="pb-2 font-medium">24h</th>
            <th className="pb-2 font-medium">7d</th>
            <th className="pb-2 text-right font-medium">Balance</th>
            <th className="pb-2 text-right font-medium">P&amp;L</th>
            <th className="pb-2 pr-3 text-right font-medium">Allocation</th>
          </tr>
        </thead>
        <tbody>
          {summary.rows.map((r) => {
            const pct = summary.total ? (r.valueUsd / summary.total) * 100 : 0;
            return (
              <tr key={r.symbol} className="group border-t border-line">
                <td className="py-3 pl-3">
                  <Link href={`/portfolio/${r.symbol}`} className="flex items-center gap-3">
                    <TokenBadge symbol={r.symbol} size={36} />
                    <span>
                      <span className="block font-medium text-ink group-hover:underline">{r.name}</span>
                      <span className="flex items-center gap-1 text-[12px] text-ink-muted">
                        {r.networks.map((n) => (
                          <NetworkDot key={n} id={n as NetworkId} size={12} />
                        ))}
                        {r.networks.length} network{r.networks.length > 1 ? "s" : ""}
                      </span>
                    </span>
                  </Link>
                </td>
                <td className="tabular">{r.priced ? formatFiat(r.priceUsd, "USD", { decimals: r.priceUsd < 10 ? 3 : 2 }) : <span className="text-ink-muted">—</span>}</td>
                <td>{r.priced ? <ChangeText value={r.change24h} className="text-[13px]" /> : <span className="text-ink-muted">—</span>}</td>
                <td>{BACKEND_ENABLED ? <span className="text-[12px] text-ink-muted">—</span> : <Sparkline values={getAsset(r.symbol).spark} width={72} />}</td>
                <td className="text-right">
                  {r.priced ? <Fiat usd={r.valueUsd} className="block font-medium text-ink" /> : <span className="block text-[12.5px] text-ink-muted" title={r.valueReason ?? undefined}>No market value</span>}
                  <TokenAmount amount={r.amount} symbol={r.symbol} className="text-[12px] text-ink-muted" />
                </td>
                <td className="text-right">
                  {r.pnlKnown ? (
                    <>
                      <Fiat usd={r.pnlUsd} signed className={r.pnlUsd >= 0 ? "block text-emerald-deep" : "block text-danger"} />
                      <span className="text-[12px] text-ink-muted">{r.pnlPct >= 0 ? "+" : ""}{r.pnlPct.toFixed(1)}%</span>
                    </>
                  ) : (
                    <span className="text-[12px] text-ink-muted" title="No cost basis is known for this asset">—</span>
                  )}
                </td>
                <td className="pr-3">
                  <div className="ml-auto flex w-28 items-center gap-2">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/10">
                      <span className="block h-full rounded-full bg-obsidian" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="w-10 text-right tabular text-[12px] text-ink-soft">{pct.toFixed(1)}%</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Allocation() {
  const { summary, wallets } = usePortfolio();
  const byNetwork = useMemo(() => {
    const m = new Map<string, number>();
    wallets.forEach((w) => valueHoldings(w.holdings).forEach((h) => m.set(h.network, (m.get(h.network) ?? 0) + h.valueUsd)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [wallets]);
  const byWallet = wallets.map((w) => ({ name: w.name, value: valueHoldings(w.holdings).reduce((s, h) => s + h.valueUsd, 0) }));
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="flex flex-col items-center gap-4 rounded-[1.5rem] bg-card p-5 shadow-[var(--shadow-card)]">
        <p className="self-start text-[14px] font-medium">By asset</p>
        <AllocationDonut data={summary.allocation} size={190} />
        <ul className="w-full space-y-1.5 text-[13px]">
          {summary.allocation.map((a, i) => (
            <li key={a.symbol} className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: ALLOCATION_SHADES[i % ALLOCATION_SHADES.length] }} />
              {a.symbol}
              <span className="ml-auto tabular font-medium">{a.pct.toFixed(1)}%</span>
            </li>
          ))}
        </ul>
      </div>
      {[
        { title: "By network", rows: byNetwork.map(([k, v]) => ({ label: getNetwork(k as NetworkId).name, value: v, dot: getNetwork(k as NetworkId).accent })) },
        { title: "By wallet", rows: byWallet.map((w) => ({ label: w.name, value: w.value, dot: "var(--color-ink)" })) },
      ].map((block) => (
        <div key={block.title} className="rounded-[1.5rem] bg-card p-5 shadow-[var(--shadow-card)]">
          <p className="text-[14px] font-medium">{block.title}</p>
          <ul className="mt-4 space-y-4">
            {block.rows.map((r) => {
              const pct = summary.total ? (r.value / summary.total) * 100 : 0;
              return (
                <li key={r.label}>
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="flex items-center gap-2">
                      <span className="size-2.5 rounded-full" style={{ background: r.dot }} /> {r.label}
                    </span>
                    <Fiat usd={r.value} className="font-medium" />
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink/[0.07]">
                    <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function LiveInsights() {
  const { transactions } = usePortfolio();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="p-5">
        <CardHeader title="Financial intelligence" subtitle="Needs priced assets" />
        <p className="mt-3 text-[13.5px] text-ink-soft">
          Spending, income and category insights are calculated from fiat values. Testnet tokens have no market value, so PAYZEN shows no numbers here rather than made-up ones. They appear once you hold priced assets.
        </p>
      </Card>
      <Card tone="dark" className="p-5">
        <p className="text-[15px] font-medium text-paper">Activity export</p>
        <p className="mt-1 text-[13px] text-silver">Download every transaction in the current view as CSV.</p>
        <Button
          className="mt-4"
          variant="secondary"
          leading={<Download />}
          disabled={!transactions.length}
          onClick={() => {
            downloadText(`payzen-activity-${new Date().toISOString().slice(0, 10)}.csv`, transactionsToCsv(transactions));
            toast.success("Report exported", `${transactions.length} transactions`);
          }}
        >
          Download CSV
        </Button>
      </Card>
    </div>
  );
}

function Insights() {
  if (BACKEND_ENABLED) return <LiveInsights />;
  return <DemoInsights />;
}

function DemoInsights() {
  const { transactions } = usePortfolio();
  const recurring = useWallet((s) => s.recurring);
  const privacy = usePrefs((s) => s.privacyMode);
  const [since] = useState(() => Date.now() - 30 * 86_400_000);
  const spent = transactions.filter((t) => t.direction === "out" && t.status === "confirmed" && new Date(t.timestamp).getTime() > since);
  const received = transactions.filter((t) => t.direction === "in" && t.status === "confirmed" && new Date(t.timestamp).getTime() > since);
  const spentTotal = spent.reduce((s, t) => s + t.usdValue, 0);
  const receivedTotal = received.reduce((s, t) => s + t.usdValue, 0);
  const categories = useMemo(() => {
    const m = new Map<string, number>();
    spent.forEach((t) => m.set(t.category ?? "Other", (m.get(t.category ?? "Other") ?? 0) + t.usdValue));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [spent]);
  const activeRecurring = recurring.filter((r) => r.active);
  const monthlyRecurring = activeRecurring.reduce((s, r) => s + r.amount * getAsset(r.symbol).priceUsd * ({ weekly: 4.33, biweekly: 2.17, monthly: 1, quarterly: 1 / 3 } as const)[r.frequency], 0);
  const fees = transactions.reduce((s, t) => s + t.feeUsd, 0);

  const exportReport = () => {
    downloadText(`payzen-activity-${new Date().toISOString().slice(0, 10)}.csv`, transactionsToCsv(transactions));
    toast.success("Report exported", `${transactions.length} transactions`);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Spent · 30 days", value: spentTotal, icon: TrendingDown },
          { label: "Received · 30 days", value: receivedTotal, icon: TrendingUp },
          { label: "Recurring per month", value: monthlyRecurring, icon: Repeat },
          { label: "Network fees · all time", value: fees, icon: CalendarClock },
        ].map((k) => (
          <div key={k.label} className="rounded-[1.5rem] bg-card p-4 shadow-[var(--shadow-card)]">
            <k.icon className="size-4 text-ink-muted" />
            <p className="mt-3 text-[24px] font-medium tracking-heading">
              <Fiat usd={k.value} />
            </p>
            <p className="text-[12.5px] text-ink-muted">{k.label}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-[1.5rem] bg-card p-5 shadow-[var(--shadow-card)]">
          <CardHeader title="Spending pattern" subtitle="Money in vs out, last 6 months (sample)" />
          <div className="mt-4 h-56" role="img" aria-label="Monthly spending and income bar chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={SPENDING_BY_MONTH} barGap={4}>
                <XAxis dataKey="month" tick={{ fill: "#7b8581", fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: "rgb(128 140 134 / 0.12)" }}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <div className="rounded-xl bg-obsidian px-3 py-2 text-[12px] text-paper">
                        <p className="font-medium">{label}</p>
                        <p>In: {privacy ? "••••" : formatFiat(Number(payload[1]?.value ?? 0))}</p>
                        <p>Out: {privacy ? "••••" : formatFiat(Number(payload[0]?.value ?? 0))}</p>
                      </div>
                    ) : null
                  }
                />
                <Bar dataKey="spent" fill="var(--color-ink)" radius={[8, 8, 8, 8]} />
                <Bar dataKey="received" fill="#00C987" radius={[8, 8, 8, 8]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex gap-4 text-[12.5px] text-ink-muted">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-obsidian" /> Out</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-emerald" /> In</span>
          </div>
        </div>
        <div className="rounded-[1.5rem] bg-card p-5 shadow-[var(--shadow-card)]">
          <CardHeader title="Where it went" subtitle="Last 30 days by category" />
          <ul className="mt-4 space-y-3">
            {categories.length === 0 && <li className="text-[13px] text-ink-muted">No spending in the last 30 days.</li>}
            {categories.map(([c, v]) => (
              <li key={c}>
                <div className="flex justify-between text-[13px]">
                  <span>{c}</span>
                  <Fiat usd={v} className="font-medium" />
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink/[0.07]">
                  <div className="h-full rounded-full bg-emerald" style={{ width: `${spentTotal ? (v / spentTotal) * 100 : 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-[1.5rem] bg-card p-5 shadow-[var(--shadow-card)]">
          <CardHeader title="Recurring payment insights" action={<Link href="/payments?tab=recurring" className="text-[13px] font-medium text-ink-soft hover:text-ink">Manage</Link>} />
          <ul className="mt-3 divide-y divide-line">
            {recurring.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-3 text-[13.5px]">
                <span>
                  <span className="block font-medium">{r.label}</span>
                  <span className="text-[12px] text-ink-muted" suppressHydrationWarning>
                    {r.recipient} · {r.frequency} · next {formatDate(r.nextRun)}
                  </span>
                </span>
                <span className="text-right">
                  <TokenAmount amount={r.amount} symbol={r.symbol} className="block font-medium" />
                  <span className={r.active ? "text-[12px] text-emerald-deep" : "text-[12px] text-ink-muted"}>{r.active ? "Active" : "Paused"}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative overflow-hidden rounded-[1.5rem] bg-obsidian p-5 text-paper">
          <p className="text-[15px] font-medium">Financial activity report</p>
          <p className="mt-1 text-[13px] text-silver">Export every transaction in the current wallet and network view as CSV, ready for spreadsheets or tax tools.</p>
          <ul className="mt-4 space-y-1 text-[13px] text-paper/80">
            <li>• {transactions.length} transactions</li>
            <li>• Amounts, USD values, fees and categories</li>
            <li>• Generated on your device. Nothing is uploaded.</li>
          </ul>
          <Button className="mt-5" variant="secondary" leading={<Download />} onClick={exportReport}>
            Download CSV report
          </Button>
        </div>
      </div>
    </div>
  );
}

function RecentActivity() {
  const { transactions } = usePortfolio();
  const recent = transactions.slice(0, 5);
  return (
    <Card className="p-3 sm:p-4">
      <CardHeader className="px-2 pt-1" title="Recent activity" subtitle="In the current wallet and network view" action={<Link href="/activity" className="text-[13px] font-medium text-ink-soft hover:text-ink">See all</Link>} />
      {recent.length ? (
        <div className="mt-2">
          {recent.map((t) => (
            <TxRow key={t.id} tx={t} compact />
          ))}
        </div>
      ) : (
        <EmptyState title="No activity here yet" className="py-8" />
      )}
    </Card>
  );
}

export function PortfolioView() {
  const { summary } = usePortfolio();
  const [range, setRange] = useState<TimeRange>("3M");
  const [tab, setTab] = useState<Tab>("holdings");
  const history = usePortfolioHistory(range, summary.total, 3);
  const series = history.series;
  const change = series ? seriesChange(series) : null;
  const best = [...summary.rows].sort((a, b) => b.change24h - a.change24h)[0];
  const worst = [...summary.rows].sort((a, b) => a.change24h - b.change24h)[0];
  const high = series ? Math.max(...series.map((p) => p.value)) : null;
  const low = series ? Math.min(...series.map((p) => p.value)) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Portfolio</h1>
          <p className="text-[14px] text-ink-muted">Complete visibility across every wallet and network.</p>
        </div>
        <div className="flex gap-2">
          <RefreshBalancesButton />
          <Button href="/swap" variant="secondary" size="sm" leading={<ArrowUpRight />}>
            Rebalance with Swap
          </Button>
        </div>
      </div>

      <Reveal>
        <Card className="min-w-0 p-5 sm:p-7">
          <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-[13px] text-ink-muted">Portfolio value</p>
                  <p className="text-[clamp(2.2rem,4.6vw,3.2rem)] font-medium leading-none tracking-display">
                    <Fiat usd={summary.total} className="font-sans" />
                  </p>
                  {change && (
                    <p className="mt-2 text-[13px]">
                      <span className={change.pct >= 0 ? "text-emerald-deep" : "text-danger"}>
                        <Fiat usd={change.abs} signed /> ({change.pct >= 0 ? "+" : ""}
                        {change.pct.toFixed(2)}%)
                      </span>{" "}
                      <span className="text-ink-muted">over {range}</span>
                    </p>
                  )}
                  <LiveValueNote partial={summary.partial} />
                </div>
                <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
                  <Segmented label="Range" size="sm" value={range} onChange={setRange} options={RANGES} />
                </div>
              </div>
              <div className="mt-4">
                {series ? <PerformanceChart data={series} range={range} positive={(change?.pct ?? 0) >= 0} height={260} /> : <ChartUnavailable reason={history.reason} loading={history.loading} height={260} />}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-2 self-start lg:grid-cols-1">
              {[
                ["All-time P&L", summary.pnlKnown ? <Fiat key="p" usd={summary.pnlUsd} signed className={summary.pnlUsd >= 0 ? "text-emerald-deep" : "text-danger"} /> : <span key="p" className="text-ink-muted">Not available</span>],
                ["Today (24h)", <span key="d" className={summary.change24hUsd >= 0 ? "text-emerald-deep" : "text-danger"}><Fiat usd={summary.change24hUsd} signed /> <span className="text-[12px]">({summary.change24hPct >= 0 ? "+" : ""}{summary.change24hPct.toFixed(2)}%)</span></span>],
                ["Period high", high === null ? "—" : <Fiat key="h" usd={high} />],
                ["Period low", low === null ? "—" : <Fiat key="l" usd={low} />],
                ["Best 24h", best ? <span key="b">{best.symbol} <ChangeText value={best.change24h} className="text-[13px]" /></span> : "—"],
                ["Worst 24h", worst ? <span key="w">{worst.symbol} <ChangeText value={worst.change24h} className="text-[13px]" /></span> : "—"],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-2xl bg-card p-3.5 shadow-sm">
                  <dt className="text-[12px] text-ink-muted">{k}</dt>
                  <dd className="mt-0.5 text-[15px] font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Card>
      </Reveal>

      <Segmented
        label="Portfolio section"
        value={tab}
        onChange={setTab}
        options={[
          { value: "holdings", label: "Holdings" },
          { value: "networks", label: "Networks" },
          { value: "allocation", label: "Allocation" },
          { value: "insights", label: "Financial intelligence" },
        ]}
      />
      <Reveal key={tab} distance={10}>
        {tab === "holdings" ? (
          <Card className="p-2 sm:p-3">
            <Holdings />
          </Card>
        ) : tab === "networks" ? (
          <NetworkWallet />
        ) : tab === "allocation" ? (
          <Allocation />
        ) : (
          <Insights />
        )}
      </Reveal>
      <RecentActivity />
    </div>
  );
}
