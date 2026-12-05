/**
 * Server-side market-data adapter (CoinGecko). Imported only by the
 * /api/market route handlers, so an API key (if configured) never reaches
 * the browser bundle.
 *
 * Config (server env, all optional):
 *   COINGECKO_API_KEY   key for the Demo or Pro plan; without it the public
 *                       endpoint is used (low rate limit)
 *   COINGECKO_API_PLAN  "demo" (default) or "pro"
 *
 * Caching: a small in-process TTL cache with in-flight de-duplication keeps
 * us well under provider rate limits. When a refresh fails, a recent cached
 * copy is served with `stale: true` so the UI can say so; with no cache, the
 * error is returned and the UI shows an error state. Nothing is invented.
 */
import { CATALOGUE_IDS, PLATFORM_TO_NETWORK, getCoin } from "./catalog";
import type { ChartPoint, ChartRange, CoinProfile, MarketData, MarketEnvelope, TradeCurrency } from "./types";

const KEY = process.env.COINGECKO_API_KEY?.trim() || null;
const PRO = process.env.COINGECKO_API_PLAN === "pro" && !!KEY;
const BASE = PRO ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
const STALE_LIMIT_MS = 60 * 60 * 1000;

export class MarketError extends Error {
  constructor(
    public code: "RATE_LIMITED" | "PROVIDER_ERROR" | "NOT_FOUND" | "BAD_REQUEST",
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

type Entry = { at: number; asOf: string; value: unknown };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<MarketEnvelope<T>> {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttlMs) return { data: hit.value as T, source: "coingecko", asOf: hit.asOf, stale: false };
  let p = inflight.get(key);
  if (!p) {
    p = load()
      .then((value) => {
        const e = { at: Date.now(), asOf: new Date().toISOString(), value };
        cache.set(key, e);
        return e;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  try {
    const e = await p;
    return { data: e.value as T, source: "coingecko", asOf: e.asOf, stale: false };
  } catch (err) {
    if (hit && now - hit.at < STALE_LIMIT_MS) return { data: hit.value as T, source: "coingecko", asOf: hit.asOf, stale: true };
    throw err;
  }
}

async function cg<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers: Record<string, string> = { accept: "application/json" };
  if (KEY) headers[PRO ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = KEY;
  let res: Response;
  try {
    res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new MarketError("PROVIDER_ERROR", "The market data provider could not be reached.");
  }
  if (res.status === 429) throw new MarketError("RATE_LIMITED", "Market data is rate-limited right now. Try again in a minute.", 503);
  if (res.status === 404) throw new MarketError("NOT_FOUND", "Asset not found at the market data provider.", 404);
  if (!res.ok) throw new MarketError("PROVIDER_ERROR", `Market data provider error (${res.status}).`);
  return (await res.json()) as T;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** CoinGecko image URLs carry a cache-busting query string; next/image only allows the bare path. */
const img = (v: unknown) => (typeof v === "string" && v.startsWith("https://") ? v.split("?")[0] : null);
const vs = (c: TradeCurrency) => c.toLowerCase();

export function parseCurrency(v: string | null): TradeCurrency {
  return v === "USD" ? "USD" : "INR";
}

export function assertCatalogueId(id: string) {
  if (!getCoin(id)) throw new MarketError("NOT_FOUND", "This asset is not in the PAYZEN catalogue.", 404);
}

interface CgMarket {
  id: string;
  symbol: string;
  name: string;
  image?: string;
  current_price?: number;
  market_cap?: number;
  market_cap_rank?: number;
  total_volume?: number;
  high_24h?: number;
  low_24h?: number;
  circulating_supply?: number;
  total_supply?: number;
  max_supply?: number;
  last_updated?: string;
  price_change_percentage_1h_in_currency?: number;
  price_change_percentage_24h_in_currency?: number;
  price_change_percentage_7d_in_currency?: number;
  price_change_percentage_24h?: number;
  sparkline_in_7d?: { price?: number[] };
}

function toMarket(m: CgMarket, currency: TradeCurrency): MarketData {
  return {
    id: m.id,
    symbol: (m.symbol ?? "").toUpperCase(),
    name: m.name,
    image: img(m.image),
    currency,
    price: num(m.current_price),
    change1h: num(m.price_change_percentage_1h_in_currency),
    change24h: num(m.price_change_percentage_24h_in_currency) ?? num(m.price_change_percentage_24h),
    change7d: num(m.price_change_percentage_7d_in_currency),
    marketCap: num(m.market_cap),
    marketCapRank: num(m.market_cap_rank),
    volume24h: num(m.total_volume),
    circulatingSupply: num(m.circulating_supply),
    maxSupply: num(m.max_supply),
    totalSupply: num(m.total_supply),
    high24h: num(m.high_24h),
    low24h: num(m.low_24h),
    sparkline: (m.sparkline_in_7d?.price ?? []).filter((p): p is number => typeof p === "number"),
    lastUpdated: m.last_updated ?? null,
  };
}

/** Live snapshot of every catalogue asset. */
export function getMarkets(currency: TradeCurrency) {
  return cached(`markets:${currency}`, 60_000, async () => {
    const rows = await cg<CgMarket[]>("/coins/markets", {
      vs_currency: vs(currency),
      ids: CATALOGUE_IDS.join(","),
      per_page: "50",
      page: "1",
      sparkline: "true",
      price_change_percentage: "1h,24h,7d",
    });
    return rows.map((r) => toMarket(r, currency));
  });
}

interface CgCoin {
  id: string;
  symbol: string;
  name: string;
  image?: { large?: string };
  description?: { en?: string };
  links?: { homepage?: string[] };
  genesis_date?: string | null;
  market_cap_rank?: number;
  detail_platforms?: Record<string, { decimal_place?: number | null; contract_address?: string }>;
  market_data?: {
    current_price?: Record<string, number>;
    market_cap?: Record<string, number>;
    total_volume?: Record<string, number>;
    high_24h?: Record<string, number>;
    low_24h?: Record<string, number>;
    price_change_percentage_1h_in_currency?: Record<string, number>;
    price_change_percentage_24h_in_currency?: Record<string, number>;
    price_change_percentage_7d_in_currency?: Record<string, number>;
    circulating_supply?: number;
    total_supply?: number;
    max_supply?: number;
    last_updated?: string;
    sparkline_7d?: { price?: number[] };
  };
}

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\r?\n\s*\r?\n/g, "\n\n").trim();

/** Live detail for one catalogue asset: market snapshot plus profile and contract deployments. */
export function getCoinDetail(id: string, currency: TradeCurrency) {
  assertCatalogueId(id);
  return cached(`coin:${id}:${currency}`, 120_000, async () => {
    const c = await cg<CgCoin>(`/coins/${encodeURIComponent(id)}`, {
      localization: "false",
      tickers: "false",
      market_data: "true",
      community_data: "false",
      developer_data: "false",
      sparkline: "true",
    });
    const md = c.market_data ?? {};
    const k = vs(currency);
    const market: MarketData = {
      id: c.id,
      symbol: (c.symbol ?? "").toUpperCase(),
      name: c.name,
      image: img(c.image?.large),
      currency,
      price: num(md.current_price?.[k]),
      change1h: num(md.price_change_percentage_1h_in_currency?.[k]),
      change24h: num(md.price_change_percentage_24h_in_currency?.[k]),
      change7d: num(md.price_change_percentage_7d_in_currency?.[k]),
      marketCap: num(md.market_cap?.[k]),
      marketCapRank: num(c.market_cap_rank),
      volume24h: num(md.total_volume?.[k]),
      circulatingSupply: num(md.circulating_supply),
      maxSupply: num(md.max_supply),
      totalSupply: num(md.total_supply),
      high24h: num(md.high_24h?.[k]),
      low24h: num(md.low_24h?.[k]),
      sparkline: (md.sparkline_7d?.price ?? []).filter((p): p is number => typeof p === "number"),
      lastUpdated: md.last_updated ?? null,
    };
    const contracts = Object.entries(c.detail_platforms ?? {})
      .filter(([platform, d]) => platform && d?.contract_address)
      .map(([platform, d]) => ({
        platform,
        network: PLATFORM_TO_NETWORK[platform] ?? null,
        address: d.contract_address as string,
        decimals: num(d.decimal_place),
      }))
      // Supported networks first, then alphabetical
      .sort((a, b) => Number(!!b.network) - Number(!!a.network) || a.platform.localeCompare(b.platform));
    const description = c.description?.en ? stripHtml(c.description.en) : "";
    const profile: CoinProfile = {
      id: c.id,
      description: description ? description.slice(0, 900) : null,
      homepage: c.links?.homepage?.find((u) => u?.startsWith("https://")) ?? null,
      genesisDate: c.genesis_date ?? null,
      contracts,
    };
    return { market, profile };
  });
}

const RANGE_DAYS: Record<ChartRange, string> = { "1H": "1", "24H": "1", "7D": "7", "1M": "30", "1Y": "365", ALL: "max" };
const RANGE_TTL: Record<ChartRange, number> = { "1H": 60_000, "24H": 60_000, "7D": 300_000, "1M": 900_000, "1Y": 1_800_000, ALL: 3_600_000 };

export function parseRange(v: string | null): ChartRange {
  return v === "1H" || v === "24H" || v === "7D" || v === "1M" || v === "1Y" || v === "ALL" ? v : "7D";
}

/** Historical prices for one asset. "1H" is the last hour of the 1-day (5-minute) series. */
export function getChart(id: string, range: ChartRange, currency: TradeCurrency) {
  assertCatalogueId(id);
  const days = RANGE_DAYS[range];
  return cached(`chart:${id}:${days}:${currency}`, RANGE_TTL[range], async () => {
    const r = await cg<{ prices?: [number, number][] }>(`/coins/${encodeURIComponent(id)}/market_chart`, { vs_currency: vs(currency), days });
    return (r.prices ?? []).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).map(([t, price]) => ({ t, price }) satisfies ChartPoint);
  }).then((env) => {
    if (range !== "1H") return env;
    const cutoff = Date.now() - 60 * 60 * 1000;
    return { ...env, data: env.data.filter((p) => p.t >= cutoff) };
  });
}

/** Catalogue assets that are currently among the provider's most-searched coins. */
export function getTrending() {
  return cached("trending", 600_000, async () => {
    const r = await cg<{ coins?: { item?: { id?: string } }[] }>("/search/trending", {});
    const ids = (r.coins ?? []).map((c) => c.item?.id).filter((id): id is string => !!id && !!getCoin(id));
    return ids;
  });
}

/** JSON error body shared by the route handlers. */
export function marketErrorResponse(err: unknown) {
  const e = err instanceof MarketError ? err : new MarketError("PROVIDER_ERROR", "Market data is unavailable right now.");
  return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status, headers: { "cache-control": "no-store" } });
}
