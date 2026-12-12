import { Inject, Injectable, Logger } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { Decimal } from "../../common/amounts.js";
import { CURRENCIES, type Currency } from "../../common/currencies.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { MARKET_PROVIDER, type MarketDataProvider } from "./market.module.js";

/** A rate with its provenance: 1 unit of `from` = `rate` units of `to`. */
export interface FxQuote {
  from: Currency;
  to: Currency;
  rate: Decimal;
  source: string;
  asOf: Date;
  stale: boolean;
}

export type FxUnavailableReason = "PROVIDER_NOT_CONFIGURED" | "RATE_UNAVAILABLE";

const REFRESH_AFTER_MS = 10 * 60_000;
/** After a failed refresh, wait this long before asking the provider again */
const RETRY_AFTER_MS = 30_000;
const BASE: Currency = "USD";

/**
 * Fiat exchange rates. Every rate comes from the market-data provider and is cached in
 * exchange_rates (base USD) with the provider name and time. When the provider fails, the cached
 * rate is served flagged stale once it is older than FX_STALE_SECONDS. When no rate is known for a
 * currency, conversion returns null: callers show "rate unavailable". There are no built-in or
 * fallback rates.
 */
@Injectable()
export class FxService {
  private readonly log = new Logger("Fx");
  private refreshing: Promise<void> | null = null;
  private lastFailureAt = -Infinity;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    @Inject(MARKET_PROVIDER) private readonly provider: MarketDataProvider | null,
  ) {}

  get configured() {
    return !!this.provider?.getFiatRates;
  }

  /** USD → each supported currency, refreshed from the provider when older than 10 minutes. */
  async usdRates(): Promise<Map<Currency, FxQuote>> {
    let rows = await this.prisma.exchangeRate.findMany({ where: { base: BASE } });
    const newest = rows.length ? Math.max(...rows.map((r) => r.fetchedAt.getTime())) : -Infinity;
    // Currencies the provider doesn't publish stay missing until the next scheduled refresh.
    if (this.configured && Date.now() - newest > REFRESH_AFTER_MS && Date.now() - this.lastFailureAt > RETRY_AFTER_MS) {
      await this.refresh();
      rows = await this.prisma.exchangeRate.findMany({ where: { base: BASE } });
    }
    const now = Date.now();
    const out = new Map<Currency, FxQuote>();
    out.set(BASE, { from: BASE, to: BASE, rate: new Decimal(1), source: "identity", asOf: new Date(now), stale: false });
    for (const r of rows) {
      if (!(CURRENCIES as readonly string[]).includes(r.quote)) continue;
      out.set(r.quote as Currency, {
        from: BASE,
        to: r.quote as Currency,
        rate: new Decimal(r.rate.toFixed()),
        source: r.source,
        asOf: r.asOf,
        stale: now - r.asOf.getTime() > this.env.FX_STALE_SECONDS * 1000,
      });
    }
    return out;
  }

  /** from → to, crossed through USD. null when either leg has no rate. */
  async quote(from: Currency, to: Currency, table?: Map<Currency, FxQuote>): Promise<FxQuote | null> {
    if (from === to) return { from, to, rate: new Decimal(1), source: "identity", asOf: new Date(), stale: false };
    const usd = table ?? (await this.usdRates());
    const a = usd.get(from);
    const b = usd.get(to);
    if (!a || !b || a.rate.lte(0)) return null;
    const legs = [a, b].filter((q) => q.source !== "identity");
    return {
      from,
      to,
      rate: b.rate.div(a.rate),
      source: [...new Set(legs.map((q) => q.source))].join("+") || "identity",
      asOf: new Date(Math.min(...legs.map((q) => q.asOf.getTime()))),
      stale: legs.some((q) => q.stale),
    };
  }

  /** Converts an exact amount. The original amount is never changed; the caller keeps both. */
  async convert(amount: Decimal.Value, from: Currency, to: Currency, table?: Map<Currency, FxQuote>) {
    const q = await this.quote(from, to, table);
    return q ? { value: new Decimal(amount).mul(q.rate), quote: q } : null;
  }

  unavailableReason(): FxUnavailableReason {
    return this.configured ? "RATE_UNAVAILABLE" : "PROVIDER_NOT_CONFIGURED";
  }

  /** One provider call at a time; callers that arrive meanwhile wait for it. */
  private refresh() {
    this.refreshing ??= this.load().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async load() {
    const provider = this.provider!;
    try {
      const { usdRates, asOf } = await provider.getFiatRates!();
      for (const code of CURRENCIES) {
        if (code === BASE) continue;
        const rate = usdRates.get(code);
        if (!rate || !rate.isFinite() || rate.lte(0)) continue;
        await this.prisma.exchangeRate.upsert({
          where: { base_quote: { base: BASE, quote: code } },
          create: { base: BASE, quote: code, rate: rate.toFixed(), source: provider.name, asOf },
          update: { rate: rate.toFixed(), source: provider.name, asOf, fetchedAt: new Date() },
        });
      }
    } catch (err) {
      this.lastFailureAt = Date.now();
      this.log.warn({ err }, "Exchange-rate refresh failed; serving cached rates");
    }
  }
}
