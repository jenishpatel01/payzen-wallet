import type { NetworkId, SwapRoute } from "@/lib/types";
import { getAsset, getNetwork } from "@/lib/data/catalog";

/**
 * Swap & cross-chain quote service: API boundary.
 * SIMULATED quotes derived from demo prices. A real adapter would query
 * aggregators / bridges and return the same `SwapRoute` shape.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface QuoteRequest {
  from: string;
  to: string;
  amount: number;
  fromNetwork: NetworkId;
  toNetwork: NetworkId;
  slippage: number;
}

export interface Quote {
  rate: number;
  routes: SwapRoute[];
  expiresAt: number;
}

export async function getQuote(req: QuoteRequest): Promise<Quote> {
  await wait(650);
  const fromAsset = getAsset(req.from);
  const toAsset = getAsset(req.to);
  const rate = fromAsset.priceUsd / (toAsset.priceUsd || 1);
  const gross = req.amount * rate;
  const usd = req.amount * fromAsset.priceUsd;
  const crossChain = req.fromNetwork !== req.toNetwork;
  const impactBase = Math.min(4.5, (usd / 250_000) * 100);

  const make = (
    id: string,
    provider: string,
    hops: string[],
    outMult: number,
    feeUsd: number,
    eta: number,
    impactMult: number,
    risk: SwapRoute["risk"],
    bridge?: string,
  ): SwapRoute => ({
    id,
    provider,
    hops,
    outputAmount: gross * outMult * (1 - (impactBase * impactMult) / 100),
    feeUsd,
    etaSeconds: eta,
    priceImpact: impactBase * impactMult,
    bridge,
    risk,
    tags: [],
    crossChain,
  });

  const fromNet = getNetwork(req.fromNetwork).name;
  const toNet = getNetwork(req.toNetwork).name;

  const routes: SwapRoute[] = crossChain
    ? [
        make("r1", "PAYZEN Smart Route", [`${req.from} · ${fromNet}`, "Across", `${req.to} · ${toNet}`], 0.9965, 1.42, 75, 1, "low", "Across Protocol"),
        make("r2", "Stargate", [`${req.from} · ${fromNet}`, "Stargate", `${req.to} · ${toNet}`], 0.9952, 0.88, 160, 1.1, "low", "Stargate"),
        make("r3", "Canonical bridge", [`${req.from} · ${fromNet}`, "Native bridge", `${req.to} · ${toNet}`], 0.9991, 3.9, 60 * 60 * 2, 0.6, "medium", "Canonical"),
      ]
    : [
        make("r1", "PAYZEN Smart Route", [req.from, "USDC", req.to], 0.9972, 0.42, 14, 1, "low"),
        make("r2", "Uniswap v4", [req.from, req.to], 0.9958, 0.31, 12, 1.25, "low"),
        make("r3", "Curve", [req.from, "USDT", req.to], 0.9947, 0.58, 18, 0.9, "low"),
      ];

  // Tag routes honestly from the numbers rather than hard-coding winners.
  const best = routes.reduce((a, b) => (b.outputAmount - b.feeUsd / (toAsset.priceUsd || 1) > a.outputAmount - a.feeUsd / (toAsset.priceUsd || 1) ? b : a));
  const fastest = routes.reduce((a, b) => (b.etaSeconds < a.etaSeconds ? b : a));
  const cheapest = routes.reduce((a, b) => (b.feeUsd < a.feeUsd ? b : a));
  best.tags.push("best-return");
  fastest.tags.push("fastest");
  cheapest.tags.push("cheapest");

  return { rate, routes, expiresAt: Date.now() + 30_000 };
}

export const minimumReceived = (route: SwapRoute, slippage: number) => route.outputAmount * (1 - slippage / 100);
