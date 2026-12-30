import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Decimal } from "../../src/common/amounts.js";
import { CURRENCIES, currencyDecimals } from "../../src/common/currencies.js";
import { FxService } from "../../src/modules/market/fx.service.js";
import { CoinGeckoProvider, MARKET_PROVIDER, type MarketDataProvider } from "../../src/modules/market/market.module.js";
import { api, createTestApp, resetDb, signUp, type TestContext } from "../helpers/app.js";

/** A provider whose rates the test controls. Never real data. */
class FakeRates implements MarketDataProvider {
  readonly name = "fake-fx";
  calls = 0;
  fail = false;
  rates: Record<string, string> = { EUR: "0.9", INR: "84.5", JPY: "151.25", GBP: "0.78" };
  async getPrices() {
    return new Map();
  }
  async getFiatRates() {
    this.calls++;
    if (this.fail) throw new Error("provider down");
    return { usdRates: new Map(Object.entries(this.rates).map(([k, v]) => [k, new Decimal(v)])), asOf: new Date() };
  }
}

describe("CoinGecko exchange rates", () => {
  it("derives exact USD cross rates from the BTC table and skips non-fiat rows", async () => {
    const fetchImpl = (async () =>
      new Response('{"rates":{"btc":{"value":1,"type":"crypto"},"usd":{"value":100000,"type":"fiat"},"inr":{"value":8450000,"type":"fiat"},"eth":{"value":30.5,"type":"crypto"},"jpy":{"value":15125000.5,"type":"fiat"}}}')) as unknown as typeof fetch;
    const { usdRates } = await new CoinGeckoProvider("k", "demo", fetchImpl).getFiatRates();
    expect(usdRates.get("INR")?.toFixed()).toBe("84.5");
    expect(usdRates.get("JPY")?.toFixed()).toBe("151.250005");
    expect(usdRates.has("ETH")).toBe(false);
    expect(usdRates.get("USD")?.toFixed()).toBe("1");
  });

  it("refuses a table without a USD rate", async () => {
    const fetchImpl = (async () => new Response('{"rates":{"inr":{"value":1,"type":"fiat"}}}')) as unknown as typeof fetch;
    await expect(new CoinGeckoProvider("k", "demo", fetchImpl).getFiatRates()).rejects.toThrow(/no USD rate/);
  });
});

describe("currency catalogue", () => {
  it("has the required currencies and ISO minor units", () => {
    for (const c of ["USD", "INR", "EUR", "GBP", "AED", "JPY", "CAD", "AUD", "CHF", "SGD", "CNY"]) expect(CURRENCIES).toContain(c);
    expect(currencyDecimals("JPY")).toBe(0);
    expect(currencyDecimals("KRW")).toBe(0);
    expect(currencyDecimals("INR")).toBe(2);
  });
});

describe("exchange rates without a provider", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDb(ctx.prisma, ctx.app);
  });
  afterAll(() => ctx.app.close());

  it("lists every other currency as unavailable instead of inventing a rate", async () => {
    const res = await ctx.http.get("/api/v1/fx/rates?base=USD");
    expect(res.status).toBe(200);
    expect(res.body.data.rates).toEqual([expect.objectContaining({ currency: "USD", rate: "1", source: "identity" })]);
    expect(res.body.data.unavailable).toContain("INR");
    expect(res.body.data.reason).toBe("PROVIDER_NOT_CONFIGURED");
    expect(await ctx.app.get(FxService).convert("10", "USD", "INR")).toBeNull();
  });
});

describe("exchange rates from a provider", () => {
  let ctx: TestContext;
  const fake = new FakeRates();
  beforeAll(async () => {
    ctx = await createTestApp({ overrides: [[MARKET_PROVIDER, fake]], envOverrides: { FX_STALE_SECONDS: 3600 } });
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma, ctx.app);
    fake.fail = false;
    fake.calls = 0;
    // A fresh process: forget the previous test's failed refresh (back-off).
    (ctx.app.get(FxService) as unknown as { lastFailureAt: number }).lastFailureAt = -Infinity;
    fake.rates = { EUR: "0.9", INR: "84.5", JPY: "151.25", GBP: "0.78" };
  });
  afterAll(() => ctx.app.close());

  it("crosses through USD exactly and keeps the provider and time", async () => {
    const res = await ctx.http.get("/api/v1/fx/rates?base=INR");
    const eur = res.body.data.rates.find((r: { currency: string }) => r.currency === "EUR");
    expect(eur.rate).toBe(new Decimal("0.9").div("84.5").toSignificantDigits(18).toFixed());
    expect(eur.source).toBe("fake-fx");
    expect(eur.stale).toBe(false);
    const fx = ctx.app.get(FxService);
    const converted = await fx.convert("2500", "USD", "INR");
    expect(converted?.value.toFixed()).toBe("211250");
  });

  it("marks currencies the provider has no rate for as unavailable", async () => {
    const res = await ctx.http.get("/api/v1/fx/rates");
    expect(res.body.data.unavailable).toEqual(expect.arrayContaining(["CHF", "CAD", "KRW"]));
    expect(res.body.data.reason).toBe("RATE_UNAVAILABLE");
    expect(await ctx.app.get(FxService).quote("CHF", "USD")).toBeNull();
  });

  it("ignores zero or negative rates from the provider", async () => {
    fake.rates = { EUR: "0", INR: "-3", GBP: "0.78" };
    const res = await ctx.http.get("/api/v1/fx/rates");
    expect(res.body.data.unavailable).toEqual(expect.arrayContaining(["EUR", "INR"]));
  });

  it("serves the cached rate flagged stale when the provider is down", async () => {
    await ctx.app.get(FxService).usdRates();
    // Age the cached rows past both the refresh and the staleness window.
    const old = new Date(Date.now() - 2 * 3600_000);
    await ctx.prisma.exchangeRate.updateMany({ data: { asOf: old, fetchedAt: old } });
    fake.fail = true;
    const res = await ctx.http.get("/api/v1/fx/rates");
    const inr = res.body.data.rates.find((r: { currency: string }) => r.currency === "INR");
    expect(inr).toMatchObject({ rate: "84.5", stale: true });
    expect(fake.calls).toBe(2);
  });

  it("waits before retrying a provider that just failed", async () => {
    fake.fail = true;
    await ctx.http.get("/api/v1/fx/rates");
    await ctx.http.get("/api/v1/fx/rates");
    expect(fake.calls).toBe(1);
  });

  it("calls the provider once while the cache is fresh", async () => {
    await Promise.all([ctx.http.get("/api/v1/fx/rates"), ctx.http.get("/api/v1/fx/rates")]);
    await ctx.http.get("/api/v1/fx/rates?base=EUR");
    expect(fake.calls).toBe(1);
  });

  it("lets a user pick any catalogue currency as their display currency", async () => {
    const s = await signUp(ctx, "fx-user@example.com");
    const res = await api(s).patch("/users/me/settings", { currency: "JPY" });
    expect(res.status).toBe(200);
    expect(res.body.data.currency).toBe("JPY");
    expect((await api(s).patch("/users/me/settings", { currency: "XYZ" })).status).toBe(422);
  });

  it("lists the catalogue", async () => {
    const res = await ctx.http.get("/api/v1/fx/currencies");
    expect(res.body.data).toContainEqual({ code: "JPY", name: "Japanese Yen", decimals: 0 });
  });
});
