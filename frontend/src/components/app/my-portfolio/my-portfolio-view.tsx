"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotionConfig } from "framer-motion";
import { ArrowDownRight, ArrowUpRight, BadgeCheck, CircleDashed, Info, Plus, RefreshCw, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Pill, Segmented, Skeleton } from "@/components/ui/primitives";
import { SelectMenu } from "@/components/ui/select-menu";
import { TokenBadge } from "@/components/ui/token-badge";
import { BACKEND_ENABLED } from "@/lib/api/client";
import { usersApi } from "@/lib/api/endpoints";
import { myPortfolioApi, type PortfolioHoldingDto, type PortfolioOverview, type ValueHistory, type ValueRange } from "@/lib/api/portfolio";
import { FIAT_CATALOGUE, formatMoney, type FiatCurrency } from "@/lib/currencies";
import { timeAgo } from "@/lib/format";
import { usePrefs } from "@/lib/store/prefs";
import { toast } from "@/lib/store/toast";
import { cn } from "@/lib/utils";
import { AddHoldingSheet, ENTRY_LABEL, HoldingSheet, errorText } from "./holding-sheets";

const ValueChart = dynamic(() => import("./value-chart").then((m) => m.ValueChart), { ssr: false, loading: () => <Skeleton className="h-[260px] w-full rounded-3xl" /> });

const RANGES: ValueRange[] = ["24H", "7D", "1M", "3M", "6M", "1Y", "ALL"];
const REASON: Record<string, string> = {
  PRICE_UNAVAILABLE: "No price right now",
  PROVIDER_NOT_CONFIGURED: "Prices are not configured",
  NO_PRICE_SOURCE: "Custom asset: no market price",
  RATE_UNAVAILABLE: "No exchange rate right now",
  TESTNET_NO_MARKET_VALUE: "Testnet: no market value",
  BALANCE_NOT_LOADED: "Balance not loaded yet",
  LEDGER_INVALID: "Ledger needs a correction",
};
/** Brand colours as theme variables, so the dark slices turn light in dark mode instead of vanishing. */
const SLICE = ["var(--color-emerald)", "var(--color-mint)", "var(--color-ink)", "var(--color-silver)", "var(--color-emerald-deep)", "var(--color-ink-soft)", "var(--color-ink-muted)"];
type Filter = "all" | "manual" | "on_chain";

/** Loads on mount and whenever `currency` or `version` changes; keeps the last result while reloading. */
function useOverview(currency: FiatCurrency, version: number) {
  const key = `${currency}:${version}`;
  const [state, setState] = useState<{ key: string | null; data: PortfolioOverview | null; error: string | null }>({ key: null, data: null, error: null });
  useEffect(() => {
    if (!BACKEND_ENABLED) return;
    let live = true;
    myPortfolioApi.overview(currency).then(
      (data) => live && setState({ key, data, error: null }),
      (err: unknown) => live && setState((s) => ({ key, data: s.data, error: errorText(err, "Couldn't load your portfolio.") })),
    );
    return () => {
      live = false;
    };
  }, [currency, key]);
  return { data: state.data, error: state.error, loading: state.key !== key };
}

function useHistory(currency: FiatCurrency, range: ValueRange, version: number) {
  const key = `${currency}:${range}:${version}`;
  const [state, setState] = useState<{ key: string | null; data: ValueHistory | null }>({ key: null, data: null });
  useEffect(() => {
    if (!BACKEND_ENABLED) return;
    let live = true;
    myPortfolioApi.history(range, currency).then(
      (data) => live && setState({ key, data }),
      () => live && setState({ key, data: null }),
    );
    return () => {
      live = false;
    };
  }, [currency, range, key]);
  return state.key === key ? state.data : null;
}

/** Money with Privacy Mode: the real value is not rendered at all when hidden. */
function Money({ value, currency, signed, className }: { value: string | null | undefined; currency: string; signed?: boolean; className?: string }) {
  const privacy = usePrefs((s) => s.privacyMode);
  return <span className={cn("tabular", className)}>{privacy ? "••••" : formatMoney(value, currency, { signed })}</span>;
}

function Delta({ pct, className }: { pct: string | null; className?: string }) {
  if (pct === null) return <span className={cn("text-ink-muted", className)}>—</span>;
  const up = !pct.startsWith("-");
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 tabular font-medium", up ? "text-emerald-deep" : "text-danger", className)}>
      <Icon className="size-3.5" aria-hidden />
      {pct.replace(/^-/, "")}%<span className="sr-only">{up ? " up" : " down"}</span>
    </span>
  );
}

