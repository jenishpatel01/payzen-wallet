"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/primitives";
import { CurrencyToggle, MarketError, MarketLogo, PriceChangeIndicator } from "@/components/markets/market-ui";
import { ApplePayButton } from "./apple-pay-button";
import { AssetSelector, NetworkSelector, PaymentMethodSelector } from "./selectors";
import { OrderResult, Processing, SimulationBanner, StepHeader, SummaryRow, useCountdown } from "./trade-shared";
import { useMarkets } from "@/hooks/use-market";
import { getNetwork } from "@/lib/data/catalog";
import { SUPPORTED_NETWORKS, getCoin } from "@/lib/market/catalog";
import { joinRows } from "@/lib/market/derive";
import { currencySymbol, formatCrypto, formatMoney, formatPrice } from "@/lib/market/format";
import { getOnRampProvider, type PurchaseOrder, type Quote } from "@/lib/payments";
import { useOrders } from "@/lib/store/orders";
import { toast } from "@/lib/store/toast";
import type { NetworkId } from "@/lib/types";
import { cn } from "@/lib/utils";

type Step = "asset" | "amount" | "method" | "review" | "processing" | "result";

const QUICK: Record<"INR" | "USD", number[]> = { INR: [1000, 5000, 10000, 25000], USD: [25, 100, 250, 500] };

/**
 * Buy crypto: asset → amount (+ network) → payment method → review → processing → result.
 * Prices are live; the order goes to the configured on-ramp provider (the simulator today).
 */
