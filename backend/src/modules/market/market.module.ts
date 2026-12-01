import { Controller, Get, Global, Inject, Injectable, Logger, Module, Param } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import { Decimal } from "../../common/amounts.js";
import { notFound } from "../../common/errors.js";
import { Public } from "../../common/http.js";
import { ApiZQuery, ZQuery } from "../../common/zod.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { presentAsset } from "../chains/chains.module.js";

export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "AED", "SGD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export interface ProviderQuote {
  price: Decimal;
  change24hPct: Decimal | null;
  asOf: Date;
}

/** Market-data provider contract (swap CoinGecko for another vendor without touching callers). */
export interface MarketDataProvider {
  readonly name: string;
  getPrices(ids: string[], currency: Currency): Promise<Map<string, ProviderQuote>>;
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

export class CoinGeckoProvider implements MarketDataProvider {
  readonly name = "coingecko";
  constructor(
    private readonly apiKey: string,
    private readonly plan: "demo" | "pro",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async getPrices(ids: string[], currency: Currency) {
    const out = new Map<string, ProviderQuote>();
    if (!ids.length) return out;
    const base = this.plan === "pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
    const vs = currency.toLowerCase();
    const url = `${base}/simple/price?ids=${encodeURIComponent(ids.join(","))}&vs_currencies=${vs}&include_last_updated_at=true&include_24hr_change=true`;
    const res = await this.fetchImpl(url, {
      headers: { [this.plan === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: this.apiKey, accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`CoinGecko responded ${res.status}`);
    const body = parseJsonExact(await res.text()) as Record<string, Record<string, unknown>>;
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
        this.log.warn({ err: (err as Error).message }, "Market data provider failed; serving cached prices");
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

const CurrencyQuery = z.object({ currency: z.enum(CURRENCIES).default("USD") });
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

@Global()
@Module({
  controllers: [AssetsController],
  providers: [
    {
      provide: MARKET_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env): MarketDataProvider | null =>
        env.MARKET_DATA_PROVIDER === "coingecko" && env.MARKET_DATA_API_KEY ? new CoinGeckoProvider(env.MARKET_DATA_API_KEY, env.MARKET_DATA_PLAN) : null,
    },
    PriceService,
  ],
  exports: [PriceService],
})
export class MarketModule {}
