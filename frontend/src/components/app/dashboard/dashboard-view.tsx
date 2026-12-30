"use client";
import { RippleLink } from "@/components/ui/ripple-button";

import Link from "next/link";
import { useState } from "react";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Bot, Repeat2, ShieldCheck, Sparkles } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, ChangeText, Segmented } from "@/components/ui/primitives";
import { Fiat, TokenAmount } from "@/components/ui/amount";
import { TokenBadge } from "@/components/ui/token-badge";
import { WalletBalance, type WalletAccount } from "@/components/ui/wallet-balance";
import { MoneyCard, type Contact as MoneyContact, type Transaction as MoneyTx, type TransferRequest } from "@/components/ui/money-card";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { ALLOCATION_SHADES } from "@/components/app/chart-colors";
import { AllocationDonut, PerformanceChart } from "@/components/app/lazy-charts";
import { Sparkline } from "@/components/app/sparkline";
import { TxRow, txTitle } from "@/components/app/tx-row";
import { TxDetailSheet } from "@/components/app/tx-detail-sheet";
import { usePortfolio } from "@/hooks/use-portfolio";
import { usePrefs } from "@/lib/store/prefs";
import { newId, useWallet } from "@/lib/store/wallet";
import { toast } from "@/lib/store/toast";
import { seriesChange, walletValue } from "@/lib/portfolio";
import { walletHealth } from "@/lib/security";
import { getAsset } from "@/lib/data/catalog";
import { ProfileAvatar } from "@/components/app/profile-editor";
import { useProfile } from "@/lib/store/profile";
import { useHydrated } from "@/hooks/use-hydrated";
import { awaitConfirmation, estimateFees, submitTransfer } from "@/lib/services/transactions";
import type { TimeRange, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";
import { BACKEND_ENABLED } from "@/lib/api/client";
import { useLive } from "@/lib/live/session";
import { usePortfolioHistory } from "@/hooks/use-history";
import { ChartUnavailable, LiveValueNote, RefreshBalancesButton } from "@/components/app/live-ui";
import { useMarkets } from "@/hooks/use-market";
import { joinRows } from "@/lib/market/derive";
import { formatPrice } from "@/lib/market/format";
import { MarketLogo, PriceChangeIndicator } from "@/components/markets/market-ui";

const RANGES: TimeRange[] = ["1D", "1W", "1M", "3M", "1Y", "ALL"];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/* ───────────── Balance + performance ───────────── */

function BalanceCard() {
  const { summary } = usePortfolio();
  const [range, setRange] = useState<TimeRange>("1M");
  const history = usePortfolioHistory(range, summary.total, 7);
  const series = history.series;
  const change = series ? seriesChange(series) : null;
  return (
    <Card className="min-w-0 p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[13px] font-medium text-ink-muted">Total portfolio balance</p>
          <p className="mt-1 text-[clamp(2.4rem,5vw,3.5rem)] font-medium leading-none tracking-display text-ink">
            <Fiat usd={summary.total} className="font-sans" />
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
            <span className="flex items-center gap-1.5">
              <ChangeText value={summary.change24hPct} /> <span className="text-ink-muted">24h ·</span>
              <Fiat usd={summary.change24hUsd} signed className="text-ink-soft" />
            </span>
            {change && (
              <span className="text-ink-muted">
                {range} <span className={change.pct >= 0 ? "text-emerald-deep" : "text-danger"}>{change.pct >= 0 ? "+" : ""}{change.pct.toFixed(2)}%</span>
              </span>
            )}
            <span className="text-ink-muted" title={summary.pnlKnown ? undefined : "PAYZEN has no cost basis for these assets yet, so it doesn't show profit or loss."}>
              All-time P&amp;L {summary.pnlKnown ? <Fiat usd={summary.pnlUsd} signed className={summary.pnlUsd >= 0 ? "text-emerald-deep" : "text-danger"} /> : <span className="text-ink-soft">not available</span>}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button href="/send" size="sm" leading={<ArrowUpRight />}>
            Send
          </Button>
          <Button href="/receive" size="sm" variant="secondary" leading={<ArrowDownLeft />}>
            Receive
          </Button>
          <Button href="/swap" size="sm" variant="soft" leading={<Repeat2 />}>
            Swap
          </Button>
          <RefreshBalancesButton />
        </div>
      </div>
      <LiveValueNote partial={summary.partial} />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <RippleLink href="/copilot?q=Summarise%20my%20wallet%20activity%20this%20week" className="group inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-card px-3 py-1.5 text-[12.5px] font-medium text-ink shadow-sm">
          <Sparkles className="size-3.5 text-emerald-deep" /> Ask Copilot why
          <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
        </RippleLink>
        <div className="max-w-full overflow-x-auto [scrollbar-width:none]">
          <Segmented label="Chart range" size="sm" value={range} onChange={setRange} options={RANGES} />
        </div>
      </div>
      <div className="mt-3">{series ? <PerformanceChart data={series} range={range} positive={(change?.pct ?? 0) >= 0} /> : <ChartUnavailable reason={history.reason} loading={history.loading} />}</div>
    </Card>
  );
}

/* ───────────── Wallet balances (EasyUI WalletBalance) ───────────── */

function WalletsCard() {
  const wallets = useWallet((s) => s.wallets);
  const privacy = usePrefs((s) => s.privacyMode);
  const setPrivacy = usePrefs((s) => s.setPrivacyMode);
  const tones = {
    emerald: { bg: "linear-gradient(135deg,#00C987,#00A06C)", amount: "rgba(16,19,19,0.72)", dark: true },
    graphite: { bg: "linear-gradient(135deg,#2A3330,#1B2220)", amount: "#A6B0AC", dark: false },
    silver: { bg: "linear-gradient(135deg,#F5F7F6,#C9D0CD)", amount: "#4F5754", dark: true },
  } as const;
  const accounts: WalletAccount[] = wallets.slice(0, 3).map((w) => ({
    id: w.id,
    name: w.name,
    balance: walletValue(w),
    background: tones[w.tone].bg,
    amountColor: tones[w.tone].amount,
    logo: (
      <span className={cn("flex items-center gap-1.5 text-[15px] font-semibold tracking-snug", tones[w.tone].dark ? "text-obsidian" : "text-paper")}>
        <PayzenMark theme={tones[w.tone].dark ? "light" : "dark"} className="size-4" />
        {w.name}
      </span>
    ),
  }));
  return (
    <Card className="flex flex-col p-5">
      <CardHeader title="Wallets" subtitle={`${wallets.length} ${wallets.length === 1 ? "wallet" : "wallets"} · tap the eye for Privacy Mode`} action={<Link href="/settings#wallets" className="text-[13px] font-medium text-ink-soft hover:text-ink">Manage</Link>} />
      <div className="mt-2 flex flex-1 items-center">
        {/* Visibility is Privacy Mode itself, so the whole app follows this toggle */}
        <WalletBalance accounts={accounts} visible={!privacy} onVisibleChange={(v) => setPrivacy(!v)} totalLabel="Across wallets" className="max-w-[340px]" />
      </div>
    </Card>
  );
}

/* ───────────── Quick send (EasyUI MoneyCard) ───────────── */

function QuickSend() {
  const contacts = useWallet((s) => s.contacts);
  const transactions = useWallet((s) => s.transactions);
  const wallets = useWallet((s) => s.wallets);
  const addTx = useWallet((s) => s.addTransaction);
  const updateTx = useWallet((s) => s.updateTransaction);
  const addRequest = useWallet((s) => s.addPaymentRequest);
  const pushNotification = useWallet((s) => s.pushNotification);
  const privacy = usePrefs((s) => s.privacyMode);
  const profileName = useProfile((s) => s.name);

  const main = wallets.find((w) => w.id === "w-main");
  const usdc = main?.holdings.find((h) => h.symbol === "USDC" && h.network === "base")?.amount ?? 0;

  const mcContacts: MoneyContact[] = contacts
    .filter((c) => c.network === "base" || c.favorite)
    .slice(0, 5)
    .map((c) => ({
      id: c.id,
      name: c.handle ? `@${c.handle}` : c.name,
      tint: c.tone,
      // Initials drawn with CSS, so they aren't the button's visible label (its name is "Send money to …").
      avatar: <span data-initials={c.initials} className="text-[0.5em] font-semibold text-obsidian before:content-[attr(data-initials)]" />,
    }));
  // Transaction times are relative to "now", so they're filled in after hydration
  // (server and first client render both get an empty list and always match).
  const hydrated = useHydrated();
  const mcTx: MoneyTx[] = (hydrated ? transactions : []).slice(0, 8).map((t) => ({
    id: t.id,
    title: txTitle(t),
    date: t.timestamp,
    amount: t.direction === "in" ? t.usdValue : t.direction === "out" ? -t.usdValue : 0,
  }));

  const onSend = async ({ contact, amount, note }: TransferRequest) => {
    const c = contacts.find((x) => x.id === contact.id);
    if (!c || !main) throw new Error("Contact not found");
    if (amount > usdc) throw new Error(`Not enough USDC on Base. Available: ${usdc.toFixed(2)}`);
    const [, standard] = await estimateFees("base");
    const tx = await submitTransfer({ walletId: main.id, network: "base", symbol: "USDC", amount, recipient: c.address, recipientLabel: c.handle ? `@${c.handle}` : c.name, fee: standard, note: note || undefined });
    addTx(tx);
    const result = await awaitConfirmation(tx);
    if (result.status === "failed") {
      updateTx(tx.id, { status: "failed" });
      throw new Error(result.reason);
    }
    updateTx(tx.id, { status: "confirmed" });
    useWallet.setState((s) => ({
      wallets: s.wallets.map((w) => (w.id === main.id ? { ...w, holdings: w.holdings.map((h) => (h.symbol === "USDC" && h.network === "base" ? { ...h, amount: h.amount - amount } : h)) } : w)),
    }));
    pushNotification({ title: `Sent ${amount} USDC`, body: `To ${c.handle ? `@${c.handle}` : c.name} on Base. Confirmed.`, kind: "transaction" });
  };

  const onRequest = async ({ contact, amount, note }: TransferRequest) => {
    await new Promise((r) => setTimeout(r, 500));
    addRequest({ id: newId("pr"), from: contact.name, amount, symbol: "USDC", note: note || "Payment request", status: "open", createdAt: new Date().toISOString(), direction: "outgoing" });
    toast.success("Request sent", `${amount} USDC from ${contact.name}`);
  };

  return (
    <div className="flex flex-col">
      <p className="mb-2 px-1 text-[13px] font-medium text-ink-muted">Quick send · USDC on Base (simulated)</p>
      <MoneyCard
        user={{ name: privacy ? "Main Wallet" : `${profileName} · Main`, avatar: <ProfileAvatar size={36} className="!size-full" /> }}
        balance={usdc}
        contacts={mcContacts}
        transactions={mcTx}
        onSend={onSend}
        onRequest={onRequest}
        currency="USD"
        paymentLink="pay.payzen.demo/aarav"
        className="max-w-none"
      />
    </div>
  );
}

/* ───────────── Allocation + holdings ───────────── */

function AllocationCard() {
  const { summary } = usePortfolio();
  const top = summary.allocation.slice(0, 6);
  return (
    <Card className="p-5">
      <CardHeader title="Asset allocation" subtitle="By current value" action={<Link href="/portfolio" className="text-[13px] font-medium text-ink-soft hover:text-ink">Details</Link>} />
      <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
        <div className="relative">
          <AllocationDonut data={top} size={164} />
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="text-[11px] text-ink-muted">Assets</p>
              <p className="text-[22px] font-medium tracking-heading">{summary.rows.length}</p>
            </div>
          </div>
        </div>
        <ul className="w-full flex-1 space-y-2">
          {top.length === 0 && <li className="text-center text-[13.5px] text-ink-muted sm:text-left">Nothing to allocate yet. Balances appear here once a wallet holds assets.</li>}
          {top.map((a, i) => (
            <li key={a.symbol} className="flex items-center gap-2.5 text-[13.5px]">
              <span className="size-2.5 rounded-full" style={{ background: ALLOCATION_SHADES[i] }} />
              <span className="font-medium text-ink">{a.symbol}</span>
              <span className="text-ink-muted">{a.name}</span>
              <span className="ml-auto tabular font-medium text-ink">{a.pct.toFixed(1)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

function HoldingsCard() {
  const { summary } = usePortfolio();
  return (
    <Card className="p-5">
      <CardHeader title="Holdings" action={<Link href="/portfolio" className="text-[13px] font-medium text-ink-soft hover:text-ink">View all</Link>} />
      {summary.rows.length === 0 && (
        <div className="py-6 text-center text-[13.5px] text-ink-muted">
          <p className="font-medium text-ink">No balances yet</p>
          <p className="mt-1">{BACKEND_ENABLED ? "Receive test tokens from a testnet faucet, then refresh balances." : "Receive funds to get started."}</p>
          <Button className="mt-3" size="sm" variant="secondary" href="/receive">
            Receive
          </Button>
        </div>
      )}
      <ul className="mt-3 divide-y divide-line">
        {summary.rows.slice(0, 5).map((r) => (
          <li key={r.symbol}>
            <Link href={`/portfolio/${r.symbol}`} className="flex items-center gap-3 py-3">
              <TokenBadge symbol={r.symbol} size={38} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-medium text-ink">{r.name}</span>
                <TokenAmount amount={r.amount} symbol={r.symbol} className="text-[12.5px] text-ink-muted" />
              </span>
              {!BACKEND_ENABLED && <Sparkline values={getAsset(r.symbol).spark} />}
              <span className="w-28 text-right">
                {r.priced ? (
                  <>
                    <Fiat usd={r.valueUsd} className="block text-[14px] font-medium text-ink" />
                    <ChangeText value={r.change24h} className="text-[12px]" />
                  </>
                ) : (
                  <span className="block text-[12px] text-ink-muted" title={r.valueReason ?? undefined}>
                    No market value
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ───────────── Activity, market, security, copilot ───────────── */

function ActivityCard() {
  const { transactions } = usePortfolio();
  const [open, setOpen] = useState<Transaction | null>(null);
  return (
    <Card className="h-full p-3 sm:p-4">
      <CardHeader className="px-2 pt-1" title="Recent activity" action={<Link href="/activity" className="text-[13px] font-medium text-ink-soft hover:text-ink">See all</Link>} />
      <div className="mt-2">
        {transactions.length === 0 && (
          <div className="px-2 py-10 text-center text-[13.5px] text-ink-muted">
            <p className="font-medium text-ink">No activity yet</p>
            <p className="mt-1">Sends, receives and swaps appear here once they happen.</p>
          </div>
        )}
        {transactions.slice(0, 6).map((t) => (
          <TxRow key={t.id} tx={t} onClick={() => setOpen(t)} />
        ))}
      </div>
      <TxDetailSheet tx={open} onClose={() => setOpen(null)} />
    </Card>
  );
}

/** Live market movers from the Markets catalogue (falls back to an honest error, never sample prices). */
function MarketCard() {
  const market = useMarkets();
  const fav = usePrefs((s) => s.favoriteCoins);
  const rows = joinRows(market.byId);
  const pick = (fav.length ? rows.filter((r) => fav.includes(r.coin.id)) : rows)
    .filter((r) => r.market && !r.coin.categories.includes("stablecoin"))
    .sort((a, b) => (b.market!.marketCap ?? 0) - (a.market!.marketCap ?? 0))
    .slice(0, 6);
  return (
    <Card className="p-5">
      <CardHeader
        title="Market overview"
        subtitle={market.data ? (fav.length ? "Your favourites · live" : "Largest assets · live") : "Live prices"}
        action={<Link href="/markets" className="text-[13px] font-medium text-ink-soft hover:text-ink">Markets</Link>}
      />
      {market.status === "error" && !market.data ? (
        <div className="mt-4 rounded-2xl bg-card p-4 text-[13px] text-ink-muted">
          Live prices are unavailable right now.{" "}
          <button type="button" onClick={market.refresh} className="font-medium text-ink underline-offset-4 hover:underline">
            Try again
          </button>
        </div>
      ) : !market.data ? (
        <ul className="mt-3 space-y-2" aria-hidden>
          {Array.from({ length: 5 }).map((_, i) => (
            <li key={i} className="pz-skeleton h-10 rounded-xl" />
          ))}
        </ul>
      ) : (
        <ul className="mt-3 space-y-1">
          {pick.map((r) => (
            <li key={r.coin.id}>
              <RippleLink href={`/markets/${r.coin.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-card">
                <MarketLogo src={r.market!.image} symbol={r.symbol} name={r.name} size={30} />
                <span className="w-16 truncate text-[14px] font-medium">{r.symbol}</span>
                <Sparkline values={r.market!.sparkline} width={70} />
                <span className="ml-auto text-right">
                  <span className="block tabular text-[13.5px] font-medium">{formatPrice(r.market!.price, market.currency)}</span>
                  <PriceChangeIndicator value={r.market!.change24h} className="text-[11.5px]" />
                </span>
              </RippleLink>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LiveSecurityCard() {
  const overview = useLive((s) => s.securityOverview);
  const items = overview?.checklist ?? [];
  const passed = items.filter((i) => i.ok).length;
  return (
    <Card tone="dark" className="pz-dots p-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[17px] font-medium tracking-snug">
          <ShieldCheck className="size-5 text-mint" /> Security checklist
        </h2>
        <Link href="/security" className="relative text-[13px] text-silver hover:text-paper">
          Open
        </Link>
      </div>
      <p className="relative mt-3 text-[15px] font-medium">{overview ? `${passed} of ${items.length} checks passed` : "Loading checks…"}</p>
      <p className="relative text-[12.5px] text-silver">Each check shows what it&apos;s based on. PAYZEN doesn&apos;t give a score.</p>
      <ul className="relative mt-4 space-y-1.5">
        {items
          .filter((i) => !i.ok)
          .slice(0, 3)
          .map((i) => (
            <li key={i.id}>
              <RippleLink href="/security" className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-[13px] hover:bg-white/10">
                <span>{i.detail}</span>
                <ArrowRight className="size-3.5 shrink-0 text-silver" />
              </RippleLink>
            </li>
          ))}
      </ul>
    </Card>
  );
}

function SecurityCard() {
  if (BACKEND_ENABLED) return <LiveSecurityCard />;
  return <DemoSecurityCard />;
}

function DemoSecurityCard() {
  const s = useWallet();
  const safeMode = usePrefs((p) => p.safeMode);
  const health = walletHealth({ wallets: s.wallets, approvals: s.approvals, alerts: s.alerts, devices: s.devices, apps: s.apps, safeMode });
  const todo = health.items.filter((i) => !i.done).slice(0, 3);
  return (
    <Card tone="dark" className="pz-dots p-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[17px] font-medium tracking-snug">
          <ShieldCheck className="size-5 text-mint" /> Security overview
        </h2>
        <Link href="/security" className="relative text-[13px] text-silver hover:text-paper">
          Open
        </Link>
      </div>
      <div className="relative mt-4 flex items-center gap-4">
        <div className="grid size-20 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#00C987 0 ${health.score}%, rgb(245 247 246 / 0.1) ${health.score}% 100%)` }}>
          <span className="grid size-16 place-items-center rounded-full bg-graphite text-[22px] font-medium tracking-heading">{health.score}</span>
        </div>
        <div>
          <p className="text-[15px] font-medium">{health.grade}</p>
          <p className="text-[12.5px] text-silver">Wallet Health score</p>
        </div>
      </div>
      <ul className="relative mt-4 space-y-1.5">
        {todo.map((t) => (
          <li key={t.id}>
            <RippleLink href={t.href} className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-[13px] hover:bg-white/10">
              <span>{t.label}</span>
              <ArrowRight className="size-3.5 text-silver" />
            </RippleLink>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function CopilotCard() {
  const prompts = ["Explain my last transaction", "Which approvals should I revoke?", "How much did I spend this month?"];
  return (
    <Card className="relative overflow-hidden p-5">
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(130deg,#e9fbf3,#f5f7f6_45%,#d6f7e9)] dark:bg-[linear-gradient(130deg,#0f2f25,#141a18_45%,#0f3a2b)]" />
      <div className="relative">
        <span className="grid size-10 place-items-center rounded-full bg-obsidian">
          <Sparkles className="size-[18px] text-mint" />
        </span>
        <h2 className="mt-3 text-[17px] font-medium tracking-snug">Transaction Copilot</h2>
        <p className="mt-1 text-[13px] text-ink-soft">Ask anything about your wallet, in plain language.</p>
        <div className="mt-4 flex flex-col gap-1.5">
          {prompts.map((p) => (
            <RippleLink key={p} href={`/copilot?q=${encodeURIComponent(p)}`} className="group flex items-center justify-between rounded-2xl bg-white/80 px-3.5 py-2.5 text-[13px] font-medium text-ink shadow-sm hover:bg-white dark:bg-white/[0.07] dark:shadow-none dark:ring-1 dark:ring-white/10 dark:hover:bg-white/[0.13]">
              {p}
              <ArrowRight className="size-3.5 text-ink-muted transition-transform group-hover:translate-x-0.5" />
            </RippleLink>
          ))}
        </div>
        {BACKEND_ENABLED && (
          <Link href="/assistant" className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft hover:text-ink">
            <Bot className="size-4" /> Ask PAYZEN AI about crypto and your account
            <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
    </Card>
  );
}

export function DashboardView() {
  const firstName = useProfile((s) => s.name).split(" ")[0];
  return (
    <div className="space-y-4">
      <Reveal distance={12}>
        <div className="flex flex-wrap items-end justify-between gap-2 pb-1">
          <div>
            <p className="text-[13px] text-ink-muted" suppressHydrationWarning>
              {greeting()}, {firstName}
            </p>
            <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Your financial world</h1>
          </div>
        </div>
      </Reveal>
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Reveal>
          <BalanceCard />
        </Reveal>
        <Reveal delay={0.06}>
          <WalletsCard />
        </Reveal>
      </div>
      <div className={`grid gap-4 lg:grid-cols-2 ${BACKEND_ENABLED ? "" : "xl:grid-cols-[1fr_1fr_380px]"}`}>
        <Reveal>
          <ActivityCard />
        </Reveal>
        <div className="space-y-4">
          <Reveal delay={0.04}>
            <AllocationCard />
          </Reveal>
          <Reveal delay={0.08}>
            <SecurityCard />
          </Reveal>
        </div>
        {!BACKEND_ENABLED && (
          <Reveal delay={0.08} className="lg:col-span-2 xl:col-span-1">
            <QuickSend />
          </Reveal>
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr_1fr]">
        <Reveal>
          <HoldingsCard />
        </Reveal>
        <Reveal delay={0.05}>
          <MarketCard />
        </Reveal>
        <Reveal delay={0.1}>
          <CopilotCard />
        </Reveal>
      </div>
    </div>
  );
}
