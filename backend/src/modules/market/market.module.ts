import { Controller, Get, Global, Inject, Injectable, Logger, Module, Param } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import { Decimal } from "../../common/amounts.js";
import { CURRENCIES, type Currency } from "../../common/currencies.js";
import { notFound } from "../../common/errors.js";
import { Public } from "../../common/http.js";
import { ApiZQuery, ZQuery } from "../../common/zod.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { presentAsset } from "../chains/chains.module.js";
import { isListed, MARKET_CATALOGUE, type MarketCategory } from "./market-catalog.js";

export { CURRENCIES, type Currency };

export interface ProviderQuote {
  price: Decimal;
  change24hPct: Decimal | null;
  asOf: Date;
}

/** One row of the market list. Money values are exact decimal strings; the sparkline is for drawing only. */
export interface MarketRow {
  id: string;
  symbol: string;
  name: string;
  image: string | null;
  price: string | null;
  change24hPct: string | null;
  marketCap: string | null;
  marketCapRank: number | null;
  volume24h: string | null;
  high24h: string | null;
  low24h: string | null;
  /** Last 7 days, oldest first, thinned to at most 42 points */
  sparkline: number[];
}

export const CHART_RANGES = ["1H", "1D", "1W", "1M", "1Y"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];
export type ChartPoint = { t: number; v: number };

/** Background on one coin. Supplies and all-time figures are exact decimal strings. */
export interface CoinProfile {
  id: string;
  description: string | null;
  homepage: string | null;
  genesisDate: string | null;
  circulatingSupply: string | null;
  totalSupply: string | null;
  maxSupply: string | null;
  allTimeHigh: string | null;
  allTimeLow: string | null;
}

/** Market-data provider contract (swap CoinGecko for another vendor without touching callers). */
export interface MarketDataProvider {
  readonly name: string;
  getPrices(ids: string[], currency: Currency): Promise<Map<string, ProviderQuote>>;
  getMarkets?(ids: string[], currency: Currency): Promise<MarketRow[]>;
  getProfile?(id: string, currency: Currency): Promise<CoinProfile>;
  getChart?(id: string, currency: Currency, range: ChartRange): Promise<ChartPoint[]>;
  /** 1 USD in each fiat currency the provider quotes, with the time of the rates. */
  getFiatRates?(): Promise<{ usdRates: Map<string, Decimal>; asOf: Date }>;
}

export const MARKET_PROVIDER = Symbol("MARKET_PROVIDER");

/**
 * JSON.parse that keeps numbers as their exact source text, so a provider's
 * "3051.27" becomes Decimal("3051.27") rather than a binary float.
 */
export function parseJsonExact(text: string): unknown {
  return JSON.parse(text, function (_key, value, context?: { source?: string }) {
    return typeof value === "number" && context?.source ? { __num: context.source } : value;
  });
}
const num = (v: unknown): Decimal | null => {
  if (v && typeof v === "object" && "__num" in v) return new Decimal((v as { __num: string }).__num);
  if (typeof v === "number" && Number.isFinite(v)) return new Decimal(String(v));
  return null;
};

