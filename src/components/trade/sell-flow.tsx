"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { CurrencyToggle, MarketError, MarketLogo } from "@/components/markets/market-ui";
import { AssetSelector, NetworkSelector, WithdrawalMethodSelector } from "./selectors";
import { OrderResult, Processing, SimulationBanner, StepHeader, SummaryRow, useCountdown } from "./trade-shared";
import { useMarkets } from "@/hooks/use-market";
import { getNetwork } from "@/lib/data/catalog";
import { getCoinBySymbol } from "@/lib/market/catalog";
import { joinRows } from "@/lib/market/derive";
import { formatCrypto, formatMoney, formatPrice } from "@/lib/market/format";
import { getOnRampProvider, type PurchaseOrder, type Quote } from "@/lib/payments";
import { useOrders } from "@/lib/store/orders";
import { useWallet } from "@/lib/store/wallet";
import { toast } from "@/lib/store/toast";
import type { NetworkId } from "@/lib/types";
import { cn } from "@/lib/utils";

type Step = "asset" | "amount" | "method" | "review" | "processing" | "result";

/**
 * Sell crypto: asset (from wallet balances) → amount (+ network) → withdrawal method → review → result.
 * A simulated sale never deducts the wallet balance.
 */
export function SellFlow({ initialAssetId, onDone }: { initialAssetId?: string; onDone?: () => void }) {
  const provider = getOnRampProvider();
  const simulated = provider.mode === "simulated";
  const market = useMarkets();
  const currency = market.currency;
  const wallets = useWallet((s) => s.wallets);
  const addOrder = useOrders((s) => s.add);

  /** Balances per catalogue asset and network, across all wallets. */
  const held = useMemo(() => {
    const m = new Map<string, Map<NetworkId, number>>();
    for (const w of wallets)
      for (const h of w.holdings) {
        const coin = getCoinBySymbol(h.symbol);
        if (!coin || h.amount <= 0) continue;
        const per = m.get(coin.id) ?? new Map<NetworkId, number>();
        per.set(h.network, (per.get(h.network) ?? 0) + h.amount);
        m.set(coin.id, per);
      }
    return m;
  }, [wallets]);

  const rows = useMemo(() => joinRows(market.byId).filter((r) => held.has(r.coin.id)), [market.byId, held]);
  const preset = initialAssetId && held.has(initialAssetId) ? initialAssetId : null;
  const [assetId, setAssetId] = useState<string | null>(preset);
  const [step, setStep] = useState<Step>(preset ? "amount" : "asset");
  const [network, setNetwork] = useState<NetworkId | null>(preset ? ([...held.get(preset)!.keys()][0] ?? null) : null);
  const [amountStr, setAmountStr] = useState("");
  const [methodId, setMethodId] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  const [simulateDecline, setSimulateDecline] = useState(false);
  const secondsLeft = useCountdown(step === "review" ? (quote?.expiresAt ?? null) : null);

  const row = rows.find((r) => r.coin.id === assetId) ?? null;
  const price = row?.market?.price ?? null;
  const balances = assetId ? held.get(assetId) : undefined;
  const available = network && balances ? (balances.get(network) ?? 0) : 0;
  const amount = Number(amountStr) || 0;
  const fiatEstimate = price ? amount * price : 0;
  /** Max = the whole balance, or the order limit if that is lower (rounded down, never up). */
  const maxSellable = price ? Math.min(available, Math.floor((provider.limits("sell", currency).max / price) * 1e8) / 1e8) : available;
  const limits = provider.limits("sell", currency);
  const methods = provider.withdrawalMethods(currency);
  const method = methods.find((m) => m.id === methodId) ?? null;
  const amountError = !amountStr
    ? null
    : amount > available
      ? `You have ${formatCrypto(available, row?.symbol)} on ${network ? getNetwork(network).name : "this network"}`
      : price && fiatEstimate < limits.min
        ? `Minimum sale is ${formatMoney(limits.min, currency, 0)}`
        : price && fiatEstimate > limits.max
          ? `Maximum per order is ${formatMoney(limits.max, currency, 0)}`
          : null;

  const reset = () => {
    setStep(assetId ? "amount" : "asset");
    setAmountStr("");
    setQuote(null);
    setOrder(null);
    setSimulateDecline(false);
  };

  const makeQuote = () => {
    if (!row || !price || !methodId || !network) return;
    setQuote(provider.quote({ side: "sell", assetId: row.coin.id, symbol: row.symbol, network, currency, marketPrice: price, amount, methodId }));
    setStep("review");
  };

  const confirm = async () => {
    if (!quote) return;
    setStep("processing");
    const o = await provider.submit(quote, { simulateDecline });
    addOrder(o);
    setOrder(o);
    setStep("result");
    if (o.status === "failed") toast.danger("Order failed", o.failureReason);
    else toast.info("Simulated sale recorded", "Your balance is unchanged. It's listed under Activity → Sells.");
  };

  // On small screens a step change can leave the new step scrolled off the top; bring it back into view.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [step]);

  if (market.status === "error" && !market.data) return <MarketError message={market.error} onRetry={market.refresh} />;

  return (
    <div ref={root} className="scroll-mt-24 space-y-4">
      {step !== "result" && step !== "processing" && simulated && <SimulationBanner />}

      {step === "asset" && (
        <div>
          <StepHeader step={1} total={4} title="Choose what to sell" />
          {held.size === 0 ? (
            <EmptyState title="Nothing to sell yet" body="Assets you hold in your PAYZEN wallets appear here." />
          ) : market.status !== "ready" && !market.data ? (
            <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : (
            <AssetSelector
              rows={rows}
              currency={currency}
              value={assetId ?? undefined}
              extra={(r) => {
                const total = [...(held.get(r.coin.id)?.values() ?? [])].reduce((a, b) => a + b, 0);
                return <span className="text-[12px] text-ink-muted">Balance {formatCrypto(total, r.symbol)} · demo wallet</span>;
              }}
              onSelect={(id) => {
                setAssetId(id);
                setNetwork([...(held.get(id)?.keys() ?? [])][0] ?? null);
                setAmountStr("");
                setStep("amount");
              }}
            />
          )}
        </div>
      )}

      {step === "amount" && row && network && balances && (
        <div>
          <StepHeader step={2} total={4} title={`How much ${row.symbol}?`} onBack={() => setStep("asset")} />
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5">
              <MarketLogo src={row.market?.image} symbol={row.symbol} name={row.name} size={32} />
              <span>
                <span className="block text-[14px] font-medium text-ink">{row.name}</span>
                <span className="text-[12.5px] text-ink-muted">{formatPrice(price, currency)} per {row.symbol}</span>
              </span>
            </span>
            <CurrencyToggle />
          </div>

          {balances.size > 1 && (
            <div className="mt-4">
              <NetworkSelector networks={[...balances.keys()]} value={network} onChange={(n) => { setNetwork(n); setAmountStr(""); }} label="Sell from network" hint="You hold this asset on more than one network. Each balance is sold separately." />
            </div>
          )}

          <div className="mt-5 flex items-end justify-between">
            <label htmlFor="sell-amount" className="text-[13px] font-medium text-ink">You sell</label>
            <span className="text-[12.5px] text-ink-muted">Available {formatCrypto(available, row.symbol)} on {getNetwork(network).name}</span>
          </div>
          <div className={cn("mt-1.5 flex items-center rounded-2xl bg-card px-4 ring-1 transition-shadow focus-within:ring-2", amountError ? "ring-danger/60" : "ring-ink/10 focus-within:ring-emerald/55")}>
            <input
              id="sell-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amountStr}
              onChange={(e) => {
                const v = e.target.value.replace(/,/g, "");
                if (/^\d{0,12}(\.\d{0,8})?$/.test(v)) setAmountStr(v);
              }}
              placeholder="0"
              aria-invalid={!!amountError}
              aria-describedby="sell-amount-help"
              className="tabular h-16 w-full bg-transparent text-[30px] font-medium tracking-snug text-ink outline-none placeholder:text-ink-muted/50"
            />
            <button type="button" onClick={() => setAmountStr(String(maxSellable))} title={maxSellable < available ? "Limited by the maximum order size" : undefined} className="mr-2 h-8 rounded-full bg-mist px-3 text-[12.5px] font-medium text-ink-soft hover:text-ink">
              Max
            </button>
            <span className="font-mono text-[13px] font-medium text-ink-muted">{row.symbol}</span>
          </div>
          <p id="sell-amount-help" className={cn("mt-1.5 text-[12.5px]", amountError ? "text-danger" : "text-ink-muted")}>
            {amountError ?? "Simulated sales never change your balance."}
          </p>

          <Card className="mt-4 p-4">
            <p className="text-[12.5px] text-ink-muted">Estimated value before fees</p>
            <p className="tabular mt-0.5 text-[20px] font-medium tracking-snug text-ink">{formatMoney(fiatEstimate, currency)}</p>
            <p className="mt-1 text-[12px] text-ink-muted">At the live price of {formatPrice(price, currency)}.</p>
          </Card>

          <Button className="mt-6" block disabled={!amount || !!amountError || !price} onClick={() => setStep("method")}>
            Continue
          </Button>
        </div>
      )}

      {step === "method" && row && (
        <div>
          <StepHeader step={3} total={4} title="Where should the money go?" onBack={() => setStep("amount")} />
          <WithdrawalMethodSelector methods={methods} value={methodId} onChange={setMethodId} />
          <p className="mt-3 text-[12px] text-ink-muted">Payouts go only to accounts verified in your name by the provider.</p>
          <Button className="mt-6" block disabled={!methodId} onClick={makeQuote}>
            Review sale
          </Button>
        </div>
      )}

      {step === "review" && row && quote && (
        <div>
          <StepHeader step={4} total={4} title="Review and confirm" onBack={() => setStep("method")} />
          <div className="flex items-center justify-between rounded-2xl bg-mist px-4 py-3">
            <span>
              <span className="block text-[13px] text-ink-muted">You receive about</span>
              <span className="tabular block text-[19px] font-medium tracking-snug text-ink">{formatMoney(quote.total, currency)}</span>
            </span>
            <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium", secondsLeft > 10 ? "bg-card text-ink-soft" : "bg-warning/12 text-warning")} aria-live="polite">
              <Clock className="size-3.5" aria-hidden /> {secondsLeft > 0 ? `Quote ${secondsLeft}s` : "Quote expired"}
            </span>
          </div>
          <dl className="mt-3 divide-y divide-line">
            <SummaryRow label="You sell" value={formatCrypto(quote.cryptoAmount, row.symbol)} />
            <SummaryRow label="From" value={`Your PAYZEN wallet · ${getNetwork(quote.network).name}`} />
            <SummaryRow label="Exchange rate" hint={`Live price − ${quote.spreadPct}% provider spread`} value={`1 ${row.symbol} = ${formatPrice(quote.rate, currency)}`} />
            <SummaryRow label="Gross value" value={formatMoney(quote.fiatAmount, currency)} />
            <SummaryRow label={`Provider fee (${method?.feePct ?? 0}%)`} value={`− ${formatMoney(quote.providerFee, currency)}`} />
            <SummaryRow label="Network fee" hint="Estimate to move the crypto to the provider" value={`− ${formatMoney(quote.networkFee, currency)}`} />
            <SummaryRow label="Paid to" value={method?.label ?? "—"} />
            <SummaryRow label="You receive" strong value={formatMoney(quote.total, currency)} />
          </dl>
          {simulated && (
            <label className="mt-3 flex items-center gap-2 text-[12.5px] text-ink-muted">
              <input type="checkbox" checked={simulateDecline} onChange={(e) => setSimulateDecline(e.target.checked)} className="size-4 accent-[var(--color-emerald)]" />
              Simulate a failed payout (to preview the failure screen)
            </label>
          )}
          <div className="mt-5">
            {secondsLeft === 0 ? (
              <Button block variant="secondary" onClick={makeQuote}>
                Get a new quote
              </Button>
            ) : (
              <Button block onClick={confirm}>
                {simulated ? "Confirm sale (simulated)" : "Confirm sale"}
              </Button>
            )}
          </div>
        </div>
      )}

      {step === "processing" && <Processing label={simulated ? "Processing your simulated sale…" : "Waiting for the provider…"} />}

      {step === "result" && order && <OrderResult order={order} onAgain={reset} onDone={onDone} />}
    </div>
  );
}
