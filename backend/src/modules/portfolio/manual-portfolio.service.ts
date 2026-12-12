import { Injectable } from "@nestjs/common";
import { Decimal, money } from "../../common/amounts.js";
import { currencyDecimals, isCurrency, type Currency } from "../../common/currencies.js";
import { conflict, ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { AuditService } from "../../infra/audit.service.js";
import { BackgroundTasks } from "../../infra/background-tasks.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { ManualHolding, PortfolioEntry, Prisma } from "../../generated/prisma/client.js";
import { FxService, type FxQuote } from "../market/fx.service.js";
import { COIN_FACTS, isListed } from "../market/market-catalog.js";
import { PriceService, type PriceResult } from "../market/market.module.js";
import { FIAT_ENTRY_TYPES, LedgerError, replay, unrealized, type EntryType, type Position } from "./ledger.js";
import { PortfolioService } from "./portfolio.module.js";

export const MAX_HOLDINGS = 200;
export const MAX_ENTRIES_PER_HOLDING = 2000;
export const HISTORY_RANGES = ["24H", "7D", "1M", "3M", "6M", "1Y", "ALL"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];
const RANGE_HOURS: Record<HistoryRange, number> = { "24H": 24, "7D": 168, "1M": 720, "3M": 2160, "6M": 4320, "1Y": 8760, ALL: 87600 };

export interface NewHolding {
  kind: "CRYPTO" | "FIAT";
  /** CRYPTO: catalogue id for a priced coin, or null with symbol + name for a custom asset */
  marketId?: string | null;
  symbol?: string;
  name?: string;
  /** FIAT: the cash currency */
  currency?: string;
  network?: string | null;
  quantity: string;
  averagePrice?: string | null;
  costCurrency?: string;
  acquiredAt?: Date | null;
  notes?: string | null;
}

export interface NewEntry {
  type: EntryType;
  quantity: string;
  unitPrice?: string | null;
  fee?: string | null;
  occurredAt: Date;
  note?: string | null;
}

type HoldingWithEntries = ManualHolding & { entries: PortfolioEntry[] };

const active = (e: PortfolioEntry) => !e.supersededById && !e.voidedAt;

/**
 * "My Portfolio": holdings the user tracks by hand, next to the on-chain balances of their
 * connected wallets. Manual entries never touch a wallet and are always labelled as manual.
 *
 * Financial history is append-only: an entry is never edited or deleted. A correction records a
 * new entry and links the old one to it (superseded); a void marks it with a reason. Both stay in
 * the activity log, and a database trigger refuses any other change to a recorded entry.
 */
@Injectable()
export class ManualPortfolioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prices: PriceService,
    private readonly fx: FxService,
    private readonly wallets: PortfolioService,
    private readonly audit: AuditService,
    private readonly background: BackgroundTasks,
  ) {}

  catalogue() {
    return Object.entries(COIN_FACTS).map(([marketId, f]) => ({ marketId, symbol: f.symbol, name: f.name }));
  }

  // ---------------------------------------------------------------- holdings

  async createHolding(userId: string, input: NewHolding, displayCurrency: Currency, client: ClientInfo) {
    const count = await this.prisma.manualHolding.count({ where: { userId, archivedAt: null } });
    if (count >= MAX_HOLDINGS) throw conflict(ErrorCode.CONFLICT, `You can track up to ${MAX_HOLDINGS} manual holdings`);

    let symbol: string;
    let name: string;
    let marketId: string | null = null;
    let costCurrency: Currency;
    if (input.kind === "FIAT") {
      if (!input.currency || !isCurrency(input.currency)) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Choose a supported currency");
      symbol = input.currency;
      name = input.name?.trim() || `${input.currency} cash`;
      costCurrency = input.currency;
      checkFiatPrecision(input.quantity, input.currency);
      if (input.averagePrice) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Cash holdings have no purchase price");
    } else {
      if (input.marketId) {
        if (!isListed(input.marketId)) throw unprocessable(ErrorCode.UNSUPPORTED_ASSET, "That asset isn't in the PAYZEN catalogue");
        marketId = input.marketId;
        symbol = COIN_FACTS[input.marketId]!.symbol;
        name = COIN_FACTS[input.marketId]!.name;
      } else {
        if (!input.symbol || !input.name) throw unprocessable(ErrorCode.VALIDATION_FAILED, "A custom asset needs a symbol and a name");
        symbol = input.symbol.toUpperCase();
        name = input.name;
      }
      const cc = input.costCurrency ?? displayCurrency;
      if (!isCurrency(cc)) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Unsupported cost currency");
      costCurrency = cc;
    }

    const opening: NewEntry = {
      // A price makes it a purchase; without one it's an opening balance of unknown cost.
      type: input.kind === "CRYPTO" && input.averagePrice ? "BUY" : "DEPOSIT",
      quantity: input.quantity,
      unitPrice: input.kind === "CRYPTO" ? (input.averagePrice ?? null) : null,
      occurredAt: input.acquiredAt ?? new Date(),
      note: "Opening balance",
    };
    this.validate([opening]);

    const holding = await this.prisma.$transaction(async (tx) => {
      const h = await tx.manualHolding.create({
        data: { userId, kind: input.kind, symbol, name, marketId, network: input.network ?? null, costCurrency, notes: input.notes ?? null },
      });
      await tx.portfolioEntry.create({ data: entryData(userId, h.id, opening) });
      await this.audit.record({ actorUserId: userId, action: "portfolio.holding.create", targetType: "manual_holding", targetId: h.id, metadata: { kind: input.kind, symbol }, client }, tx);
      return h;
    });
    this.recordPointLater(userId, displayCurrency);
    return this.holding(userId, holding.id);
  }

  async listHoldings(userId: string, includeArchived = false) {
    const rows = await this.prisma.manualHolding.findMany({
      where: { userId, ...(includeArchived ? {} : { archivedAt: null }) },
      include: { entries: true },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((h) => presentHolding(h, safeReplay(h)));
  }

  async holding(userId: string, id: string) {
    const h = await this.owned(userId, id);
    return { ...presentHolding(h, safeReplay(h)), entries: h.entries.sort(byTime).map(presentEntry) };
  }

  /** Name, network label and notes only: quantities change through entries. */
  async updateHolding(userId: string, id: string, patch: { name?: string; network?: string | null; notes?: string | null }, client: ClientInfo) {
    await this.owned(userId, id);
    await this.prisma.manualHolding.update({ where: { id }, data: patch });
    await this.audit.record({ actorUserId: userId, action: "portfolio.holding.update", targetType: "manual_holding", targetId: id, metadata: { fields: Object.keys(patch) }, client });
    return this.holding(userId, id);
  }

  /** Hides the holding. Its entries are kept (they are the record of what was tracked). */
  async archiveHolding(userId: string, id: string, displayCurrency: Currency, client: ClientInfo) {
    const h = await this.owned(userId, id);
    if (!h.archivedAt) await this.prisma.manualHolding.update({ where: { id }, data: { archivedAt: new Date() } });
    await this.audit.record({ actorUserId: userId, action: "portfolio.holding.archive", targetType: "manual_holding", targetId: id, client });
    this.recordPointLater(userId, displayCurrency);
    return { archived: true };
  }

  // ---------------------------------------------------------------- ledger

  async addEntry(userId: string, holdingId: string, input: NewEntry, displayCurrency: Currency, client: ClientInfo) {
    const entry = await this.withLockedHolding(userId, holdingId, async (tx, h) => {
      this.checkEntryFor(h, input);
      if (h.entries.length >= MAX_ENTRIES_PER_HOLDING) throw conflict(ErrorCode.CONFLICT, "This holding has reached its entry limit");
      this.validate([...h.entries.filter(active).map(asLedger), { ...input, id: "new" }]);
      const e = await tx.portfolioEntry.create({ data: entryData(userId, holdingId, input) });
      await this.audit.record({ actorUserId: userId, action: "portfolio.entry.create", targetType: "portfolio_entry", targetId: e.id, metadata: { holdingId, type: input.type }, client }, tx);
      return e;
    });
    this.recordPointLater(userId, displayCurrency);
    return presentEntry(entry);
  }

  /** Replaces an entry with a corrected one. The original stays, marked as superseded. */
  async correctEntry(userId: string, entryId: string, input: NewEntry, displayCurrency: Currency, client: ClientInfo) {
    const original = await this.prisma.portfolioEntry.findFirst({ where: { id: entryId, userId } });
    if (!original) throw notFound("Entry");
    const replacement = await this.withLockedHolding(userId, original.holdingId, async (tx, h) => {
      const current = h.entries.find((e) => e.id === entryId)!;
      if (!active(current)) throw conflict(ErrorCode.CONFLICT, "This entry was already corrected or voided");
      this.checkEntryFor(h, input);
      this.validate([...h.entries.filter((e) => active(e) && e.id !== entryId).map(asLedger), { ...input, id: "correction" }]);
      const e = await tx.portfolioEntry.create({ data: entryData(userId, h.id, input) });
      await tx.portfolioEntry.update({ where: { id: entryId }, data: { supersededById: e.id } });
      await this.audit.record({ actorUserId: userId, action: "portfolio.entry.correct", targetType: "portfolio_entry", targetId: entryId, metadata: { replacement: e.id }, client }, tx);
      return e;
    });
    this.recordPointLater(userId, displayCurrency);
    return presentEntry(replacement);
  }

  /** Withdraws an entry from the calculations. It stays in the log with the reason. */
  async voidEntry(userId: string, entryId: string, reason: string, displayCurrency: Currency, client: ClientInfo) {
    const original = await this.prisma.portfolioEntry.findFirst({ where: { id: entryId, userId } });
    if (!original) throw notFound("Entry");
    const voided = await this.withLockedHolding(userId, original.holdingId, async (tx, h) => {
      const current = h.entries.find((e) => e.id === entryId)!;
      if (!active(current)) throw conflict(ErrorCode.CONFLICT, "This entry was already corrected or voided");
      this.validate(h.entries.filter((e) => active(e) && e.id !== entryId).map(asLedger));
      const e = await tx.portfolioEntry.update({ where: { id: entryId }, data: { voidedAt: new Date(), voidReason: reason } });
      await this.audit.record({ actorUserId: userId, action: "portfolio.entry.void", targetType: "portfolio_entry", targetId: entryId, client }, tx);
      return e;
    });
    this.recordPointLater(userId, displayCurrency);
    return presentEntry(voided);
  }

  /** Every entry, newest first, including corrected and voided ones (the audit trail). */
  async activity(userId: string, limit = 50) {
    const rows = await this.prisma.portfolioEntry.findMany({
      where: { userId },
      include: { holding: { select: { symbol: true, name: true, kind: true, costCurrency: true } } },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
      take: limit,
    });
    return rows.map((e) => ({ ...presentEntry(e), holding: { id: e.holdingId, symbol: e.holding.symbol, name: e.holding.name, kind: e.holding.kind, costCurrency: e.holding.costCurrency } }));
  }

  // ---------------------------------------------------------------- valuation

  /**
   * Manual holdings and connected-wallet balances valued in `currency`, each with provenance.
   * Crypto is priced by the market provider in the display currency; cash is converted with the
   * provider's exchange rate. Profit and loss is computed per holding in its cost currency and
   * converted to the display currency at today's rate for the totals. Anything that can't be valued
   * is listed with a reason and the totals say they are partial.
   */
  async overview(userId: string, currency: Currency) {
    const [holdings, onChain, fxTable] = await Promise.all([
      this.prisma.manualHolding.findMany({ where: { userId, archivedAt: null }, include: { entries: true }, orderBy: { createdAt: "asc" } }),
      this.wallets.summary(userId, currency),
      this.fx.usdRates(),
    ]);

    const ids = [...new Set(holdings.map((h) => h.marketId).filter((x): x is string => !!x))];
    const costCurrencies = [...new Set(holdings.filter((h) => h.kind === "CRYPTO" && h.costCurrency !== currency).map((h) => h.costCurrency as Currency))];
    const [displayPrices, ...costPrices] = await Promise.all([this.prices.getPrices(ids, currency), ...costCurrencies.map((c) => this.prices.getPrices(ids, c))]);
    const priceIn = (c: string, id: string): PriceResult | undefined => (c === currency ? displayPrices.get(id) : costPrices[costCurrencies.indexOf(c as Currency)]?.get(id));

    let manualTotal = new Decimal(0);
    let manualPartial = false;
    let invested = new Decimal(0);
    let unrealizedTotal = new Decimal(0);
    let unrealizedCost = new Decimal(0);
    let realizedTotal = new Decimal(0);
    // Each total says separately whether something is missing from it.
    let investedComplete = true;
    let unrealizedComplete = true;
    let realizedComplete = true;
    let change24h = new Decimal(0);

    const manual = await Promise.all(
      holdings.map(async (h) => {
        const pos = safeReplay(h);
        const base = presentHolding(h, pos);
        let value: Decimal | null = null;
        let reason: string | null = null;
        let price: PriceResult | undefined;
        let fx: FxQuote | null = null;
        let pnl: ReturnType<typeof unrealized> = null;
        let pnlDisplay: Decimal | null = null;

        if (!pos) reason = "LEDGER_INVALID";
        else if (h.kind === "FIAT") {
          fx = await this.fx.quote(h.costCurrency as Currency, currency, fxTable);
          if (fx) value = pos.quantity.mul(fx.rate);
          else reason = this.fx.unavailableReason();
        } else if (!h.marketId) reason = "NO_PRICE_SOURCE";
        else {
          price = displayPrices.get(h.marketId);
          if (price) value = pos.quantity.mul(price.price);
          else reason = this.prices.configured ? "PRICE_UNAVAILABLE" : "PROVIDER_NOT_CONFIGURED";
          const costPrice = priceIn(h.costCurrency, h.marketId);
          pnl = costPrice ? unrealized(pos, costPrice.price) : null;
          fx = h.costCurrency === currency ? null : await this.fx.quote(h.costCurrency as Currency, currency, fxTable);
        }

        if (value) {
          manualTotal = manualTotal.add(value);
          if (price?.change24hPct) change24h = change24h.add(value.sub(value.div(new Decimal(1).add(new Decimal(price.change24hPct).div(100)))));
        } else if (pos && pos.quantity.gt(0)) manualPartial = true;

        if (h.kind === "CRYPTO" && pos) {
          const toDisplay = h.costCurrency === currency ? new Decimal(1) : fx?.rate ?? null;
          if (toDisplay) {
            invested = invested.add(pos.invested.mul(toDisplay));
            if (!pos.basisComplete) investedComplete = false;
            if (pos.realizedComplete) realizedTotal = realizedTotal.add(pos.realizedPnl.mul(toDisplay));
            else realizedComplete = false;
            if (pnl) {
              pnlDisplay = pnl.pnl.mul(toDisplay);
              unrealizedTotal = unrealizedTotal.add(pnlDisplay);
              unrealizedCost = unrealizedCost.add(pos.costBasis.mul(toDisplay));
            } else if (pos.quantity.gt(0)) unrealizedComplete = false;
          } else {
            // No exchange rate into the display currency: nothing of this holding can be added.
            investedComplete = false;
            if (pos.quantity.gt(0)) unrealizedComplete = false;
            if (!pos.realizedComplete || !pos.realizedPnl.isZero()) realizedComplete = false;
          }
        }

        return {
          ...base,
          source: "manual" as const,
          verified: false,
          value: value ? money(value, currencyDecimals(currency)) : null,
          valueUnavailableReason: value ? null : reason,
          price: price ? { value: price.price, currency, change24hPct: price.change24hPct, source: price.source, asOf: price.asOf, stale: price.stale } : null,
          fx: fx ? { from: fx.from, to: fx.to, rate: fx.rate.toSignificantDigits(18).toFixed(), source: fx.source, asOf: fx.asOf, stale: fx.stale } : null,
          unrealizedPnl: pnl ? { value: money(pnl.pnl, currencyDecimals(h.costCurrency as Currency)), currency: h.costCurrency, pct: pnl.pct ? money(pnl.pct, 2) : null, displayValue: pnlDisplay ? money(pnlDisplay, currencyDecimals(currency)) : null } : null,
          change24hPct: price?.change24hPct ?? null,
        };
      }),
    );

    const onChainHoldings = onChain.holdings.map((h) => ({
      id: `${h.accountId}:${h.assetId}`,
      source: "on_chain" as const,
      verified: true,
      kind: "CRYPTO" as const,
      symbol: h.symbol,
      name: h.symbol,
      marketId: h.marketId,
      network: h.networkId,
      isTestnet: h.isTestnet,
      walletId: h.walletId,
      quantity: h.balance?.formatted ?? null,
      balance: h.balance,
      value: h.value,
      valueUnavailableReason: h.valueUnavailableReason,
      price: h.price ? { ...h.price, currency } : null,
      change24hPct: h.price?.change24hPct ?? null,
    }));

    const onChainTotal = new Decimal(onChain.total);
    const total = manualTotal.add(onChainTotal);
    const totalChange = change24h.add(new Decimal(onChain.change24h.value));
    const before = total.sub(totalChange);
    const dp = currencyDecimals(currency);

    const valued = [...manual, ...onChainHoldings].filter((h) => h.value !== null);
    const bySymbol = new Map<string, Decimal>();
    for (const h of valued) bySymbol.set(h.symbol, (bySymbol.get(h.symbol) ?? new Decimal(0)).add(h.value!));
    const allocation = [...bySymbol.entries()]
      .sort((a, b) => b[1].cmp(a[1]))
      .map(([symbol, v]) => ({ symbol, value: money(v, dp), pct: total.gt(0) ? money(v.div(total).mul(100), 2) : "0.00" }));

    // Performance: unrealized return where the cost basis is complete, otherwise the 24h move.
    const perf = manual
      .filter((h) => h.kind === "CRYPTO" && h.value)
      .map((h) => ({ id: h.id, symbol: h.symbol, name: h.name, basis: h.unrealizedPnl?.pct ? ("unrealized_pct" as const) : ("change_24h_pct" as const), pct: h.unrealizedPnl?.pct ?? h.change24hPct }))
      .concat(onChainHoldings.filter((h) => h.value && h.change24hPct).map((h) => ({ id: h.id, symbol: h.symbol, name: h.name, basis: "change_24h_pct" as const, pct: h.change24hPct })))
      .filter((p): p is typeof p & { pct: string } => p.pct !== null)
      .sort((a, b) => new Decimal(b.pct).cmp(a.pct));

    return {
      currency,
      generatedAt: new Date(),
      totals: {
        value: money(total, dp),
        partial: manualPartial || onChain.partial,
        manual: { value: money(manualTotal, dp), partial: manualPartial, count: manual.length },
        onChain: { value: money(onChainTotal, dp), partial: onChain.partial, count: onChainHoldings.length },
        invested: { value: money(invested, dp), complete: investedComplete, basis: "Priced purchases including fees, converted at today's exchange rate" },
        unrealizedPnl: {
          value: money(unrealizedTotal, dp),
          pct: unrealizedCost.gt(0) ? money(unrealizedTotal.div(unrealizedCost).mul(100), 2) : null,
          complete: unrealizedComplete,
          basis: "Average-cost method on manual holdings with a complete cost basis. Connected-wallet balances have no recorded cost.",
        },
        realizedPnl: { value: money(realizedTotal, dp), complete: realizedComplete },
        change24h: { value: money(totalChange, dp), pct: before.gt(0) ? money(totalChange.div(before).mul(100), 2) : null, basis: "Provider 24h price change on crypto held now. Cash and exchange-rate moves are not included." },
      },
      holdings: [...manual, ...onChainHoldings],
      allocation,
      performers: { top: perf.slice(0, 3), bottom: perf.length > 3 ? perf.slice(-3).reverse() : [] },
      activity: (await this.activity(userId, 10)),
    };
  }

  /** Recorded values only. Nothing before the first record is reconstructed. */
  async history(userId: string, currency: Currency, range: HistoryRange) {
    const since = new Date(Date.now() - RANGE_HOURS[range] * 3_600_000);
    const rows = await this.prisma.portfolioValuePoint.findMany({ where: { userId, currency, takenAt: { gte: since } }, orderBy: { takenAt: "asc" } });
    // Hourly for a day or a week, one point per day beyond that.
    const points = range === "24H" || range === "7D" ? rows : rows.filter((r, i) => i === rows.length - 1 || r.takenAt.toISOString().slice(0, 10) !== rows[i + 1]!.takenAt.toISOString().slice(0, 10));
    const first = await this.prisma.portfolioValuePoint.findFirst({ where: { userId, currency }, orderBy: { takenAt: "asc" }, select: { takenAt: true } });
    return {
      currency,
      range,
      available: points.length >= 2,
      reason: points.length >= 2 ? null : "INSUFFICIENT_HISTORY",
      trackingSince: first?.takenAt ?? null,
      detail: "Recorded hourly from when you started tracking. Earlier performance is not reconstructed.",
      points: points.map((p) => ({ t: p.takenAt, value: money(new Decimal(p.totalValue.toFixed()), currencyDecimals(currency)), partial: p.partial })),
    };
  }

  /** Stores this hour's total (upsert: the last reading in the hour wins). */
  async recordPoint(userId: string, currency: Currency) {
    const o = await this.overview(userId, currency);
    const hour = new Date();
    hour.setUTCMinutes(0, 0, 0);
    const data = { totalValue: o.totals.value, manualValue: o.totals.manual.value, onChainValue: o.totals.onChain.value, partial: o.totals.partial };
    await this.prisma.portfolioValuePoint.upsert({
      where: { userId_currency_takenAt: { userId, currency, takenAt: hour } },
      create: { userId, currency, takenAt: hour, ...data },
      update: data,
    });
  }

  /** Keeps hourly points for a week, then one per day (the 00:00 UTC point). */
  async pruneHourly(olderThanDays = 8) {
    const cutoff = new Date(Date.now() - olderThanDays * 86_400_000);
    const r = await this.prisma.$executeRaw`DELETE FROM portfolio_value_points WHERE taken_at < ${cutoff} AND EXTRACT(HOUR FROM taken_at) <> 0`;
    return r;
  }

  // ---------------------------------------------------------------- internals

  private recordPointLater(userId: string, currency: Currency) {
    this.background.run("portfolio value point", () => this.recordPoint(userId, currency), `portfolio:${userId}`);
  }

  private async owned(userId: string, id: string): Promise<HoldingWithEntries> {
    const h = await this.prisma.manualHolding.findFirst({ where: { id, userId }, include: { entries: true } });
    if (!h) throw notFound("Holding");
    return h;
  }

  /** Runs `fn` with the holding row locked, so two writes can't both pass the balance check. */
  private async withLockedHolding<T>(userId: string, holdingId: string, fn: (tx: Prisma.TransactionClient, h: HoldingWithEntries) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM manual_holdings WHERE id = ${holdingId}::uuid AND user_id = ${userId}::uuid AND archived_at IS NULL FOR UPDATE`;
      if (!locked.length) throw notFound("Holding");
      const h = await tx.manualHolding.findUniqueOrThrow({ where: { id: holdingId }, include: { entries: true } });
      return fn(tx, h);
    });
  }

  private checkEntryFor(h: ManualHolding, input: NewEntry) {
    if (h.kind === "FIAT") {
      if (!FIAT_ENTRY_TYPES.includes(input.type)) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Cash holdings record deposits, withdrawals, transfers and adjustments");
      if (input.unitPrice) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Cash entries have no unit price");
      checkFiatPrecision(input.quantity.replace(/^-/, ""), h.costCurrency as Currency);
    }
    if (input.type === "SELL" && !input.unitPrice) throw unprocessable(ErrorCode.VALIDATION_FAILED, "A sale needs the price it was sold at");
    if (input.occurredAt.getTime() > Date.now() + 5 * 60_000) throw unprocessable(ErrorCode.VALIDATION_FAILED, "The date can't be in the future");
  }

  private validate(entries: (NewEntry & { id?: string })[] | ReturnType<typeof asLedger>[]) {
    try {
      replay(entries.map((e, i) => ({ ...e, id: e.id ?? `entry-${i}` })));
    } catch (err) {
      if (err instanceof LedgerError) throw unprocessable(err.code === "INSUFFICIENT_QUANTITY" ? ErrorCode.INSUFFICIENT_BALANCE : ErrorCode.INVALID_AMOUNT, err.message);
      throw err;
    }
  }
}

function checkFiatPrecision(quantity: string, currency: Currency) {
  const dp = currencyDecimals(currency);
  const frac = quantity.split(".")[1] ?? "";
  if (frac.replace(/0+$/, "").length > dp) throw unprocessable(ErrorCode.INVALID_AMOUNT, dp === 0 ? `${currency} has no decimal places` : `${currency} amounts have at most ${dp} decimal places`);
}

const byTime = (a: PortfolioEntry, b: PortfolioEntry) => b.occurredAt.getTime() - a.occurredAt.getTime() || b.createdAt.getTime() - a.createdAt.getTime();

function asLedger(e: PortfolioEntry) {
  return { id: e.id, type: e.type as EntryType, quantity: e.quantity.toFixed(), unitPrice: e.unitPrice?.toFixed() ?? null, fee: e.fee?.toFixed() ?? null, occurredAt: e.occurredAt, createdAt: e.createdAt };
}

/** The position, or null if stored entries no longer replay (never expected: writes are validated). */
function safeReplay(h: HoldingWithEntries): Position | null {
  try {
    return replay(h.entries.filter(active).map(asLedger));
  } catch {
    return null;
  }
}

function entryData(userId: string, holdingId: string, e: NewEntry) {
  return { userId, holdingId, type: e.type, quantity: e.quantity, unitPrice: e.unitPrice ?? null, fee: e.fee ?? null, occurredAt: e.occurredAt, note: e.note ?? null };
}

function presentHolding(h: ManualHolding, pos: Position | null) {
  const cdp = isCurrency(h.costCurrency) ? currencyDecimals(h.costCurrency) : 2;
  return {
    id: h.id,
    kind: h.kind,
    symbol: h.symbol,
    name: h.name,
    marketId: h.marketId,
    network: h.network,
    notes: h.notes,
    costCurrency: h.costCurrency,
    archived: h.archivedAt !== null,
    createdAt: h.createdAt,
    quantity: pos ? pos.quantity.toFixed() : null,
    costBasis:
      h.kind === "CRYPTO" && pos
        ? {
            currency: h.costCurrency,
            complete: pos.basisComplete,
            total: pos.basisComplete ? money(pos.costBasis, cdp) : null,
            average: pos.averageCost ? pos.averageCost.toSignificantDigits(18).toFixed() : null,
            invested: money(pos.invested, cdp),
            realizedPnl: pos.realizedComplete ? money(pos.realizedPnl, cdp) : null,
            method: "average_cost",
          }
        : null,
    ledgerValid: pos !== null,
  };
}

function presentEntry(e: PortfolioEntry) {
  return {
    id: e.id,
    holdingId: e.holdingId,
    type: e.type,
    quantity: e.quantity.toFixed(),
    unitPrice: e.unitPrice?.toFixed() ?? null,
    fee: e.fee?.toFixed() ?? null,
    occurredAt: e.occurredAt,
    note: e.note,
    createdAt: e.createdAt,
    status: e.voidedAt ? ("voided" as const) : e.supersededById ? ("corrected" as const) : ("active" as const),
    supersededById: e.supersededById,
    voidedAt: e.voidedAt,
    voidReason: e.voidReason,
  };
}