/** Provider descriptions carry HTML; the apps show plain text. */
export function plainText(html: unknown, max = 1200): string | null {
  if (typeof html !== "string") return null;
  const entities: Record<string, string> = { "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " " };
  const text = html
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|quot|#39|lt|gt|nbsp);/g, (e) => entities[e]!)
    .replace(/\r/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return null;
  return text.length <= max ? text : `${text.slice(0, text.lastIndexOf(" ", max) > 0 ? text.lastIndexOf(" ", max) : max)}…`;
}

export class CoinGeckoProvider implements MarketDataProvider {
  readonly name = "coingecko";
  constructor(
    private readonly apiKey: string,
    private readonly plan: "demo" | "pro",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async get(path: string): Promise<unknown> {
    const base = this.plan === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
    const request = () =>
      this.fetchImpl(base + path, {
        headers: { [this.plan === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: this.apiKey, accept: "application/json" },
        signal: AbortSignal.timeout(7_000),
      });
    // One more try if there was no answer at all. An HTTP error (rate limit, bad key) is not retried.
    const res = await request().catch(() => request());
    if (!res.ok) throw new Error(`CoinGecko responded ${res.status}`);
    return parseJsonExact(await res.text());
  }

  async getMarkets(ids: string[], currency: Currency): Promise<MarketRow[]> {
    const body = await this.get(`/coins/markets?vs_currency=${currency.toLowerCase()}&ids=${encodeURIComponent(ids.join(","))}&per_page=250&page=1&sparkline=true&price_change_percentage=24h`);
    if (!Array.isArray(body)) throw new Error("CoinGecko returned an unexpected market list");
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    return (body as Record<string, unknown>[]).map((row) => {
      const week = (row.sparkline_in_7d as { price?: unknown[] } | undefined)?.price ?? [];
      const step = Math.max(1, Math.ceil(week.length / 42));
      const image = text(row.image);
      const decimal = (key: string) => num(row[key])?.toFixed() ?? null;
      return {
        id: text(row.id),
        symbol: text(row.symbol).toUpperCase(),
        name: text(row.name),
        image: image.startsWith("https://") ? image : null,
        price: decimal("current_price"),
        change24hPct: decimal("price_change_percentage_24h"),
        marketCap: decimal("market_cap"),
        marketCapRank: num(row.market_cap_rank)?.toNumber() ?? null,
        volume24h: decimal("total_volume"),
        high24h: decimal("high_24h"),
        low24h: decimal("low_24h"),
        sparkline: week.filter((_, i) => i % step === 0 || i === week.length - 1).flatMap((v) => num(v)?.toNumber() ?? []).slice(-42),
      };
    });
  }

  async getProfile(id: string, currency: Currency): Promise<CoinProfile> {
    const body = (await this.get(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false`)) as {
      description?: { en?: unknown };
      links?: { homepage?: unknown[] };
      genesis_date?: unknown;
      market_data?: Record<string, unknown>;
    };
    const md = body.market_data ?? {};
    const vs = currency.toLowerCase();
    const decimal = (v: unknown) => num(v)?.toFixed() ?? null;
    const perCurrency = (key: string) => decimal((md[key] as Record<string, unknown> | undefined)?.[vs]);
    const homepage = body.links?.homepage?.find((u): u is string => typeof u === "string" && u.startsWith("https://"));
    return {
      id,
      description: plainText(body.description?.en),
      homepage: homepage ?? null,
      genesisDate: typeof body.genesis_date === "string" ? body.genesis_date : null,
      circulatingSupply: decimal(md.circulating_supply),
      totalSupply: decimal(md.total_supply),
      maxSupply: decimal(md.max_supply),
      allTimeHigh: perCurrency("ath"),
      allTimeLow: perCurrency("atl"),
    };
  }

  async getChart(id: string, currency: Currency, range: ChartRange): Promise<ChartPoint[]> {
    const days = { "1H": 1, "1D": 1, "1W": 7, "1M": 30, "1Y": 365 }[range];
    const body = (await this.get(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=${currency.toLowerCase()}&days=${days}`)) as { prices?: unknown[][] };
    let points = (body.prices ?? []).flatMap(([t, v]) => {
      const time = num(t)?.toNumber();
      const value = num(v)?.toNumber();
      return time === undefined || value === undefined ? [] : [{ t: time, v: value }];
    });
    // The provider has no one-hour series: take the end of the one-day, five-minute one.
    const end = points.at(-1)?.t ?? 0;
    if (range === "1H") points = points.filter((p) => p.t >= end - 3_600_000);
    const step = Math.max(1, Math.ceil(points.length / 120));
    return points.filter((_, i) => i % step === 0 || i === points.length - 1);
  }

  /**
   * CoinGecko publishes every rate against BTC; USD→X is X/USD. The endpoint has no timestamp,
   * so the rates are dated when fetched.
   */
  async getFiatRates() {
    const body = (await this.get("/exchange_rates")) as { rates?: Record<string, { type?: unknown; value?: unknown }> };
    const rates = body.rates ?? {};
    const usd = num(rates.usd?.value);
    if (!usd || usd.lte(0)) throw new Error("CoinGecko returned no USD rate");
    const usdRates = new Map<string, Decimal>();
    for (const [code, r] of Object.entries(rates)) {
      const value = num(r?.value);
      if (r?.type !== "fiat" || !value || value.lte(0)) continue;
      usdRates.set(code.toUpperCase(), value.div(usd));
    }
    return { usdRates, asOf: new Date() };
  }

  async getPrices(ids: string[], currency: Currency) {
    const out = new Map<string, ProviderQuote>();
    if (!ids.length) return out;
    const vs = currency.toLowerCase();
    const body = (await this.get(`/simple/price?ids=${encodeURIComponent(ids.join(","))}&vs_currencies=${vs}&include_last_updated_at=true&include_24hr_change=true`)) as Record<string, Record<string, unknown>>;
    for (const id of ids) {
      const row = body[id];
      const price = num(row?.[vs]);
      const updated = num(row?.last_updated_at);
      if (!row || !price || !updated) continue;
      out.set(id, { price, change24hPct: num(row[`${vs}_24h_change`]), asOf: new Date(updated.toNumber() * 1000) });
    }
    return out;
  }
}

export interface PriceResult {
  priceSourceId: string;
  currency: Currency;
  price: string;
  change24hPct: string | null;
  source: string;
  asOf: Date;
  stale: boolean;
}

const REFRESH_AFTER_MS = 60_000;

/**
 * Prices with provenance. Cached in asset_prices; refreshed after 60 s.
 * When the provider fails, the last cached value is returned flagged stale.
 * When nothing is known, the id is simply absent: callers must show "price unavailable".
 */
@Injectable()
export class PriceService {
  private readonly log = new Logger("Prices");
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    @Inject(MARKET_PROVIDER) private readonly provider: MarketDataProvider | null,
  ) {}

  get configured() {
    return this.provider !== null;
  }

  async getPrices(ids: string[], currency: Currency): Promise<Map<string, PriceResult>> {
    const unique = [...new Set(ids)].filter(Boolean);
    const result = new Map<string, PriceResult>();
    if (!unique.length) return result;
    const cached = await this.prisma.assetPrice.findMany({ where: { priceSourceId: { in: unique }, currency } });
    const now = Date.now();
    const due = unique.filter((id) => {
      const c = cached.find((r) => r.priceSourceId === id);
      return !c || now - c.fetchedAt.getTime() > REFRESH_AFTER_MS;
    });

    if (due.length && this.provider) {
      try {
        const fresh = await this.provider.getPrices(due, currency);
        for (const [id, q] of fresh) {
          await this.prisma.assetPrice.upsert({
            where: { priceSourceId_currency: { priceSourceId: id, currency } },
            create: { priceSourceId: id, currency, price: q.price.toFixed(), change24hPct: q.change24hPct?.toFixed() ?? null, source: this.provider.name, asOf: q.asOf },
            update: { price: q.price.toFixed(), change24hPct: q.change24hPct?.toFixed() ?? null, source: this.provider.name, asOf: q.asOf, fetchedAt: new Date() },
          });
        }
      } catch (err) {
        this.log.warn({ err }, "Market data provider failed; serving cached prices");
      }
    }

    const rows = await this.prisma.assetPrice.findMany({ where: { priceSourceId: { in: unique }, currency } });
    for (const r of rows) {
      result.set(r.priceSourceId, {
        priceSourceId: r.priceSourceId,
        currency,
        price: r.price.toFixed(),
        change24hPct: r.change24hPct?.toFixed() ?? null,
        source: r.source,
        asOf: r.asOf,
        stale: now - r.asOf.getTime() > this.env.PRICE_STALE_SECONDS * 1000,
      });
    }
    return result;
  }
}

export type MarketList =
  | { available: true; currency: Currency; source: string; asOf: Date; stale: boolean; coins: (MarketRow & { categories: MarketCategory[] })[] }
  | { available: false; currency: Currency; reason: "PROVIDER_NOT_CONFIGURED" | "PRICE_UNAVAILABLE"; coins: [] };

const MARKET_TTL_MS = 60_000;
const MARKET_RETRY_MS = 15_000;
const MARKET_MAX_STALE_MS = 60 * 60_000;
const PROFILE_TTL_MS = 30 * 60_000;
const CHART_TTL_MS: Record<ChartRange, number> = { "1H": 2 * 60_000, "1D": 5 * 60_000, "1W": 15 * 60_000, "1M": 30 * 60_000, "1Y": 60 * 60_000 };

type Reason = "PROVIDER_NOT_CONFIGURED" | "PRICE_UNAVAILABLE";
type Read<T> = { ok: true; value: T; asOf: Date; stale: boolean } | { ok: false; reason: Reason };

/**
 * Market list, coin background and price history, cached in memory so any number of users costs the
 * provider one call per item and period. Display only: balances, valuations and transfers never read
 * this cache. When the provider fails, a copy up to an hour past its period is served flagged stale.
 */
@Injectable()
export class MarketService {
  private readonly log = new Logger("Markets");
  private readonly cache = new Map<string, { at: number; value: unknown }>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly failedAt = new Map<string, number>();

  constructor(@Inject(MARKET_PROVIDER) private readonly provider: MarketDataProvider | null) {}

  async list(currency: Currency): Promise<MarketList> {
    const provider = this.provider;
    const read = await this.read(`list:${currency}`, MARKET_TTL_MS, provider?.getMarkets && (() => provider.getMarkets!(Object.keys(MARKET_CATALOGUE), currency)));
    if (!read.ok) return { available: false, currency, reason: read.reason, coins: [] };
    return {
      available: true,
      currency,
      source: provider!.name,
      asOf: read.asOf,
      stale: read.stale,
      coins: read.value.map((c) => ({ ...c, categories: MARKET_CATALOGUE[c.id] ?? [] })),
    };
  }

  async profile(id: string, currency: Currency) {
    const provider = this.provider;
    const read = await this.read(`profile:${id}:${currency}`, PROFILE_TTL_MS, provider?.getProfile && (() => provider.getProfile!(id, currency)));
    return read.ok ? { available: true as const, ...read.value } : { available: false as const, id, reason: read.reason };
  }

  async chart(id: string, currency: Currency, range: ChartRange) {
    const provider = this.provider;
    const read = await this.read(`chart:${id}:${currency}:${range}`, CHART_TTL_MS[range], provider?.getChart && (() => provider.getChart!(id, currency, range)));
    return read.ok
      ? { available: true as const, id, currency, range, asOf: read.asOf, stale: read.stale, points: read.value }
      : { available: false as const, id, currency, range, reason: read.reason, points: [] as ChartPoint[] };
  }

  private async read<T>(key: string, ttlMs: number, load: (() => Promise<T>) | undefined): Promise<Read<T>> {
    if (!load) return { ok: false, reason: "PROVIDER_NOT_CONFIGURED" };
    const age = () => Date.now() - (this.cache.get(key)?.at ?? -Infinity);
    if (age() >= ttlMs && Date.now() - (this.failedAt.get(key) ?? -Infinity) >= MARKET_RETRY_MS) await this.refresh(key, load);
    const hit = this.cache.get(key);
    if (!hit || age() > ttlMs + MARKET_MAX_STALE_MS) return { ok: false, reason: "PRICE_UNAVAILABLE" };
    return { ok: true, value: hit.value as T, asOf: new Date(hit.at), stale: age() >= ttlMs };
  }

  /** One provider call at a time per item; callers that arrive meanwhile share it. */
  private refresh(key: string, load: () => Promise<unknown>) {
    let pending = this.loading.get(key);
    if (!pending) {
      pending = load()
        .then((value) => {
          this.cache.set(key, { at: Date.now(), value });
        })
        .catch((err: unknown) => {
          this.failedAt.set(key, Date.now());
          this.log.warn({ err, key }, "Market data refresh failed");
        })
        .finally(() => this.loading.delete(key));
      this.loading.set(key, pending);
    }
    return pending;
  }
}

const CurrencyQuery = z.object({ currency: z.enum(CURRENCIES).default("USD") });
const ChartQuery = CurrencyQuery.extend({ range: z.enum(CHART_RANGES).default("1D") });
const AssetsQuery = z.object({ networkId: z.string().max(40).optional() });

@ApiTags("assets")
@Controller("assets")
class AssetsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prices: PriceService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: "Supported asset registry" })
  @ApiZQuery(AssetsQuery)
  async list(@ZQuery(AssetsQuery) q: z.infer<typeof AssetsQuery>) {
    const rows = await this.prisma.supportedAsset.findMany({
      where: { enabled: true, ...(q.networkId ? { networkId: q.networkId } : {}) },
      orderBy: [{ networkId: "asc" }, { kind: "asc" }, { symbol: "asc" }],
    });
    return rows.map(presentAsset);
  }

  @Public()
  @Get(":id/price")
  @ApiOperation({ summary: "Market price with source and timestamp. Testnet assets have no market price." })
  @ApiZQuery(CurrencyQuery)
  async price(@Param("id") id: string, @ZQuery(CurrencyQuery) q: z.infer<typeof CurrencyQuery>) {
    if (!z.uuid().safeParse(id).success) throw notFound("Asset");
    const asset = await this.prisma.supportedAsset.findUnique({ where: { id } });
    if (!asset) throw notFound("Asset");
    if (!asset.priceSourceId) return { assetId: id, available: false, reason: "NO_MARKET_PRICE", detail: "Testnet and unlisted assets have no market value." };
    if (!this.prices.configured && !(await this.prisma.assetPrice.count({ where: { priceSourceId: asset.priceSourceId } })))
      return { assetId: id, available: false, reason: "PROVIDER_NOT_CONFIGURED", detail: "No market-data provider is configured." };
    const p = (await this.prices.getPrices([asset.priceSourceId], q.currency)).get(asset.priceSourceId);
    if (!p) return { assetId: id, available: false, reason: "PRICE_UNAVAILABLE", detail: "The provider returned no price for this asset." };
    return { assetId: id, available: true, ...p };
  }
}