export function MyPortfolioView() {
  const currency = usePrefs((s) => s.currency);
  const setCurrency = usePrefs((s) => s.setCurrency);
  const [range, setRange] = useState<ValueRange>("1M");
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const { data, error, loading } = useOverview(currency, version);
  const history = useHistory(currency, range, version);
  const reduce = useReducedMotionConfig();

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const changeCurrency = async (c: FiatCurrency) => {
    setCurrency(c);
    try {
      await usersApi.updateSettings({ currency: c });
    } catch {
      toast.warning("Display currency not saved", "It applies on this device until you try again.");
    }
  };

  const holdings = useMemo(() => (data?.holdings ?? []).filter((h) => filter === "all" || h.source === filter), [data, filter]);

  if (!BACKEND_ENABLED)
    return (
      <Card tone="white" className="mx-auto max-w-xl p-8 text-center">
        <Wallet className="mx-auto size-8 text-ink-muted" />
        <h1 className="mt-3 text-[22px] font-medium tracking-heading">My Portfolio</h1>
        <p className="mt-2 text-[14px] text-ink-muted">Track crypto and cash by hand, next to your connected wallets. It needs a PAYZEN account, so it isn&apos;t part of the offline demo: nothing here is simulated.</p>
      </Card>
    );

  const item = (i: number) => (reduce ? {} : { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45, delay: 0.05 * i, ease: [0.22, 1, 0.36, 1] as const } });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium uppercase tracking-eyebrow text-ink-muted">Portfolio tracker</p>
          <h1 className="text-[30px] font-medium tracking-display text-ink">My Portfolio</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu
            size="chip"
            label="Display currency"
            value={currency}
            onChange={(c) => void changeCurrency(c)}
            options={FIAT_CATALOGUE.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }))}
          />
          <Button size="sm" variant="secondary" leading={<RefreshCw className={cn(loading && "animate-spin")} />} onClick={refresh} aria-label="Refresh">
            Refresh
          </Button>
          <Button size="sm" leading={<Plus />} onClick={() => setAdding(true)}>
            Add holding
          </Button>
        </div>
      </header>

      {error && !data && (
        <Card className="p-6" role="alert">
          <p className="text-[15px] font-medium text-ink">{error}</p>
          <Button className="mt-3" size="sm" variant="secondary" onClick={refresh}>
            Try again
          </Button>
        </Card>
      )}

      {!data && !error && (
        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]" aria-busy="true" aria-label="Loading My Portfolio">
          <Skeleton className="h-64 rounded-[var(--radius-card)]" />
          <Skeleton className="h-64 rounded-[var(--radius-card)]" />
        </div>
      )}

      {data && (
        <>
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            {/* Balance card */}
            <motion.section {...item(0)} aria-labelledby="mp-total" className="pz-tile relative overflow-hidden rounded-[var(--radius-card)] p-6 text-paper sm:p-7">
              <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-emerald/25 blur-3xl" />
              <div aria-hidden className="pointer-events-none absolute -bottom-28 left-10 size-64 rounded-full bg-mint/10 blur-3xl" />
              <div className="relative">
                <p id="mp-total" className="text-[13px] text-silver">Total value · {data.currency}</p>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.p key={`${data.currency}-${data.totals.value}`} initial={reduce ? false : { opacity: 0, y: 8, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.35 }} className="mt-1 text-[clamp(34px,6vw,52px)] font-medium leading-none tracking-display">
                    <Money value={data.totals.value} currency={data.currency} />
                  </motion.p>
                </AnimatePresence>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px]">
                  <span className="inline-flex items-center gap-1.5">
                    <Money value={data.totals.change24h.value} currency={data.currency} signed className={data.totals.change24h.value.startsWith("-") ? "text-[#ff8a8f]" : "text-mint"} />
                    <Delta pct={data.totals.change24h.pct} className="text-[13px] [&]:text-inherit" />
                    <span className="text-silver">24h</span>
                  </span>
                  {data.totals.partial && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[12px] text-silver" title="Some holdings have no price or rate right now and are not in the total.">
                      <CircleDashed className="size-3.5" /> Partial total
                    </span>
                  )}
                </div>
                <SourceSplit overview={data} />
              </div>
            </motion.section>

            {/* P&L */}
            <motion.section {...item(1)} aria-label="Profit and loss" className="grid gap-3">
              <Stat label="Invested" value={data.totals.invested.value} currency={data.currency} note={data.totals.invested.complete ? null : "Some purchases have no price"} />
              <Stat
                label="Unrealized P&L"
                value={data.totals.unrealizedPnl.value}
                currency={data.currency}
                signed
                pct={data.totals.unrealizedPnl.pct}
                note={data.totals.unrealizedPnl.complete ? null : "Only holdings with a complete cost basis"}
                info={data.totals.unrealizedPnl.basis}
              />
              <Stat label="Realized P&L" value={data.totals.realizedPnl.value} currency={data.currency} signed note={data.totals.realizedPnl.complete ? null : "Some sales have an unknown cost basis"} />
            </motion.section>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <motion.section {...item(2)} aria-labelledby="mp-perf">
              <Card tone="white" className="p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="mp-perf" className="text-[17px] font-medium tracking-heading">Performance</h2>
                  <Segmented label="Time range" size="sm" value={range} onChange={setRange} options={RANGES} />
                </div>
                <div className="mt-4">
                  {!history ? (
                    <Skeleton className="h-[260px] w-full rounded-3xl" />
                  ) : history.available ? (
                    <ValueChart points={history.points} currency={history.currency} range={range} />
                  ) : (
                    <div className="grid h-[260px] place-items-center rounded-3xl bg-mist px-6 text-center">
                      <div>
                        <p className="text-[15px] font-medium text-ink">History is still being recorded</p>
                        <p className="mx-auto mt-1 max-w-sm text-[13px] text-ink-muted">
                          {history.trackingSince ? `Tracking began ${new Date(history.trackingSince).toLocaleString()}. ` : "Tracking starts when you add your first holding. "}
                          PAYZEN records your total every hour and never back-fills earlier performance.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            </motion.section>

            <motion.section {...item(3)} aria-labelledby="mp-alloc">
              <Card tone="white" className="h-full p-5 sm:p-6">
                <h2 id="mp-alloc" className="text-[17px] font-medium tracking-heading">Allocation</h2>
                {data.allocation.length ? <Allocation slices={data.allocation} currency={data.currency} /> : <p className="mt-6 text-[13.5px] text-ink-muted">Nothing valued yet.</p>}
              </Card>
            </motion.section>
          </div>

          {(data.performers.top.length > 0 || data.performers.bottom.length > 0) && (
            <motion.section {...item(4)} aria-label="Top and underperforming assets" className="grid gap-4 md:grid-cols-2">
              <Performers title="Top performers" icon={<TrendingUp className="size-4 text-emerald-deep" />} items={data.performers.top} />
              {data.performers.bottom.length > 0 && <Performers title="Underperformers" icon={<TrendingDown className="size-4 text-danger" />} items={data.performers.bottom} />}
            </motion.section>
          )}

          <motion.section {...item(5)} aria-labelledby="mp-holdings">
            <Card tone="white" className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="mp-holdings" className="text-[17px] font-medium tracking-heading">Holdings</h2>
                <Segmented
                  label="Show"
                  size="sm"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: "all", label: "All" },
                    { value: "manual", label: `Manual · ${data.totals.manual.count}` },
                    { value: "on_chain", label: `Wallets · ${data.totals.onChain.count}` },
                  ]}
                />
              </div>
              {holdings.length === 0 ? (
                <EmptyState
                  className="mt-4"
                  title={filter === "on_chain" ? "No connected-wallet balances" : "Nothing tracked yet"}
                  body={filter === "on_chain" ? "Create or import a wallet to see its verified on-chain balances here." : "Add Bitcoin, Ethereum, stablecoins or cash. You don't need a wallet to track them."}
                  action={filter !== "on_chain" ? <Button size="sm" leading={<Plus />} onClick={() => setAdding(true)}>Add holding</Button> : undefined}
                />
              ) : (
                <ul className="mt-4 grid gap-2.5 md:grid-cols-2">
                  <AnimatePresence initial={false}>
                    {holdings.map((h, i) => (
                      <motion.li key={h.id} layout={!reduce} initial={reduce ? false : { opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.25, delay: reduce ? 0 : Math.min(i, 8) * 0.03 }}>
                        <HoldingCard h={h} currency={data.currency} onOpen={h.source === "manual" ? () => setOpenId(h.id) : undefined} />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              )}
            </Card>
          </motion.section>

          <motion.section {...item(6)} aria-labelledby="mp-activity">
            <Card tone="white" className="p-5 sm:p-6">
              <h2 id="mp-activity" className="text-[17px] font-medium tracking-heading">Recent activity</h2>
              {data.activity.length === 0 ? (
                <p className="mt-3 text-[13.5px] text-ink-muted">Buys, sells, deposits and corrections you record appear here.</p>
              ) : (
                <ol className="relative mt-4 space-y-3 border-l border-line pl-5">
                  {data.activity.map((a) => (
                    <li key={a.id} className="relative">
                      <span aria-hidden className={cn("absolute -left-[26px] top-1.5 size-2.5 rounded-full ring-4 ring-card", a.status === "active" ? "bg-emerald" : "bg-silver")} />
                      <button type="button" className="w-full text-left" onClick={() => setOpenId(a.holding.id)}>
                        <p className="text-[14px] text-ink">
                          <span className="font-medium">{ENTRY_LABEL[a.type]}</span> {a.holding.kind === "FIAT" ? formatMoney(a.quantity, a.holding.symbol) : `${a.quantity} ${a.holding.symbol}`}
                          {a.unitPrice && <span className="text-ink-muted"> @ {formatMoney(a.unitPrice, a.holding.costCurrency)}</span>}
                          {a.status !== "active" && <Pill className="ml-2" tone={a.status === "voided" ? "danger" : "neutral"}>{a.status}</Pill>}
                        </p>
                        <p className="text-[12px] text-ink-muted">
                          {new Date(a.occurredAt).toLocaleDateString()} · recorded {timeAgo(a.createdAt)}
                        </p>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </motion.section>

          <p className="flex items-start gap-1.5 text-[12px] text-ink-muted">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            Manual holdings are what you entered and are not verified. Wallet balances are read from the blockchain. Prices and exchange rates come from the market-data provider, with their time shown on each holding. Updated {timeAgo(data.generatedAt)}.
          </p>
        </>
      )}

      <AddHoldingSheet open={adding} onClose={() => setAdding(false)} onAdded={refresh} displayCurrency={currency} />
      <HoldingSheet holdingId={openId} onClose={() => setOpenId(null)} onChanged={refresh} />
    </div>
  );
}

function SourceSplit({ overview }: { overview: PortfolioOverview }) {
  const total = Number(overview.totals.value) || 0;
  const manualPct = total > 0 ? (Number(overview.totals.manual.value) / total) * 100 : 0;
  return (
    <div className="mt-6">
      <div className="flex h-2 overflow-hidden rounded-full bg-white/10" role="img" aria-label={`Manual ${manualPct.toFixed(0)} percent, connected wallets ${(100 - manualPct).toFixed(0)} percent`}>
        <motion.span className="h-full bg-mint" initial={{ width: 0 }} animate={{ width: `${total ? manualPct : 0}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
        <motion.span className="h-full bg-emerald" initial={{ width: 0 }} animate={{ width: `${total ? 100 - manualPct : 0}%` }} transition={{ duration: 0.8, delay: 0.1, ease: [0.22, 1, 0.36, 1] }} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-[12.5px]">
        <div>
          <dt className="flex items-center gap-1.5 text-silver">
            <span className="size-2 rounded-full bg-mint" /> Manual · {overview.totals.manual.count}
          </dt>
          <dd className="mt-0.5 text-[15px] text-paper">
            <Money value={overview.totals.manual.value} currency={overview.currency} />
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-silver">
            <span className="size-2 rounded-full bg-emerald" /> Connected wallets · {overview.totals.onChain.count}
          </dt>
          <dd className="mt-0.5 text-[15px] text-paper">
            <Money value={overview.totals.onChain.value} currency={overview.currency} />
          </dd>
        </div>
      </dl>
    </div>
  );
}

function Stat({ label, value, currency, signed, pct, note, info }: { label: string; value: string; currency: string; signed?: boolean; pct?: string | null; note: string | null; info?: string }) {
  const negative = signed && value.startsWith("-");
  return (
    <Card tone="white" className="flex items-center justify-between gap-3 p-5">
      <div className="min-w-0">
        <p className="flex items-center gap-1 text-[13px] text-ink-muted">
          {label}
          {info && (
            <span title={info} className="cursor-help">
              <Info className="size-3.5" aria-label={info} />
            </span>
          )}
        </p>
        <p className={cn("mt-1 text-[22px] font-medium tracking-heading", signed && (negative ? "text-danger" : value !== "0.00" && value !== "0" ? "text-emerald-deep" : "text-ink"))}>
          <Money value={value} currency={currency} signed={signed} />
        </p>
        {note && <p className="mt-0.5 text-[12px] text-warning">{note}</p>}
      </div>
      {pct !== undefined && <Delta pct={pct} className="text-[14px]" />}
    </Card>
  );
}

function Allocation({ slices, currency }: { slices: { symbol: string; value: string; pct: string }[]; currency: string }) {
  const reduce = useReducedMotionConfig();
  return (
    <div className="mt-4">
      <div className="flex h-3 overflow-hidden rounded-full bg-mist" role="img" aria-label={slices.map((s) => `${s.symbol} ${s.pct}%`).join(", ")}>
        {slices.map((s, i) => (
          <motion.span key={s.symbol} className="h-full" style={{ background: SLICE[i % SLICE.length] }} initial={{ width: 0 }} animate={{ width: `${s.pct}%` }} transition={{ duration: reduce ? 0 : 0.7, delay: reduce ? 0 : i * 0.06, ease: [0.22, 1, 0.36, 1] }} />
        ))}
      </div>
      <ul className="mt-4 space-y-2.5">
        {slices.slice(0, 7).map((s, i) => (
          <li key={s.symbol} className="flex items-center gap-3 text-[14px]">
            <span className="size-2.5 shrink-0 rounded-full ring-1 ring-ink/10" style={{ background: SLICE[i % SLICE.length] }} />
            <span className="flex-1 font-medium text-ink">{s.symbol}</span>
            <Money value={s.value} currency={currency} className="text-ink-muted" />
            <span className="w-14 text-right tabular text-ink">{s.pct}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Performers({ title, icon, items }: { title: string; icon: React.ReactNode; items: PortfolioOverview["performers"]["top"] }) {
  return (
    <Card tone="white" className="p-5">
      <h3 className="flex items-center gap-2 text-[15px] font-medium">
        {icon} {title}
      </h3>
      <ul className="mt-3 space-y-2">
        {items.map((p) => (
          <li key={p.id} className="flex items-center gap-3">
            <TokenBadge symbol={p.symbol} size={28} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium text-ink">{p.name}</span>
              <span className="block text-[11.5px] text-ink-muted">{p.basis === "unrealized_pct" ? "Return on cost" : "Last 24 hours"}</span>
            </span>
            <Delta pct={p.pct} className="text-[13.5px]" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function HoldingCard({ h, currency, onOpen }: { h: PortfolioHoldingDto; currency: string; onOpen?: () => void }) {
  const Comp = onOpen ? "button" : "div";
  return (
    <Comp
      {...(onOpen ? { type: "button" as const, onClick: onOpen } : {})}
      className={cn(
        "group flex w-full items-center gap-3 rounded-3xl bg-mist/70 p-4 text-left ring-1 ring-transparent transition-[box-shadow,background,transform] duration-200",
        onOpen && "hover:bg-card hover:shadow-[var(--shadow-card)] hover:ring-ink/8 active:scale-[0.995]",
      )}
    >
      <TokenBadge symbol={h.symbol} size={40} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[15px] font-medium text-ink">{h.name}</span>
          {h.source === "on_chain" ? (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-mint-pale px-1.5 py-px text-[10.5px] font-medium text-emerald-deep" title="Read from the blockchain">
              <BadgeCheck className="size-3" /> On-chain
            </span>
          ) : (
            <span className="rounded-full bg-ink/6 px-1.5 py-px text-[10.5px] font-medium text-ink-soft" title="Entered by you, not verified">
              Manual
            </span>
          )}
        </span>
        <span className="block truncate text-[12.5px] text-ink-muted tabular">
          {h.kind === "FIAT" ? formatMoney(h.quantity, h.symbol) : `${h.quantity ?? "—"} ${h.symbol}`}
          {h.network && ` · ${h.network}`}
          {h.isTestnet && " · testnet"}
        </span>
      </span>
      <span className="text-right">
        {h.value !== null ? <Money value={h.value} currency={currency} className="block text-[15px] font-medium text-ink" /> : <span className="block text-[12px] text-ink-muted">{REASON[h.valueUnavailableReason ?? ""] ?? "No value"}</span>}
        {h.unrealizedPnl ? (
          <span className={cn("block text-[12px] tabular", h.unrealizedPnl.value.startsWith("-") ? "text-danger" : "text-emerald-deep")}>
            {formatMoney(h.unrealizedPnl.value, h.unrealizedPnl.currency, { signed: true })}
            {h.unrealizedPnl.pct && ` (${h.unrealizedPnl.pct}%)`}
          </span>
        ) : h.change24hPct ? (
          <Delta pct={Number(h.change24hPct).toFixed(2)} className="text-[12px]" />
        ) : null}
        {(h.price?.stale || h.fx?.stale) && <span className="block text-[11px] text-warning">Stale {h.fx?.stale ? "rate" : "price"}</span>}
      </span>
    </Comp>
  );
}
