import { Controller, Get, Inject, Injectable, Module, type OnModuleInit } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import { JobsService } from "../../infra/jobs.service.js";
import { Decimal, fiatValue, fromBaseUnits, money } from "../../common/amounts.js";
import { CurrentUser, type AuthUser } from "../../common/http.js";
import { ApiZQuery, ZQuery } from "../../common/zod.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { CURRENCIES, PriceService, type Currency } from "../market/market.module.js";
import { marketIdFor } from "../market/market-catalog.js";

const BALANCE_STALE_MS = 10 * 60_000;
const RANGE_DAYS = { "1W": 7, "1M": 30, "3M": 90, "1Y": 365, ALL: 3650 } as const;

const CurrencyQuery = z.object({ currency: z.enum(CURRENCIES).default("USD") });
const HistoryQuery = CurrencyQuery.extend({ range: z.enum(["1W", "1M", "3M", "1Y", "ALL"]).default("1M") });

/**
 * Portfolio valuation = on-chain balances (last read, with block + time)
 *                     × market prices (with provider + timestamp).
 * Balance data and price data stay separate and both carry provenance.
 * Nothing is estimated to fill gaps: unpriced holdings are listed with a reason
 * and the total is flagged partial. History comes only from recorded snapshots.
 */
@Injectable()
export class PortfolioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prices: PriceService,
  ) {}

  async summary(userId: string, currency: Currency) {
    const rows = await this.prisma.walletAsset.findMany({
      where: { hidden: false, account: { wallet: { userId, deletedAt: null } } },
      include: { asset: { include: { network: true } }, account: { include: { wallet: true } } },
    });
    const priceIds = rows.map((r) => r.asset.priceSourceId).filter((x): x is string => !!x);
    const priced = await this.prices.getPrices(priceIds, currency);
    const now = Date.now();

    let total = new Decimal(0);
    let change = new Decimal(0);
    let partial = false;
    const holdings = rows.map((r) => {
      const balance = r.balanceBase === null ? null : BigInt(r.balanceBase.toFixed());
      const p = r.asset.priceSourceId ? priced.get(r.asset.priceSourceId) : undefined;
      let value: Decimal | null = null;
      let reason: string | null = null;
      if (balance === null) reason = "BALANCE_NOT_LOADED";
      else if (!r.asset.priceSourceId) reason = r.asset.network.isTestnet ? "TESTNET_NO_MARKET_VALUE" : "NO_PRICE_SOURCE";
      else if (!p) reason = this.prices.configured ? "PRICE_UNAVAILABLE" : "PROVIDER_NOT_CONFIGURED";
      else value = fiatValue(balance, r.asset.decimals, p.price);
      if (value) {
        total = total.add(value);
        if (p?.change24hPct) change = change.add(value.sub(value.div(new Decimal(1).add(new Decimal(p.change24hPct).div(100)))));
      } else if (balance !== null && balance > 0n) partial = true;
      return {
        walletId: r.account.walletId,
        accountId: r.accountId,
        assetId: r.assetId,
        symbol: r.asset.symbol,
        marketId: marketIdFor(r.asset),
        networkId: r.asset.networkId,
        isTestnet: r.asset.network.isTestnet,
        balance:
          balance === null
            ? null
            : { base: balance.toString(), formatted: fromBaseUnits(balance, r.asset.decimals), atBlock: r.balanceBlock?.toString() ?? null, fetchedAt: r.balanceFetchedAt, stale: !r.balanceFetchedAt || now - r.balanceFetchedAt.getTime() > BALANCE_STALE_MS },
        price: p ? { value: p.price, change24hPct: p.change24hPct, source: p.source, asOf: p.asOf, stale: p.stale } : null,
        value: value ? money(value) : null,
        valueUnavailableReason: reason,
      };
    });
    const before = total.sub(change);
    return {
      currency,
      total: money(total),
      partial,
      change24h: { value: money(change), pct: before.gt(0) ? money(change.div(before).mul(100), 2) : null, basis: "provider 24h price change on currently held balances" },
      pnl: { value: null, reason: "COST_BASIS_NOT_TRACKED", detail: "Profit and loss needs acquisition prices, which PAYZEN doesn't record yet." },
      holdings,
      generatedAt: new Date(),
    };
  }

  async allocation(userId: string, currency: Currency) {
    const s = await this.summary(userId, currency);
    const bySymbol = new Map<string, Decimal>();
    for (const h of s.holdings) if (h.value) bySymbol.set(h.symbol, (bySymbol.get(h.symbol) ?? new Decimal(0)).add(h.value));
    const total = new Decimal(s.total);
    return {
      currency,
      total: s.total,
      partial: s.partial,
      slices: [...bySymbol.entries()]
        .sort((a, b) => b[1].cmp(a[1]))
        .map(([symbol, v]) => ({ symbol, value: money(v), pct: total.gt(0) ? money(v.div(total).mul(100), 2) : "0.00" })),
      excluded: s.holdings.filter((h) => !h.value && h.balance && h.balance.base !== "0").map((h) => ({ symbol: h.symbol, networkId: h.networkId, reason: h.valueUnavailableReason })),
    };
  }

  async history(userId: string, currency: Currency, range: keyof typeof RANGE_DAYS) {
    const since = new Date(Date.now() - RANGE_DAYS[range] * 86_400_000);
    const points = await this.prisma.portfolioSnapshot.findMany({ where: { userId, currency, takenAt: { gte: since } }, orderBy: { takenAt: "asc" } });
    return {
      currency,
      range,
      available: points.length >= 2,
      reason: points.length >= 2 ? null : "INSUFFICIENT_HISTORY",
      detail: "History is built from daily snapshots recorded since you joined. Earlier performance is not reconstructed.",
      points: points.map((p) => ({ t: p.takenAt, value: money(new Decimal(p.totalValue.toFixed())), partial: p.partial })),
    };
  }

  /** Records today's snapshot (UTC day) from the latest known balances and prices. */
  async snapshot(userId: string, currency: Currency = "USD") {
    const s = await this.summary(userId, currency);
    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    await this.prisma.portfolioSnapshot.upsert({
      where: { userId_currency_takenAt: { userId, currency, takenAt: day } },
      create: { userId, currency, takenAt: day, totalValue: s.total, partial: s.partial, breakdown: s.holdings.map((h) => ({ symbol: h.symbol, networkId: h.networkId, value: h.value })) as Prisma.InputJsonValue },
      update: { totalValue: s.total, partial: s.partial, breakdown: s.holdings.map((h) => ({ symbol: h.symbol, networkId: h.networkId, value: h.value })) as Prisma.InputJsonValue },
    });
  }
}

