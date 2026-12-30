import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "../../src/common/amounts.js";
import { MARKET_PROVIDER, type MarketDataProvider, type ProviderQuote } from "../../src/modules/market/market.module.js";
import { ManualPortfolioService } from "../../src/modules/portfolio/manual-portfolio.service.js";
import { AccountErasureService } from "../../src/modules/retention/account-erasure.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";

/** Test-controlled market data. These are fixtures, not real prices. */
class FakeMarket implements MarketDataProvider {
  readonly name = "fake-market";
  /** price of 1 unit, per vs-currency */
  prices: Record<string, Record<string, string>> = { bitcoin: { USD: "100000", INR: "8450000", EUR: "90000" }, ethereum: { USD: "3000", INR: "253500", EUR: "2700" } };
  usd: Record<string, string> = { INR: "84.5", EUR: "0.9", JPY: "150" };
  async getPrices(ids: string[], currency: string) {
    const out = new Map<string, ProviderQuote>();
    for (const id of ids) {
      const p = this.prices[id]?.[currency];
      if (p) out.set(id, { price: new Decimal(p), change24hPct: new Decimal("2"), asOf: new Date() });
    }
    return out;
  }
  async getFiatRates() {
    return { usdRates: new Map(Object.entries(this.usd).map(([k, v]) => [k, new Decimal(v)])), asOf: new Date() };
  }
}