@ApiTags("market")
@Controller("market")
class MarketController {
  constructor(private readonly markets: MarketService) {}

  @Public()
  @Get("coins")
  @ApiOperation({ summary: "Live market list (display only). Reports available: false when there is no data to show." })
  @ApiZQuery(CurrencyQuery)
  coins(@ZQuery(CurrencyQuery) q: z.infer<typeof CurrencyQuery>) {
    return this.markets.list(q.currency);
  }

  @Public()
  @Get("coins/:id")
  @ApiOperation({ summary: "Background on a listed coin (display only)" })
  @ApiZQuery(CurrencyQuery)
  coin(@Param("id") id: string, @ZQuery(CurrencyQuery) q: z.infer<typeof CurrencyQuery>) {
    if (!isListed(id)) throw notFound("Coin");
    return this.markets.profile(id, q.currency);
  }

  @Public()
  @Get("coins/:id/chart")
  @ApiOperation({ summary: "Price history of a listed coin (display only)" })
  @ApiZQuery(ChartQuery)
  chart(@Param("id") id: string, @ZQuery(ChartQuery) q: z.infer<typeof ChartQuery>) {
    if (!isListed(id)) throw notFound("Coin");
    return this.markets.chart(id, q.currency, q.range);
  }
}

@Global()
@Module({
  controllers: [AssetsController, MarketController],
  providers: [
    {
      provide: MARKET_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env): MarketDataProvider | null =>
        env.MARKET_DATA_PROVIDER === "coingecko" && env.MARKET_DATA_API_KEY ? new CoinGeckoProvider(env.MARKET_DATA_API_KEY, env.MARKET_DATA_PLAN) : null,
    },
    PriceService,
    MarketService,
  ],
  exports: [PriceService, MARKET_PROVIDER],
})
export class MarketModule {}