@Injectable()
class PortfolioJobs implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly portfolio: PortfolioService,
    private readonly scheduler: SchedulerRegistry,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}
  onModuleInit() {
    if (!this.env.JOBS_ENABLED) return;
    this.jobs.register("portfolio-snapshots");
    const run = async () => {
      const users = await this.prisma.user.findMany({ where: { status: "ACTIVE", wallets: { some: { deletedAt: null } } }, select: { id: true, settings: { select: { currency: true } } } });
      for (const u of users) await this.portfolio.snapshot(u.id, (u.settings?.currency as Currency) ?? "USD");
    };
    this.scheduler.addInterval("portfolio-snapshots", setInterval(() => void this.jobs.run("portfolio-snapshots", run), 60 * 60_000));
  }
}

@ApiTags("portfolio")
@ApiCookieAuth()
@Controller("portfolio")
class PortfolioController {
  constructor(private readonly portfolio: PortfolioService) {}

  @Get("summary")
  @ApiOperation({ summary: "Total value from on-chain balances × market prices, with provenance and gaps reported" })
  @ApiZQuery(CurrencyQuery)
  summary(@CurrentUser() user: AuthUser, @ZQuery(CurrencyQuery) q: z.infer<typeof CurrencyQuery>) {
    return this.portfolio.summary(user.id, q.currency);
  }

  @Get("allocation")
  @ApiZQuery(CurrencyQuery)
  allocation(@CurrentUser() user: AuthUser, @ZQuery(CurrencyQuery) q: z.infer<typeof CurrencyQuery>) {
    return this.portfolio.allocation(user.id, q.currency);
  }

  @Get("history")
  @ApiOperation({ summary: "Recorded daily snapshots only (no back-filled or simulated history)" })
  @ApiZQuery(HistoryQuery)
  history(@CurrentUser() user: AuthUser, @ZQuery(HistoryQuery) q: z.infer<typeof HistoryQuery>) {
    return this.portfolio.history(user.id, q.currency, q.range);
  }
}

@Module({ controllers: [PortfolioController], providers: [PortfolioService, PortfolioJobs], exports: [PortfolioService] })
export class PortfolioModule {}