describe("My Portfolio (manual holdings)", () => {
  let ctx: TestContext;
  let alice: Session;
  let bob: Session;
  const market = new FakeMarket();

  beforeAll(async () => {
    ctx = await createTestApp({ overrides: [[MARKET_PROVIDER, market]] });
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma, ctx.app);
    alice = await signUp(ctx, "alice-mp@example.com");
    bob = await signUp(ctx, "bob-mp@example.com");
  });
  afterAll(() => ctx.app.close());

  const addBtc = (s: Session, body: Record<string, unknown> = {}) =>
    api(s).post("/portfolio/holdings", { kind: "CRYPTO", marketId: "bitcoin", quantity: "0.5", averagePrice: "60000", costCurrency: "USD", ...body });

  it("tracks a catalogue coin without any wallet, valued with provenance and labelled manual", async () => {
    const created = await addBtc(alice);
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ symbol: "BTC", name: "Bitcoin", quantity: "0.5", costBasis: { complete: true, average: "60000", total: "30000.00", currency: "USD" } });

    const o = (await api(alice).get("/portfolio/overview?currency=USD")).body.data;
    expect(o.totals.value).toBe("50000.00");
    expect(o.totals.manual).toMatchObject({ value: "50000.00", count: 1 });
    expect(o.totals.onChain.count).toBe(0);
    const h = o.holdings[0];
    expect(h).toMatchObject({ source: "manual", verified: false, value: "50000.00", price: { source: "fake-market", currency: "USD" }, unrealizedPnl: { value: "20000.00", pct: "66.67" } });
    expect(o.totals.unrealizedPnl).toMatchObject({ value: "20000.00", complete: true });
    expect(o.allocation).toEqual([{ symbol: "BTC", value: "50000.00", pct: "100.00" }]);
  });

  it("values the same portfolio in another currency without changing what is stored", async () => {
    await addBtc(alice);
    await api(alice).post("/portfolio/holdings", { kind: "FIAT", currency: "USD", quantity: "2500" });
    const inr = (await api(alice).get("/portfolio/overview?currency=INR")).body.data;
    // 0.5 BTC at 8,450,000 INR + 2,500 USD at 84.5
    expect(inr.totals.value).toBe("4436250.00");
    const cash = inr.holdings.find((h: { kind: string }) => h.kind === "FIAT");
    expect(cash).toMatchObject({ quantity: "2500", symbol: "USD", value: "211250.00", fx: { from: "USD", to: "INR", rate: "84.5" } });
    // P&L stays in the cost currency and is converted for display.
    const btc = inr.holdings.find((h: { symbol: string }) => h.symbol === "BTC");
    expect(btc.unrealizedPnl).toMatchObject({ value: "20000.00", currency: "USD", displayValue: "1690000.00" });
    const stored = await ctx.prisma.portfolioEntry.findMany({ where: { userId: alice.userId } });
    expect(stored.map((e) => e.quantity.toFixed()).sort()).toEqual(["0.5", "2500"]);
  });

  it("reports a currency without an exchange rate instead of inventing one", async () => {
    await api(alice).post("/portfolio/holdings", { kind: "FIAT", currency: "CHF", quantity: "800" });
    const o = (await api(alice).get("/portfolio/overview?currency=USD")).body.data;
    expect(o.holdings[0]).toMatchObject({ value: null, valueUnavailableReason: "RATE_UNAVAILABLE" });
    expect(o.totals.partial).toBe(true);
    expect(o.totals.value).toBe("0.00");
  });

  it("allows several holdings in the same currency and respects minor units", async () => {
    expect((await api(alice).post("/portfolio/holdings", { kind: "FIAT", currency: "INR", quantity: "100000", name: "Savings" })).status).toBe(201);
    expect((await api(alice).post("/portfolio/holdings", { kind: "FIAT", currency: "INR", quantity: "2500.50", name: "Wallet" })).status).toBe(201);
    const jpy = await api(alice).post("/portfolio/holdings", { kind: "FIAT", currency: "JPY", quantity: "1000.5" });
    expect(jpy.status).toBe(422);
    expect(jpy.body.error.code).toBe("INVALID_AMOUNT");
    expect((await api(alice).get("/portfolio/holdings")).body.data).toHaveLength(2);
  });

  it("marks a custom asset as unpriced and the total as partial", async () => {
    const r = await api(alice).post("/portfolio/holdings", { kind: "CRYPTO", symbol: "zzz", name: "Private token", quantity: "10" });
    expect(r.status).toBe(201);
    const o = (await api(alice).get("/portfolio/overview")).body.data;
    expect(o.holdings[0]).toMatchObject({ symbol: "ZZZ", value: null, valueUnavailableReason: "NO_PRICE_SOURCE" });
    expect(o.totals.partial).toBe(true);
  });

  it("flags each total as incomplete only for the gap that applies to it", async () => {
    const id = (await addBtc(alice, { acquiredAt: "2026-01-01T00:00:00Z" })).body.data.id;
    const sold = await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "SELL", quantity: "0.1", unitPrice: "90000", occurredAt: "2026-07-01T00:00:00Z" });
    expect(sold.status).toBe(201);
    // An unpriced asset that was never sold: its cost and value are unknown, but no sale is.
    await api(alice).post("/portfolio/holdings", { kind: "CRYPTO", symbol: "zzz", name: "Private token", quantity: "10" });
    const t = (await api(alice).get("/portfolio/overview?currency=USD")).body.data.totals;
    expect(t.realizedPnl).toEqual({ value: "3000.00", complete: true });
    expect(t.unrealizedPnl.complete).toBe(false);
    expect(t.invested.complete).toBe(false);

    // A sale without a known cost makes realized P&L incomplete too.
    const gift = (await api(alice).post("/portfolio/holdings", { kind: "CRYPTO", marketId: "ethereum", quantity: "2", acquiredAt: "2026-01-01T00:00:00Z" })).body.data.id;
    const giftSold = await api(alice).post(`/portfolio/holdings/${gift}/entries`, { type: "SELL", quantity: "1", unitPrice: "3000", occurredAt: "2026-07-02T00:00:00Z" });
    expect(giftSold.status).toBe(201);
    const after = (await api(alice).get("/portfolio/overview?currency=USD")).body.data.totals;
    expect(after.realizedPnl.complete).toBe(false);
  });

  it("records buys and sells with average cost and refuses to sell more than held", async () => {
    const id = (await addBtc(alice, { acquiredAt: "2026-01-01T00:00:00Z" })).body.data.id;
    const buy = await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "BUY", quantity: "0.5", unitPrice: "80000", occurredAt: "2026-06-01T00:00:00Z" });
    expect(buy.status).toBe(201);
    const sell = await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "SELL", quantity: "0.25", unitPrice: "90000", fee: "10", occurredAt: "2026-07-01T00:00:00Z" });
    expect(sell.status).toBe(201);
    const h = (await api(alice).get(`/portfolio/holdings/${id}`)).body.data;
    // average 70,000; sold 0.25 at 90,000 − 10 → 4,990 realized
    expect(h.costBasis).toMatchObject({ average: "70000", realizedPnl: "4990.00" });
    expect(h.quantity).toBe("0.75");
    const over = await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "SELL", quantity: "0.76", unitPrice: "1", occurredAt: "2026-08-01T00:00:00Z" });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe("INSUFFICIENT_BALANCE");
  });

  it("does not let two concurrent sales oversell", async () => {
    const id = (await addBtc(alice)).body.data.id;
    const sell = () => api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "SELL", quantity: "0.5", unitPrice: "1", occurredAt: new Date().toISOString() });
    const results = await Promise.all([sell(), sell()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
  });

  it("corrects through a new entry and keeps the original in the log", async () => {
    const id = (await addBtc(alice)).body.data.id;
    const [opening] = (await api(alice).get(`/portfolio/holdings/${id}`)).body.data.entries;
    const fixed = await api(alice).post(`/portfolio/entries/${opening.id}/correct`, { type: "BUY", quantity: "0.6", unitPrice: "50000", occurredAt: opening.occurredAt });
    expect(fixed.status).toBe(201);
    const h = (await api(alice).get(`/portfolio/holdings/${id}`)).body.data;
    expect(h.quantity).toBe("0.6");
    expect(h.entries.map((e: { status: string }) => e.status).sort()).toEqual(["active", "corrected"]);
    expect(h.entries.find((e: { status: string }) => e.status === "corrected").supersededById).toBe(fixed.body.data.id);
    // A corrected entry can't be corrected again.
    expect((await api(alice).post(`/portfolio/entries/${opening.id}/correct`, { type: "BUY", quantity: "1", unitPrice: "1", occurredAt: opening.occurredAt })).status).toBe(409);
    const log = await ctx.prisma.auditLog.findMany({ where: { action: "portfolio.entry.correct" } });
    expect(log).toHaveLength(1);
  });

  it("voids with a reason, and refuses a void that would leave a negative balance", async () => {
    const id = (await addBtc(alice)).body.data.id;
    const sold = await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "SELL", quantity: "0.5", unitPrice: "1", occurredAt: new Date().toISOString() });
    const opening = (await api(alice).get(`/portfolio/holdings/${id}`)).body.data.entries.find((e: { type: string }) => e.type === "BUY");
    expect((await api(alice).post(`/portfolio/entries/${opening.id}/void`, { reason: "typo" })).status).toBe(422);
    const v = await api(alice).post(`/portfolio/entries/${sold.body.data.id}/void`, { reason: "Entered twice" });
    expect(v.body.data).toMatchObject({ status: "voided", voidReason: "Entered twice" });
    expect((await api(alice).get(`/portfolio/holdings/${id}`)).body.data.quantity).toBe("0.5");
  });

  it("refuses direct changes to recorded financial fields at the database", async () => {
    const id = (await addBtc(alice)).body.data.id;
    const entry = await ctx.prisma.portfolioEntry.findFirstOrThrow({ where: { holdingId: id } });
    await expect(ctx.prisma.portfolioEntry.update({ where: { id: entry.id }, data: { quantity: "5" } })).rejects.toThrow(/append-only/);
    await expect(ctx.prisma.portfolioEntry.update({ where: { id: entry.id }, data: { note: "changed" } })).rejects.toThrow(/append-only/);
    await expect(ctx.prisma.portfolioEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
    await ctx.prisma.portfolioEntry.update({ where: { id: entry.id }, data: { voidedAt: new Date(), voidReason: "duplicate" } });
    await expect(ctx.prisma.portfolioEntry.update({ where: { id: entry.id }, data: { voidedAt: null, voidReason: null } })).rejects.toThrow(/append-only/);
  });

  it("removes manual holdings, their ledger and value points when the account is erased", async () => {
    const id = (await addBtc(alice, { acquiredAt: "2026-01-01T00:00:00Z" })).body.data.id;
    const first = (await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "BUY", quantity: "1", unitPrice: "1", occurredAt: "2026-02-01T00:00:00Z" })).body.data.id;
    expect((await api(alice).post(`/portfolio/entries/${first}/correct`, { type: "BUY", quantity: "2", unitPrice: "1", occurredAt: "2026-02-01T00:00:00Z" })).status).toBe(201);
    await ctx.settle();
    await addBtc(bob);
    await ctx.prisma.user.update({ where: { id: alice.userId }, data: { status: "DEACTIVATED", deletedAt: new Date(Date.now() - 40 * 86_400_000) } });
    expect(await ctx.app.get(AccountErasureService).run()).toBe(1);
    const where = { userId: alice.userId };
    expect(await ctx.prisma.manualHolding.count({ where })).toBe(0);
    expect(await ctx.prisma.portfolioEntry.count({ where })).toBe(0);
    expect(await ctx.prisma.portfolioValuePoint.count({ where })).toBe(0);
    expect(await ctx.prisma.manualHolding.count({ where: { userId: bob.userId } })).toBe(1);
  });

  it("keeps every user's portfolio private", async () => {
    const id = (await addBtc(alice)).body.data.id;
    const entryId = (await api(alice).get(`/portfolio/holdings/${id}`)).body.data.entries[0].id;
    expect((await api(bob).get(`/portfolio/holdings/${id}`)).status).toBe(404);
    expect((await api(bob).patch(`/portfolio/holdings/${id}`, { name: "mine" })).status).toBe(404);
    expect((await api(bob).del(`/portfolio/holdings/${id}`)).status).toBe(404);
    expect((await api(bob).post(`/portfolio/holdings/${id}/entries`, { type: "BUY", quantity: "1", unitPrice: "1", occurredAt: new Date().toISOString() })).status).toBe(404);
    expect((await api(bob).post(`/portfolio/entries/${entryId}/void`, { reason: "x" })).status).toBe(404);
    expect((await api(bob).get("/portfolio/overview")).body.data.holdings).toHaveLength(0);
    expect((await api(bob).get("/portfolio/activity")).body.data).toHaveLength(0);
    expect((await ctx.http.get("/api/v1/portfolio/overview")).status).toBe(401);
  });

  it("never touches wallet balances", async () => {
    const before = await ctx.prisma.walletAsset.count();
    await addBtc(alice);
    expect(await ctx.prisma.walletAsset.count()).toBe(before);
  });

  it("archives without losing entries", async () => {
    const id = (await addBtc(alice)).body.data.id;
    expect((await api(alice).del(`/portfolio/holdings/${id}`)).status).toBe(200);
    expect((await api(alice).get("/portfolio/overview")).body.data.holdings).toHaveLength(0);
    expect(await ctx.prisma.portfolioEntry.count({ where: { holdingId: id } })).toBe(1);
    expect((await api(alice).get("/portfolio/holdings?archived=true")).body.data[0].archived).toBe(true);
  });

  it("validates input strictly", async () => {
    expect((await api(alice).post("/portfolio/holdings", { kind: "CRYPTO", marketId: "bitcoin", quantity: 0.5 })).status).toBe(422);
    expect((await api(alice).post("/portfolio/holdings", { kind: "CRYPTO", marketId: "bitcoin", quantity: "0" })).status).toBe(422);
    expect((await api(alice).post("/portfolio/holdings", { kind: "CRYPTO", marketId: "not-a-coin", quantity: "1" })).status).toBe(422);
    expect((await api(alice).post("/portfolio/holdings", { kind: "FIAT", currency: "USD", quantity: "1", averagePrice: "1" })).status).toBe(422);
    expect((await api(alice).post("/portfolio/holdings", { kind: "CRYPTO", symbol: "X", name: "<script>", quantity: "1" })).status).toBe(422);
    const id = (await addBtc(alice)).body.data.id;
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect((await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "BUY", quantity: "1", unitPrice: "1", occurredAt: future })).status).toBe(422);
    expect((await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "BUY", quantity: "-1", occurredAt: new Date().toISOString() })).status).toBe(422);
    expect((await api(alice).post(`/portfolio/holdings/${id}/entries`, { type: "SELL", quantity: "0.1", occurredAt: new Date().toISOString() })).status).toBe(422);
  });

  it("builds history only from recorded points", async () => {
    await addBtc(alice);
    await ctx.settle();
    let h = (await api(alice).get("/portfolio/value-history?range=24H&currency=USD")).body.data;
    expect(h).toMatchObject({ available: false, reason: "INSUFFICIENT_HISTORY" });
    expect(h.trackingSince).not.toBeNull();
    const earlier = new Date(Date.now() - 2 * 3_600_000);
    earlier.setUTCMinutes(0, 0, 0);
    await ctx.prisma.portfolioValuePoint.create({ data: { userId: alice.userId, currency: "USD", takenAt: earlier, totalValue: "40000", manualValue: "40000", onChainValue: "0", partial: false } });
    h = (await api(alice).get("/portfolio/value-history?range=24H&currency=USD")).body.data;
    expect(h.available).toBe(true);
    expect(h.points.map((p: { value: string }) => p.value)).toEqual(["40000.00", "50000.00"]);
  });

  it("prunes hourly points older than a week to one per day", async () => {
    const day = new Date(Date.UTC(2026, 0, 10));
    for (const hour of [0, 5, 13]) await ctx.prisma.portfolioValuePoint.create({ data: { userId: alice.userId, currency: "USD", takenAt: new Date(day.getTime() + hour * 3_600_000), totalValue: "1", manualValue: "1", onChainValue: "0", partial: false } });
    await ctx.app.get(ManualPortfolioService).pruneHourly();
    const left = await ctx.prisma.portfolioValuePoint.findMany({ where: { userId: alice.userId } });
    expect(left.map((p) => p.takenAt.getUTCHours())).toEqual([0]);
  });
});
