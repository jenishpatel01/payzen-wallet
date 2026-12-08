"use client";

import { useMemo, useState } from "react";
import { ArrowDownUp, Clock, Repeat2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Field, Input } from "@/components/ui/primitives";
import { SelectMenu } from "@/components/ui/select-menu";
import { CopilotReview, ErrorNote, SignAndSubmit, TxProgress } from "@/components/app/live-tx";
import { swapsApi } from "@/lib/api/endpoints";
import type { CopilotAnalysis, SwapQuoteDto, TransactionDto } from "@/lib/api/types";
import { checkAmount } from "@/lib/live/amounts";
import { useLive } from "@/lib/live/session";
import { swapIntent, type SigningIntent } from "@/lib/wallet/intent";

type Executed = { intentId: string; expiresAt: string; unsignedTransaction: Record<string, unknown>; analysis: CopilotAnalysis };

/**
 * Live swap: real provider quotes through the backend, executed as a
 * backend-prepared transaction you sign. Swap providers mostly don't route
 * on testnets; when there's no quote, the reason is shown instead of an
 * invented rate.
 */
export function LiveSwap() {
  const networks = useLive((s) => s.networks);
  const assets = useLive((s) => s.assets);
  const walletDtos = useLive((s) => s.walletDtos);
  const evmNets = useMemo(() => networks.filter((n) => n.transactable && n.family === "evm"), [networks]);
  const wallet = walletDtos.find((w) => w.accounts.some((a) => a.family === "evm"));
  const account = wallet?.accounts.find((a) => a.family === "evm");

  const [fromNet, setFromNet] = useState(evmNets[0]?.id ?? "");
  const [toNet, setToNet] = useState(evmNets[0]?.id ?? "");
  const fromAssets = assets.filter((a) => a.networkId === fromNet);
  const toAssets = assets.filter((a) => a.networkId === toNet);
  const [fromAsset, setFromAsset] = useState<string | null>(null);
  const [toAsset, setToAsset] = useState<string | null>(null);
  const from = fromAssets.find((a) => a.id === fromAsset) ?? fromAssets[0];
  const to = toAssets.find((a) => a.id === toAsset) ?? toAssets.find((a) => a.id !== from?.id) ?? toAssets[0];
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(50);

  const [quoting, setQuoting] = useState(false);
  const [quote, setQuote] = useState<SwapQuoteDto | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [executing, setExecuting] = useState(false);
  const [executed, setExecuted] = useState<Executed | null>(null);
  const [submitted, setSubmitted] = useState<TransactionDto | null>(null);

  const amountError = amount ? checkAmount(amount, from?.decimals ?? 18) : null;
  const reset = () => {
    setQuote(null);
    setExecuted(null);
    setSubmitted(null);
    setErr(null);
  };

  const getQuote = async () => {
    if (!account || !from || !to) return;
    setQuoting(true);
    reset();
    try {
      setQuote(await swapsApi.quote({ accountId: account.id, fromNetworkId: fromNet, toNetworkId: toNet, fromAssetId: from.id, toAssetId: to.id, amount: amount.trim(), slippageBps: slippage }));
    } catch (e) {
      setErr(e);
    } finally {
      setQuoting(false);
    }
  };

  const execute = async () => {
    if (!quote) return;
    setExecuting(true);
    setErr(null);
    try {
      setExecuted(await swapsApi.execute(quote.quoteId));
    } catch (e) {
      setErr(e);
    } finally {
      setExecuting(false);
    }
  };

  if (!account || !wallet) return null;
  // What the swap signature is checked against: the network, asset and amount chosen here and the
  // contract named in the quote. The provider's calldata itself can't be rebuilt on this device.
  let intent: SigningIntent | null = null;
  let intentErr: unknown = null;
  if (executed && quote && from) {
    try {
      intent = swapIntent({ from: account.address, networkId: quote.from.networkId === fromNet ? fromNet : "", router: quote.approvalAddress ?? null, fromAsset: from, amount });
    } catch (e) {
      intentErr = e;
    }
  }
  const netOptions = evmNets.map((n) => ({ value: n.id, label: n.name }));
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5">
        <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Swap</h1>
        <p className="text-[14px] text-ink-muted">Real provider quotes through PAYZEN. You review and sign every swap.</p>
      </div>
      <Card tone="white" className="space-y-5 p-5 sm:p-7">
        {!executed && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From network" htmlFor="sw-fn">
                <SelectMenu id="sw-fn" value={fromNet} onChange={(v) => { setFromNet(v); setFromAsset(null); reset(); }} options={netOptions} />
              </Field>
              <Field label="Pay with" htmlFor="sw-fa">
                <SelectMenu id="sw-fa" value={from?.id ?? ""} onChange={(v) => { setFromAsset(v); reset(); }} options={fromAssets.map((a) => ({ value: a.id, label: a.symbol }))} />
              </Field>
            </div>
            <Field label={`Amount (${from?.symbol ?? ""})`} htmlFor="sw-amt" error={amountError ?? undefined}>
              <Input id="sw-amt" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, "")); reset(); }} placeholder="0.0" />
            </Field>
            <div className="flex justify-center">
              <span className="grid size-9 place-items-center rounded-full bg-mist text-ink-soft" aria-hidden>
                <ArrowDownUp className="size-4" />
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="To network" htmlFor="sw-tn" hint={toNet !== fromNet ? "Cross-chain: a bridge carries the funds" : undefined}>
                <SelectMenu id="sw-tn" value={toNet} onChange={(v) => { setToNet(v); setToAsset(null); reset(); }} options={netOptions} />
              </Field>
              <Field label="Receive" htmlFor="sw-ta">
                <SelectMenu id="sw-ta" value={to?.id ?? ""} onChange={(v) => { setToAsset(v); reset(); }} options={toAssets.map((a) => ({ value: a.id, label: a.symbol }))} />
              </Field>
            </div>
            <Field label="Max slippage" htmlFor="sw-slip">
              <SelectMenu id="sw-slip" value={String(slippage)} onChange={(v) => { setSlippage(Number(v)); reset(); }} options={[{ value: "30", label: "0.3%" }, { value: "50", label: "0.5%" }, { value: "100", label: "1%" }, { value: "300", label: "3%" }]} />
            </Field>
            <ErrorNote err={err} />
            {!quote ? (
              <Button block loading={quoting} leading={<Repeat2 />} disabled={!amount || !!amountError || !from || !to || from.id === to.id} onClick={() => void getQuote()}>
                Get a quote
              </Button>
            ) : (
              <div className="space-y-3">
                <dl className="divide-y divide-line rounded-[1.5rem] bg-mist px-5">
                  {[
                    ["You pay", `${quote.from.amount} ${quote.from.symbol}`],
                    ["You receive (estimate)", `${quote.to.estimatedAmount} ${quote.to.symbol}`],
                    ["Minimum after slippage", `${quote.to.minimumAmount} ${quote.to.symbol}`],
                    ["Route", `${quote.provider}${quote.tool ? ` · ${quote.tool}` : ""}${quote.crossChain ? " · cross-chain" : ""}`],
                    ["Provider fees", quote.fees.length ? quote.fees.map((f) => `${f.name}${f.amountUsd ? ` $${f.amountUsd}` : ""}`).join(", ") : "None reported"],
                    ["Estimated time", quote.estimatedSeconds ? `~${Math.ceil(quote.estimatedSeconds / 60)} min` : "Unknown"],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-4 py-3 text-[14px]">
                      <dt className="text-ink-muted">{k}</dt>
                      <dd className="text-right text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
                {quote.approvalRequired && <p className="text-[13px] text-warning">This token needs a spending approval for the swap contract first.</p>}
                <p className="flex items-center gap-1.5 text-[12px] text-ink-muted">
                  <Clock className="size-3.5" /> Quote valid until {new Date(quote.expiresAt).toLocaleTimeString()}. {quote.disclaimer}
                </p>
                <Button block loading={executing} onClick={() => void execute()}>
                  Review swap
                </Button>
              </div>
            )}
          </>
        )}
        {executed && !submitted && (
          <div className="space-y-4">
            <CopilotReview analysis={executed.analysis} />
            {intent ? (
              <SignAndSubmit walletId={wallet.id} intent={intent} intentId={executed.intentId} unsigned={executed.unsignedTransaction} expiresAt={executed.expiresAt} label="Sign and swap" onSubmitted={setSubmitted} />
            ) : (
              <ErrorNote err={intentErr} />
            )}
            <Button variant="soft" onClick={reset}>
              Start over
            </Button>
          </div>
        )}
        {submitted && <TxProgress initial={submitted} onFinal={() => void useLive.getState().refreshBalances()} />}
      </Card>
    </div>
  );
}
