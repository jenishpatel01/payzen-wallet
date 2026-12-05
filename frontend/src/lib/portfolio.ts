import type { Holding, PricePoint, TimeRange, Wallet } from "@/lib/types";
import { getAsset } from "@/lib/data/catalog";
import { DEMO_NOW, mulberry32 } from "@/lib/data/seed";

export interface ValuedHolding extends Holding {
  valueUsd: number;
  priceUsd: number;
  change24h: number;
  pnlUsd: number;
  pnlPct: number;
  /** false when no trustworthy price exists (live testnet assets) */
  priced: boolean;
  /** false when cost basis is unknown (live mode never invents P&L) */
  pnlKnown: boolean;
}

export function valueHoldings(holdings: Holding[]): ValuedHolding[] {
  return holdings.map((h) => {
    if (h.live) {
      const valueUsd = h.live.valueUsd ?? 0;
      return { ...h, valueUsd, priceUsd: h.live.priceUsd ?? 0, change24h: h.live.change24h ?? 0, pnlUsd: 0, pnlPct: 0, priced: h.live.valueUsd !== null, pnlKnown: false };
    }
    const asset = getAsset(h.symbol);
    const valueUsd = h.amount * asset.priceUsd;
    const cost = h.amount * h.costBasisUsd;
    const pnlUsd = valueUsd - cost;
    return {
      ...h,
      valueUsd,
      priceUsd: asset.priceUsd,
      change24h: asset.change24h,
      pnlUsd,
      pnlPct: cost > 0 ? (pnlUsd / cost) * 100 : 0,
      priced: true,
      pnlKnown: true,
    };
  });
}

export function walletValue(wallet: Wallet) {
  return valueHoldings(wallet.holdings).reduce((s, h) => s + h.valueUsd, 0);
}

/** Merges holdings of the same symbol across networks/wallets. */
export function aggregateBySymbol(holdings: Holding[]) {
  const map = new Map<string, { symbol: string; amount: number; valueUsd: number; cost: number; networks: Set<string>; priced: boolean; pnlKnown: boolean; price: number; change: number; reason: string | null }>();
  for (const h of valueHoldings(holdings)) {
    const row = map.get(h.symbol) ?? { symbol: h.symbol, amount: 0, valueUsd: 0, cost: 0, networks: new Set(), priced: true, pnlKnown: true, price: h.priceUsd, change: h.change24h, reason: null };
    row.amount += h.amount;
    row.valueUsd += h.valueUsd;
    row.cost += h.amount * h.costBasisUsd;
    row.networks.add(h.network);
    row.priced &&= h.priced;
    row.pnlKnown &&= h.pnlKnown;
    if (h.live) {
      row.price = h.priceUsd;
      row.change = h.change24h;
      row.reason ??= h.live.valueReason;
    }
    map.set(h.symbol, row);
  }
  return [...map.values()]
    .map((r) => {
      const asset = getAsset(r.symbol);
      const live = !r.pnlKnown;
      return {
        symbol: r.symbol,
        name: asset.name,
        accent: asset.accent,
        amount: r.amount,
        valueUsd: r.valueUsd,
        priceUsd: live ? r.price : asset.priceUsd,
        change24h: live ? r.change : asset.change24h,
        pnlUsd: r.pnlKnown ? r.valueUsd - r.cost : 0,
        pnlPct: r.pnlKnown && r.cost > 0 ? ((r.valueUsd - r.cost) / r.cost) * 100 : 0,
        networks: [...r.networks],
        priced: r.priced,
        pnlKnown: r.pnlKnown,
        valueReason: r.reason,
      };
    })
    .sort((a, b) => b.valueUsd - a.valueUsd);
}

export type AggregatedHolding = ReturnType<typeof aggregateBySymbol>[number];

export function portfolioSummary(wallets: Wallet[]) {
  const all = wallets.flatMap((w) => w.holdings);
  const rows = aggregateBySymbol(all);
  const total = rows.reduce((s, r) => s + r.valueUsd, 0);
  const change24hUsd = rows.reduce((s, r) => s + r.valueUsd - r.valueUsd / (1 + r.change24h / 100), 0);
  const pnlUsd = rows.reduce((s, r) => s + r.pnlUsd, 0);
  const cost = total - pnlUsd;
  return {
    total,
    change24hUsd,
    change24hPct: total > 0 ? (change24hUsd / (total - change24hUsd)) * 100 : 0,
    pnlUsd,
    pnlPct: cost > 0 ? (pnlUsd / cost) * 100 : 0,
    /** false in live mode: there is no cost-basis source, so P&L is shown as unavailable */
    pnlKnown: rows.every((r) => r.pnlKnown),
    /** true when some holdings have no trustworthy price, so the total covers only priced assets */
    partial: rows.some((r) => !r.priced),
    rows,
    allocation: rows.map((r) => ({ symbol: r.symbol, name: r.name, accent: r.accent, valueUsd: r.valueUsd, pct: total > 0 ? (r.valueUsd / total) * 100 : 0 })),
  };
}

const RANGE_SPEC: Record<TimeRange, { points: number; stepMs: number; vol: number }> = {
  "1D": { points: 48, stepMs: 30 * 60_000, vol: 0.004 },
  "1W": { points: 56, stepMs: 3 * 3_600_000, vol: 0.008 },
  "1M": { points: 60, stepMs: 12 * 3_600_000, vol: 0.012 },
  "3M": { points: 72, stepMs: 30 * 3_600_000, vol: 0.016 },
  "1Y": { points: 73, stepMs: 5 * 86_400_000, vol: 0.03 },
  ALL: { points: 90, stepMs: 8 * 86_400_000, vol: 0.04 },
};

/**
 * Generates a plausible history that ends exactly at `endValue`.
 * Deterministic per (seed, range) so charts don't jump between renders.
 * Replace with the backend's historical balance endpoint.
 */
export function historySeries(endValue: number, range: TimeRange, seed = 1, drift = 0.002): PricePoint[] {
  const spec = RANGE_SPEC[range];
  const rand = mulberry32(seed * 97 + spec.points);
  const raw: number[] = [1];
  for (let i = 1; i < spec.points; i++) {
    const shock = (rand() - 0.5) * 2 * spec.vol;
    raw.push(raw[i - 1] * (1 + shock + drift * spec.vol * 4));
  }
  const scale = endValue / raw[raw.length - 1];
  return raw.map((v, i) => ({
    t: DEMO_NOW - (spec.points - 1 - i) * spec.stepMs,
    value: v * scale,
  }));
}

export function seriesChange(series: PricePoint[]) {
  if (series.length < 2) return { abs: 0, pct: 0 };
  const first = series[0].value;
  const last = series[series.length - 1].value;
  return { abs: last - first, pct: first ? ((last - first) / first) * 100 : 0 };
}
