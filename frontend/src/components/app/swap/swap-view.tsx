"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { SelectMenu } from "@/components/ui/select-menu";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowDownUp, Check, Clock, Loader2, RefreshCw, Settings2, Sparkles, XCircle, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Input, Pill, RiskBadge, Skeleton, Switch } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { TokenBadge } from "@/components/ui/token-badge";
import { TokenAmount } from "@/components/ui/amount";
import { TransactionReceipt } from "@/components/app/receipt";
import { useWallet } from "@/lib/store/wallet";
import { ASSET_LIST, getAsset, getNetwork, NETWORK_LIST } from "@/lib/data/catalog";
import { getQuote, minimumReceived, type Quote } from "@/lib/services/swap";
import { analyzeSwap } from "@/lib/services/copilot";
import { awaitConfirmation, submitTransfer } from "@/lib/services/transactions";
import { formatAmount, formatDuration, formatFiat } from "@/lib/format";
import type { NetworkId, SwapRoute, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

const SLIPPAGES = [0.1, 0.5, 1];

type Phase = "idle" | "review" | "approving" | "swapping" | "bridging" | "success" | "failed";

function TokenSide({
  label,
  symbol,
  network,
  onSymbol,
  onNetwork,
  amount,
  onAmount,
  readOnly,
  balance,
  loading,
  networks,
  symbols,
}: {
  label: string;
  symbol: string;
  network: NetworkId;
  onSymbol: (s: string) => void;
  onNetwork: (n: NetworkId) => void;
  amount: string;
  onAmount?: (v: string) => void;
  readOnly?: boolean;
  balance?: number;
  loading?: boolean;
  networks: NetworkId[];
  symbols: string[];
}) {
  const id = `swap-${label.toLowerCase().replace(/\s/g, "-")}`;
  const usd = Number(amount || 0) * getAsset(symbol).priceUsd;
  return (
    <div className="rounded-[1.5rem] bg-mist p-4">
      <div className="flex items-center justify-between text-[13px]">
        <label htmlFor={id} className="font-medium text-ink-soft">
          {label}
        </label>
        <SelectMenu size="mini" label={`${label} network`} value={network} onChange={onNetwork} options={networks.map((n) => ({ value: n, label: getNetwork(n).name }))} />
      </div>
      <div className="mt-3 flex items-center gap-3">
        {loading ? (
          <Skeleton className="h-10 flex-1" />
        ) : (
          <input
            id={id}
            inputMode="decimal"
            value={amount}
            readOnly={readOnly}
            onChange={(e) => onAmount?.(e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1"))}
            placeholder="0"
            className="min-w-0 flex-1 bg-transparent text-[32px] font-medium tracking-display text-ink outline-none placeholder:text-ink/20"
          />
        )}
        <SelectMenu size="token" label={`${label} token`} value={symbol} onChange={onSymbol} leading={<TokenBadge symbol={symbol} size={28} />} options={symbols.map((s) => ({ value: s, label: s }))} />
      </div>
      <div className="mt-2 flex items-center justify-between text-[12.5px] text-ink-muted">
        <span>{formatFiat(usd)}</span>
        {balance !== undefined && (
          <span className="flex items-center gap-2">
            Balance <TokenAmount amount={balance} symbol={symbol} />
            {onAmount && balance > 0 && (
              <RippleButton type="button" onClick={() => onAmount(String(+balance.toFixed(6)))} className="rounded-full bg-ink/[0.07] px-2 py-0.5 font-medium text-ink hover:bg-ink/10">
                Max
              </RippleButton>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

export function SwapView() {
  const wallets = useWallet((s) => s.wallets);
  const addTx = useWallet((s) => s.addTransaction);
  const updateTx = useWallet((s) => s.updateTransaction);
  const main = wallets[0];

  const [from, setFrom] = useState("USDC");
  const [fromNet, setFromNet] = useState<NetworkId>("base");
  const [to, setTo] = useState("ETH");
  const [toNet, setToNet] = useState<NetworkId>("base");
  const [amountRaw, setAmountRaw] = useState("1500");
  const [slippage, setSlippage] = useState(0.5);
  const [customSlip, setCustomSlip] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(false);
  const [routeId, setRouteId] = useState<string>("r1");
  const [now, setNow] = useState(() => Date.now());
  const [phase, setPhase] = useState<Phase>("idle");
  const [forceFailure, setForceFailure] = useState(false);
  const [tx, setTx] = useState<Transaction | null>(null);

  const amount = Number(amountRaw) || 0;
  const balance = main.holdings.find((h) => h.symbol === from && h.network === fromNet)?.amount ?? 0;
  const fromSymbols = useMemo(() => [...new Set(main.holdings.filter((h) => h.network === fromNet).map((h) => h.symbol))], [main.holdings, fromNet]);
  const toSymbols = useMemo(() => ASSET_LIST.filter((a) => a.networks.includes(toNet) && a.symbol !== from).map((a) => a.symbol), [toNet, from]);
  const fromNetworks = [...new Set(main.holdings.map((h) => h.network))].filter((n) => getNetwork(n).kind === "evm");
  const toNetworks = NETWORK_LIST.filter((n) => n.kind === "evm").map((n) => n.id);
  const crossChain = fromNet !== toNet;

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!fromSymbols.includes(from) && fromSymbols[0]) setFrom(fromSymbols[0]);
      if (!toSymbols.includes(to) && toSymbols[0]) setTo(toSymbols[0]);
    });
    return () => cancelAnimationFrame(id);
  }, [fromSymbols, toSymbols, from, to]);

  // Debounced quote
  useEffect(() => {
    if (!amount) {
      const id = requestAnimationFrame(() => setQuote(null));
      return () => cancelAnimationFrame(id);
    }
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      const q = await getQuote({ from, to, amount, fromNetwork: fromNet, toNetwork: toNet, slippage });
      if (!alive) return;
      setQuote(q);
      setRouteId((prev) => (q.routes.some((r) => r.id === prev) ? prev : q.routes[0].id));
      setLoading(false);
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [from, to, amount, fromNet, toNet, slippage]);

  // Quote expiry ticker
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const route: SwapRoute | undefined = quote?.routes.find((r) => r.id === routeId);
  const secondsLeft = quote ? Math.max(0, Math.round((quote.expiresAt - now) / 1000)) : 0;
  const expired = !!quote && secondsLeft === 0;
  const minOut = route ? minimumReceived(route, slippage) : 0;
  const amountError = amount > balance ? `Insufficient ${from}. Available: ${formatAmount(balance, from)}` : null;
  const highImpact = (route?.priceImpact ?? 0) > 2;

  const analysis = useMemo(
    () =>
      route
        ? analyzeSwap({ from, to, amount, out: route.outputAmount, minOut, priceImpact: route.priceImpact, feeUsd: route.feeUsd, slippage, crossChain, fromNetwork: fromNet, toNetwork: toNet, provider: route.provider, bridge: route.bridge })
        : null,
    [route, from, to, amount, minOut, slippage, crossChain, fromNet, toNet],
  );

  const refresh = async () => {
    setLoading(true);
    const q = await getQuote({ from, to, amount, fromNetwork: fromNet, toNetwork: toNet, slippage });
    setQuote(q);
    setLoading(false);
  };

  const flip = () => {
    setFrom(to);
    setTo(from);
    setFromNet(toNet);
    setToNet(fromNet);
    setAmountRaw(route ? String(+route.outputAmount.toFixed(6)) : "");
  };

  const execute = async () => {
    if (!route) return;
    setPhase("approving");
    await new Promise((r) => setTimeout(r, 1100));
    setPhase("swapping");
    const created = await submitTransfer({
      walletId: main.id,
      network: fromNet,
      symbol: from,
      amount,
      recipient: route.provider,
      recipientLabel: route.provider,
      fee: { speed: "standard", feeUsd: route.feeUsd, feeNative: 0, etaSeconds: route.etaSeconds },
      direction: "swap",
      toSymbol: to,
      toAmount: route.outputAmount,
    });
    addTx(created);
    if (crossChain) setPhase("bridging");
    const result = await awaitConfirmation(created, { forceFailure });
    if (result.status === "confirmed") {
      updateTx(created.id, { status: "confirmed" });
      useWallet.setState((s) => ({
        wallets: s.wallets.map((w) => {
          if (w.id !== main.id) return w;
          let holdings = w.holdings.map((h) => (h.symbol === from && h.network === fromNet ? { ...h, amount: Math.max(0, h.amount - amount) } : h));
          const existing = holdings.find((h) => h.symbol === to && h.network === toNet);
          holdings = existing
            ? holdings.map((h) => (h === existing ? { ...h, amount: h.amount + route.outputAmount } : h))
            : [...holdings, { symbol: to, network: toNet, amount: route.outputAmount, costBasisUsd: getAsset(to).priceUsd }];
          return { ...w, holdings };
        }),
      }));
      setTx({ ...created, status: "confirmed" });
      setPhase("success");
    } else {
      updateTx(created.id, { status: "failed" });
      setTx({ ...created, status: "failed" });
      setPhase("failed");
    }
  };

  const steps: { key: Phase; label: string; detail: string }[] = [
    { key: "approving", label: `Approve exactly ${formatAmount(amount, from)}`, detail: "One-time allowance, not unlimited" },
    { key: "swapping", label: `Swap via ${route?.provider ?? "route"}`, detail: getNetwork(fromNet).name },
    ...(crossChain ? [{ key: "bridging" as Phase, label: `Bridge to ${getNetwork(toNet).name}`, detail: route?.bridge ?? "Bridge" }] : []),
  ];
  const stepIndex = steps.findIndex((s) => s.key === phase);

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Swap</h1>
          <p className="text-[14px] text-ink-muted">Swap on one network or move across chains, with every route compared.</p>
        </div>
        {crossChain && (
          <Pill tone="dark" className="h-7 px-3">
            <Zap className="size-3.5 text-mint" /> Cross-chain
          </Pill>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card tone="white" className="p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[14px] font-medium text-ink">Trade</p>
            <RippleButton type="button" onClick={() => setSettingsOpen(true)} className="flex items-center gap-1.5 rounded-full bg-mist px-3 py-1.5 text-[12.5px] font-medium text-ink hover:bg-mist-strong">
              <Settings2 className="size-3.5" /> Slippage {slippage}%
            </RippleButton>
          </div>
          <TokenSide label="You pay" symbol={from} network={fromNet} onSymbol={setFrom} onNetwork={setFromNet} amount={amountRaw} onAmount={setAmountRaw} balance={balance} networks={fromNetworks} symbols={fromSymbols} />
          <div className="relative z-10 -my-3 flex justify-center">
            <RippleButton type="button" onClick={flip} aria-label="Switch tokens" className="grid size-10 place-items-center rounded-full bg-obsidian text-paper ring-4 ring-card transition-transform hover:rotate-180 duration-300">
              <ArrowDownUp className="size-4" />
            </RippleButton>
          </div>
          <TokenSide
            label="You receive"
            symbol={to}
            network={toNet}
            onSymbol={setTo}
            onNetwork={setToNet}
            amount={route ? String(+route.outputAmount.toFixed(6)) : ""}
            readOnly
            loading={loading && !quote}
            networks={toNetworks}
            symbols={toSymbols}
          />
          {amountError && (
            <p role="alert" className="mt-3 text-[13px] text-danger">
              {amountError}
            </p>
          )}

          {quote && route && (
            <dl className="mt-4 space-y-2 rounded-[1.25rem] bg-mist p-4 text-[13px] [&_dd]:font-mono [&_dd]:text-[12.5px] [&_dd]:tabular-nums">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Rate</dt>
                <dd className="font-medium">
                  1 {from} = {formatAmount(quote.rate, to, 6)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Price impact</dt>
                <dd className={cn("font-medium", highImpact ? "text-danger" : route.priceImpact > 1 ? "text-warning" : "text-emerald-deep")}>{route.priceImpact.toFixed(2)}%</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Network & route fees</dt>
                <dd className="font-medium">{formatFiat(route.feeUsd)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Minimum received</dt>
                <dd className="font-medium">{formatAmount(minOut, to)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Estimated time</dt>
                <dd className="font-medium">{formatDuration(route.etaSeconds)}</dd>
              </div>
            </dl>
          )}
          {highImpact && (
            <p className="mt-3 flex gap-2 rounded-2xl bg-danger/10 p-3 text-[13px] text-danger">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> High price impact. Consider a smaller amount or splitting the trade.
            </p>
          )}

          <div className="mt-4 flex items-center gap-2">
            <Button block disabled={!route || !!amountError || loading || expired} onClick={() => setPhase("review")}>
              {!amount ? "Enter an amount" : loading ? "Finding the best route…" : expired ? "Quote expired" : "Review swap"}
            </Button>
            {quote && (
              <Button variant="soft" size="icon" aria-label={`Refresh quote (${secondsLeft}s left)`} onClick={refresh}>
                <RefreshCw className={cn(loading && "animate-spin")} />
              </Button>
            )}
          </div>
          {quote && !expired && <p className="mt-2 text-center text-[12px] text-ink-muted">Quote refreshes in {secondsLeft}s</p>}
          {expired && <p className="mt-2 text-center text-[12px] text-warning">Prices may have moved. Refresh to get a new quote.</p>}
        </Card>

        <Card className="p-4 sm:p-5">
          <p className="text-[14px] font-medium text-ink">{crossChain ? "Cross-chain routes" : "Routes"}</p>
          <p className="text-[12.5px] text-ink-muted">Compared by what you receive after fees, time and risk.</p>
          <div className="mt-3 space-y-2" role="radiogroup" aria-label="Route">
            {loading && !quote && [0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-[1.25rem]" />)}
            {!quote && !loading && <p className="py-10 text-center text-[13px] text-ink-muted">Enter an amount to compare routes.</p>}
            {quote?.routes.map((r) => {
              const active = r.id === routeId;
              return (
                <RippleButton
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setRouteId(r.id)}
                  className={cn("w-full rounded-[1.25rem] p-4 text-left ring-1 transition-all", active ? "bg-card shadow-[var(--shadow-card)] ring-emerald/40" : "bg-card/50 ring-transparent hover:bg-card/80")}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[14px] font-medium text-ink">{r.provider}</p>
                      <p className="mt-0.5 text-[12px] text-ink-muted">{r.hops.join(" → ")}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[15px] font-medium tabular text-ink">{formatAmount(r.outputAmount, to)}</p>
                      <p className="text-[12px] text-ink-muted">{formatFiat(r.outputAmount * getAsset(to).priceUsd)}</p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {r.tags.includes("best-return") && <Pill tone="emerald">Best return</Pill>}
                    {r.tags.includes("fastest") && <Pill tone="info">Fastest</Pill>}
                    {r.tags.includes("cheapest") && <Pill tone="neutral">Lowest fee</Pill>}
                    <Pill tone="neutral">
                      <Clock className="size-3" /> {formatDuration(r.etaSeconds)}
                    </Pill>
                    <Pill tone="neutral">{formatFiat(r.feeUsd)} fees</Pill>
                    <RiskBadge risk={r.risk} />
                  </div>
                  {r.bridge && <p className="mt-2 text-[12px] text-ink-muted">Bridge: {r.bridge}</p>}
                </RippleButton>
              );
            })}
          </div>
          {quote && (
            <p className="mt-3 text-[11.5px] text-ink-muted">Simulated quotes from sample prices. Real routes come from aggregators and bridges.</p>
          )}
        </Card>
      </div>

      {/* Slippage settings */}
      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Slippage tolerance" description="The most the price can move against you before the swap cancels." size="sm">
        <div className="grid grid-cols-4 gap-2">
          {SLIPPAGES.map((s) => (
            <RippleButton
              key={s}
              type="button"
              aria-pressed={slippage === s && !customSlip}
              onClick={() => {
                setSlippage(s);
                setCustomSlip("");
              }}
              className={cn("h-11 rounded-2xl text-[14px] font-medium ring-1", slippage === s && !customSlip ? "bg-obsidian text-paper ring-obsidian" : "bg-card ring-ink/10")}
            >
              {s}%
            </RippleButton>
          ))}
          <Input
            aria-label="Custom slippage percent"
            inputMode="decimal"
            placeholder="Custom"
            value={customSlip}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9.]/g, "");
              setCustomSlip(v);
              const n = Number(v);
              if (n > 0 && n <= 50) setSlippage(n);
            }}
            className="h-11 text-center"
          />
        </div>
        {slippage > 1 && (
          <p className="mt-3 flex gap-2 rounded-2xl bg-warning/10 p-3 text-[13px] text-ink-soft">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" /> High slippage can lead to a worse price and makes your trade a target for front-running.
          </p>
        )}
        <Button block className="mt-4" onClick={() => setSettingsOpen(false)}>
          Save
        </Button>
      </Sheet>

      {/* Review + progress + result */}
      <Sheet
        open={phase !== "idle"}
        onClose={() => (phase === "review" || phase === "success" || phase === "failed" ? setPhase("idle") : undefined)}
        dismissible={phase === "review" || phase === "success" || phase === "failed"}
        title={phase === "review" ? "Review swap" : phase === "success" ? "Swap complete" : phase === "failed" ? "Swap failed" : "Swapping"}
      >
        <AnimatePresence mode="wait" initial={false}>
          {phase === "review" && route && analysis && (
            <motion.div key="review" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-4">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[1.5rem] bg-mist p-4 text-center">
                <div>
                  <TokenBadge symbol={from} size={40} network={fromNet} className="mx-auto" />
                  <p className="mt-2 text-[17px] font-medium">{formatAmount(amount, from)}</p>
                  <p className="text-[12px] text-ink-muted">{getNetwork(fromNet).name}</p>
                </div>
                <ArrowDownUp className="size-4 -rotate-90 text-ink-muted" />
                <div>
                  <TokenBadge symbol={to} size={40} network={toNet} className="mx-auto" />
                  <p className="mt-2 text-[17px] font-medium">{formatAmount(route.outputAmount, to)}</p>
                  <p className="text-[12px] text-ink-muted">{getNetwork(toNet).name}</p>
                </div>
              </div>
              <section className="rounded-[1.5rem] bg-obsidian p-4 text-paper" aria-label="Copilot">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium">
                    <Sparkles className="size-4 text-mint" /> Copilot
                  </span>
                  <RiskBadge risk={analysis.risk} />
                </div>
                <p className="mt-2 text-[14px] leading-relaxed">{analysis.summary}</p>
                <ul className="mt-2 space-y-1 text-[12.5px] text-paper/80">
                  {analysis.riskReasons.map((r) => (
                    <li key={r}>• {r}</li>
                  ))}
                </ul>
                <p className="mt-2 text-[12.5px] text-mint">{analysis.recommendation}</p>
              </section>
              <div className="rounded-2xl bg-mist px-4 py-3">
                <Switch checked={forceFailure} onChange={setForceFailure} label="Simulate a failed swap (demo)" description="Preview the failure state. Nothing is signed." />
              </div>
              <Button block onClick={execute}>
                Confirm swap
              </Button>
            </motion.div>
          )}
          {(phase === "approving" || phase === "swapping" || phase === "bridging") && (
            <motion.ol key="progress" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-3 py-2" aria-live="polite">
              {steps.map((s, i) => {
                const done = i < stepIndex;
                const current = i === stepIndex;
                return (
                  <li key={s.key} className={cn("flex items-center gap-3 rounded-2xl p-3.5", current ? "bg-card shadow-[var(--shadow-card)]" : "bg-mist")}>
                    <span className={cn("grid size-9 place-items-center rounded-full", done ? "bg-emerald text-obsidian" : current ? "pz-tile text-mint" : "bg-mist-strong text-ink-muted")}>
                      {done ? <Check className="size-4" /> : current ? <Loader2 className="size-4 animate-spin" /> : <span className="font-mono text-[12px]">{i + 1}</span>}
                    </span>
                    <span>
                      <span className="block text-[14px] font-medium text-ink">{s.label}</span>
                      <span className="block text-[12px] text-ink-muted">{s.detail}</span>
                    </span>
                  </li>
                );
              })}
              <p className="pt-1 text-center text-[12.5px] text-ink-muted">Keep this open, or close it. We&apos;ll notify you when it&apos;s done.</p>
            </motion.ol>
          )}
          {phase === "success" && tx && (
            <motion.div key="ok" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <p className="mb-4 text-center text-[14px] text-ink-soft" role="status">
                You received <span className="font-medium text-ink">{formatAmount(tx.toAmount ?? 0, tx.toSymbol)}</span>
                {crossChain ? ` on ${getNetwork(toNet).name}` : ""}.
              </p>
              <TransactionReceipt tx={tx} />
            </motion.div>
          )}
          {phase === "failed" && (
            <motion.div key="fail" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-4 text-center">
              <XCircle className="mx-auto size-10 text-danger" />
              <p className="mt-3 text-[15px] font-medium text-ink" role="alert">
                The swap didn&apos;t complete
              </p>
              <p className="mx-auto mt-1 max-w-sm text-[13.5px] text-ink-soft">The price moved beyond your {slippage}% slippage before the trade settled. Your {from} is still in your wallet; only the network fee was used.</p>
              <div className="mt-5 flex gap-2">
                <Button
                  className="flex-1"
                  onClick={() => {
                    setForceFailure(false);
                    void refresh();
                    setPhase("review");
                  }}
                >
                  Get a new quote
                </Button>
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => {
                    setPhase("idle");
                    setSettingsOpen(true);
                  }}
                >
                  Adjust slippage
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Sheet>
    </div>
  );
}
