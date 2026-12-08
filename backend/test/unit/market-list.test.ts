import { afterEach, describe, expect, it, vi } from "vitest";
import { isListed, MARKET_CATALOGUE, marketIdFor } from "../../src/modules/market/market-catalog.js";
import { CoinGeckoProvider, MarketService, plainText, type MarketDataProvider, type MarketRow } from "../../src/modules/market/market.module.js";

const row = (id: string): MarketRow => ({ id, symbol: id.toUpperCase(), name: id, image: null, price: "1", change24hPct: "0", marketCap: null, marketCapRank: null, volume24h: null, high24h: null, low24h: null, sparkline: [] });

function provider(getMarkets: () => Promise<MarketRow[]>): MarketDataProvider {
  return { name: "fake", getPrices: async () => new Map(), getMarkets };
}

describe("CoinGecko market list", () => {
  it("keeps exact decimals, thins the sparkline and drops non-https images", async () => {
    let url = "";
    const week = Array.from({ length: 168 }, (_, i) => i + 1).join(",");
    const fetchImpl = (async (u: string) => {
      url = u;
      return new Response(
        `[{"id":"pepe","symbol":"pepe","name":"Pepe","image":"http://insecure.example/p.png","current_price":4.1e-6,"market_cap":1700000000,"market_cap_rank":40,"sparkline_in_7d":{"price":[${week}]}}]`,
      );
    }) as unknown as typeof fetch;
    const [coin] = await new CoinGeckoProvider("k", "demo", fetchImpl).getMarkets(["pepe", "bitcoin"], "INR");
    expect(url).toContain("/coins/markets?vs_currency=inr&ids=pepe%2Cbitcoin");
    expect(coin).toMatchObject({ symbol: "PEPE", price: "0.0000041", marketCap: "1700000000", marketCapRank: 40, image: null, high24h: null });
    expect(coin!.sparkline.length).toBeLessThanOrEqual(42);
    expect(coin!.sparkline.at(-1)).toBe(168);
  });
});

describe("market data service", () => {
  afterEach(() => vi.useRealTimers());

  it("says so when no provider is configured", async () => {
    expect(await new MarketService(null).list("USD")).toEqual({ available: false, currency: "USD", reason: "PROVIDER_NOT_CONFIGURED", coins: [] });
  });

  it("calls the provider once for concurrent and repeat reads, and adds categories", async () => {
    const getMarkets = vi.fn(async () => [row("bitcoin"), row("pepe")]);
    const service = new MarketService(provider(getMarkets));
    const [a] = await Promise.all([service.list("USD"), service.list("USD")]);
    await service.list("USD");
    expect(getMarkets).toHaveBeenCalledTimes(1);
    expect(a.available && a.coins.map((c) => c.categories)).toEqual([MARKET_CATALOGUE.bitcoin, ["meme"]]);
  });

  it("flags an old copy as stale when a refresh fails, and gives up after an hour", async () => {
    vi.useFakeTimers({ now: 0 });
    let down = false;
    const service = new MarketService(
      provider(async () => {
        if (down) throw new Error("429");
        return [row("bitcoin")];
      }),
    );
    expect(await service.list("USD")).toMatchObject({ available: true, stale: false });
    down = true;
    vi.setSystemTime(2 * 60_000);
    expect(await service.list("USD")).toMatchObject({ available: true, stale: true });
    vi.setSystemTime(62 * 60_000);
    expect(await service.list("USD")).toMatchObject({ available: false, reason: "PRICE_UNAVAILABLE" });
  });
});

describe("coin background and history", () => {
  const answering = (body: string) => new CoinGeckoProvider("k", "demo", (async () => new Response(body)) as unknown as typeof fetch);

  it("turns the description into plain text and keeps only https links", async () => {
    const profile = await answering(
      '{"description":{"en":"A <a href=\\"x\\">peer</a> &amp; peer coin"},"links":{"homepage":["","http://old.example","https://bitcoin.org"]},"genesis_date":"2009-01-03","market_data":{"max_supply":21000000,"ath":{"usd":126080.01}}}',
    ).getProfile("bitcoin", "USD");
    expect(profile).toMatchObject({ description: "A peer & peer coin", homepage: "https://bitcoin.org", maxSupply: "21000000", allTimeHigh: "126080.01", totalSupply: null });
    expect(plainText("word ".repeat(500), 20)).toBe("word word word word…");
  });

  it("tries once more when there is no answer, but not after an HTTP error", async () => {
    let calls = 0;
    const flaky = new CoinGeckoProvider("k", "demo", (async () => {
      if (++calls === 1) throw new TypeError("fetch failed");
      return new Response('{"prices":[[1,2],[3,4]]}');
    }) as unknown as typeof fetch);
    expect(await flaky.getChart("bitcoin", "USD", "1D")).toHaveLength(2);
    calls = 0;
    const limited = new CoinGeckoProvider("k", "demo", (async () => {
      calls++;
      return new Response("", { status: 429 });
    }) as unknown as typeof fetch);
    await expect(limited.getChart("bitcoin", "USD", "1D")).rejects.toThrow("429");
    expect(calls).toBe(1);
  });

  it("serves the last hour for 1H and at most 120 points otherwise", async () => {
    const prices = Array.from({ length: 288 }, (_, i) => `[${i * 300_000},${i}]`).join(",");
    const provider = answering(`{"prices":[${prices}]}`);
    const hour = await provider.getChart("bitcoin", "USD", "1H");
    expect(hour.at(0)!.t).toBe(275 * 300_000);
    expect(hour.length).toBe(13);
    const day = await provider.getChart("bitcoin", "USD", "1D");
    expect(day.length).toBeLessThanOrEqual(121);
    expect(day.at(-1)).toEqual({ t: 287 * 300_000, v: 287 });
  });

  it("maps wallet assets to market coins only when verified and not custom", () => {
    expect(marketIdFor({ symbol: "ETH", verified: true, isCustom: false })).toBe("ethereum");
    expect(marketIdFor({ symbol: "ETH", verified: false, isCustom: true })).toBeNull();
    expect(marketIdFor({ symbol: "SCAM", verified: true, isCustom: false })).toBeNull();
    expect(isListed("constructor")).toBe(false);
  });
});