export function BuyFlow({ initialAssetId, onDone }: { initialAssetId?: string; onDone?: () => void }) {
  const provider = getOnRampProvider();
  const simulated = provider.mode === "simulated";
  const market = useMarkets();
  const currency = market.currency;
  const addOrder = useOrders((s) => s.add);

  const startCoin = initialAssetId ? getCoin(initialAssetId) : null;
  const [assetId, setAssetId] = useState<string | null>(startCoin && startCoin.networks.length ? startCoin.id : null);
  const [step, setStep] = useState<Step>(assetId ? "amount" : "asset");
  const [network, setNetwork] = useState<NetworkId | null>(startCoin?.networks[0] ?? null);
  const [amountStr, setAmountStr] = useState("");
  const [methodId, setMethodId] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  const [simulateDecline, setSimulateDecline] = useState(false);
  const secondsLeft = useCountdown(step === "review" ? (quote?.expiresAt ?? null) : null);

  const rows = useMemo(() => joinRows(market.byId).filter((r) => r.buyable), [market.byId]);
  const row = rows.find((r) => r.coin.id === assetId) ?? null;
  const price = row?.market?.price ?? null;
  const amount = Number(amountStr) || 0;
  const limits = provider.limits("buy", currency);
  const methods = provider.paymentMethods(currency);
  const method = methods.find((m) => m.id === methodId) ?? null;
  const amountError = !amountStr ? null : amount < limits.min ? `Minimum is ${formatMoney(limits.min, currency, 0)}` : amount > limits.max ? `Maximum per order is ${formatMoney(limits.max, currency, 0)}` : null;
  const estimate = price && amount > 0 ? amount / price : 0;
  const networks = (row?.coin.networks ?? []).filter((n) => SUPPORTED_NETWORKS.includes(n));

  // "Buy again" / "Try again" keeps the chosen asset and network.
  const reset = () => {
    setStep(assetId ? "amount" : "asset");
    setAmountStr("");
    setQuote(null);
    setOrder(null);
    setSimulateDecline(false);
  };

  const makeQuote = () => {
    if (!row || !price || !methodId || !network) return;
    try {
      setQuote(provider.quote({ side: "buy", assetId: row.coin.id, symbol: row.symbol, network, currency, marketPrice: price, amount, methodId }));
      setQuoteError(null);
      setStep("review");
    } catch (e) {
      setQuoteError((e as Error).message);
    }
  };

  const confirm = async () => {
    if (!quote) return;
    setStep("processing");
    const o = await provider.submit(quote, { simulateDecline });
    addOrder(o);
    setOrder(o);
    setStep("result");
    if (o.status === "failed") toast.danger("Order failed", o.failureReason);
    else toast.info("Simulated order recorded", "Nothing was charged. It's listed under Activity → Buys.");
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
          <StepHeader step={1} total={4} title="Choose a cryptocurrency" />
          {market.status !== "ready" && !market.data ? (
            <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
          ) : (
            <AssetSelector
              rows={rows}
              currency={currency}
              value={assetId ?? undefined}
              emptyText="Only assets on networks PAYZEN supports can be bought."
              onSelect={(id) => {
                setAssetId(id);
                setNetwork(getCoin(id)?.networks[0] ?? null);
                setStep("amount");
              }}
            />
          )}
        </div>
      )}

      {step === "amount" && row && network && (
        <div>
          <StepHeader step={2} total={4} title={`How much ${row.symbol}?`} onBack={() => setStep("asset")} />
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5">
              <MarketLogo src={row.market?.image} symbol={row.symbol} name={row.name} size={32} />
              <span>
                <span className="block text-[14px] font-medium text-ink">{row.name}</span>
                <span className="text-[12.5px] text-ink-muted">
                  {formatPrice(price, currency)} <PriceChangeIndicator value={row.market?.change24h} />
                </span>
              </span>
            </span>
            <CurrencyToggle />
          </div>

          <label htmlFor="buy-amount" className="mt-5 block text-[13px] font-medium text-ink">
            You pay
          </label>
          <div className={cn("mt-1.5 flex items-center rounded-2xl bg-card px-4 ring-1 transition-shadow focus-within:ring-2", amountError ? "ring-danger/60" : "ring-ink/10 focus-within:ring-emerald/55")}>
            <span className="text-[26px] font-medium text-ink-muted">{currencySymbol(currency)}</span>
            <input
              id="buy-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amountStr}
              onChange={(e) => {
                const v = e.target.value.replace(/,/g, "");
                if (/^\d{0,9}(\.\d{0,2})?$/.test(v)) setAmountStr(v);
              }}
              placeholder="0"
              aria-invalid={!!amountError}
              aria-describedby="buy-amount-help"
              className="tabular h-16 w-full bg-transparent px-2 text-[30px] font-medium tracking-snug text-ink outline-none placeholder:text-ink-muted/50"
            />
            <span className="text-[13px] font-medium text-ink-muted">{currency}</span>
          </div>
          <p id="buy-amount-help" className={cn("mt-1.5 text-[12.5px]", amountError ? "text-danger" : "text-ink-muted")}>
            {amountError ?? `Between ${formatMoney(limits.min, currency, 0)} and ${formatMoney(limits.max, currency, 0)} per order.`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {QUICK[currency].map((v) => (
              <button key={v} type="button" onClick={() => setAmountStr(String(v))} className="h-8 rounded-full bg-mist px-3.5 text-[13px] font-medium text-ink-soft hover:text-ink">
                {formatMoney(v, currency, 0)}
              </button>
            ))}
          </div>

          <Card className="mt-4 p-4">
            <p className="text-[12.5px] text-ink-muted">Estimated {row.symbol} before fees</p>
            <p className="tabular mt-0.5 text-[20px] font-medium tracking-snug text-ink">{estimate > 0 ? `≈ ${formatCrypto(estimate, row.symbol)}` : `0 ${row.symbol}`}</p>
            <p className="mt-1 text-[12px] text-ink-muted">At the live price of {formatPrice(price, currency)} per {row.symbol}. Fees and the exact rate appear on the review screen.</p>
          </Card>

          <div className="mt-4">
            <NetworkSelector networks={networks} value={network} onChange={setNetwork} label={`Receive ${row.symbol} on`} hint={networks.length > 1 ? `${row.symbol} exists on several networks. Choose the one your PAYZEN wallet should receive it on.` : `${row.symbol} is delivered on ${getNetwork(network).name}.`} />
          </div>

          <Button className="mt-6" block disabled={!amount || !!amountError || !price} onClick={() => setStep("method")}>
            Continue
          </Button>
        </div>
      )}

      {step === "method" && row && (
        <div>
          <StepHeader step={3} total={4} title="Payment method" onBack={() => setStep("amount")} />
          <PaymentMethodSelector methods={methods} value={methodId} onChange={setMethodId} simulated={simulated} />
          {quoteError && <p className="mt-3 text-[13px] text-danger" role="alert">{quoteError}</p>}
          <Button className="mt-6" block disabled={!methodId} onClick={makeQuote}>
            Review order
          </Button>
        </div>
      )}

      {step === "review" && row && quote && (
        <div>
          <StepHeader step={4} total={4} title="Review and confirm" onBack={() => setStep("method")} />
          <div className="flex items-center justify-between rounded-2xl bg-mist px-4 py-3">
            <span className="flex items-center gap-2.5">
              <MarketLogo src={row.market?.image} symbol={row.symbol} name={row.name} size={34} />
              <span>
                <span className="block text-[13px] text-ink-muted">You receive about</span>
                <span className="tabular block text-[19px] font-medium tracking-snug text-ink">{formatCrypto(quote.cryptoAmount, row.symbol)}</span>
              </span>
            </span>
            <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium", secondsLeft > 10 ? "bg-card text-ink-soft" : "bg-warning/12 text-warning")} aria-live="polite">
              <Clock className="size-3.5" aria-hidden /> {secondsLeft > 0 ? `Quote ${secondsLeft}s` : "Quote expired"}
            </span>
          </div>
          <dl className="mt-3 divide-y divide-line">
            <SummaryRow label="You pay" value={formatMoney(quote.fiatAmount, currency)} />
            <SummaryRow label="Exchange rate" hint={`Live price + ${quote.spreadPct}% provider spread`} value={`1 ${row.symbol} = ${formatPrice(quote.rate, currency)}`} />
            <SummaryRow label={`Provider fee (${method?.feePct ?? 0}%)`} value={formatMoney(quote.providerFee, currency)} />
            <SummaryRow label="Network fee" hint={`Estimate for ${getNetwork(quote.network).name}`} value={formatMoney(quote.networkFee, currency)} />
            <SummaryRow label="Payment method" value={method?.label ?? "—"} />
            <SummaryRow label="Delivered to" value={`Your PAYZEN wallet · ${getNetwork(quote.network).name}`} />
            <SummaryRow label="Provider" value={simulated ? "Simulator (nothing is charged)" : quote.provider} />
            <SummaryRow label="Total charged" strong value={formatMoney(quote.total, currency)} />
          </dl>
          {simulated && (
            <label className="mt-3 flex items-center gap-2 text-[12.5px] text-ink-muted">
              <input type="checkbox" checked={simulateDecline} onChange={(e) => setSimulateDecline(e.target.checked)} className="size-4 accent-[var(--color-emerald)]" />
              Simulate a declined payment (to preview the failure screen)
            </label>
          )}
          <div className="mt-5">
            {secondsLeft === 0 ? (
              <Button block variant="secondary" onClick={makeQuote}>
                Get a new quote
              </Button>
            ) : method?.kind === "apple_pay" ? (
              <ApplePayButton mode={provider.mode} onClick={confirm} />
            ) : (
              <Button block onClick={confirm}>
                {simulated ? "Confirm purchase (simulated)" : "Confirm purchase"}
              </Button>
            )}
          </div>
          <p className="mt-3 text-center text-[11.5px] text-ink-muted">Crypto prices move fast. Buying crypto can lose you money; only spend what you can afford to lose.</p>
        </div>
      )}

      {step === "processing" && <Processing label={simulated ? "Processing your simulated order…" : "Waiting for the payment provider…"} />}

      {step === "result" && order && <OrderResult order={order} onAgain={reset} onDone={onDone} />}
    </div>
  );
}
