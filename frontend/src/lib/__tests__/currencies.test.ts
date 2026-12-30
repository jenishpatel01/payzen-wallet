import { describe, expect, it } from "vitest";
import { currencyDecimals, FIAT_CATALOGUE, formatMoney, roundDecimalString } from "@/lib/currencies";
import { displayRate, formatFiat } from "@/lib/format";
import { liveRate, useFx } from "@/lib/live/fx";

describe("currency catalogue", () => {
  it("covers the required currencies with ISO minor units", () => {
    const codes = FIAT_CATALOGUE.map((c) => c.code);
    for (const c of ["USD", "INR", "EUR", "GBP", "AED", "JPY", "CAD", "AUD", "CHF", "SGD", "CNY"]) expect(codes).toContain(c);
    expect(currencyDecimals("JPY")).toBe(0);
    expect(currencyDecimals("USD")).toBe(2);
  });
});

describe("exact money formatting", () => {
  it("rounds on digits, not floats", () => {
    expect(roundDecimalString("1.005", 2)).toBe("1.01");
    expect(roundDecimalString("0.1", 0)).toBe("0");
    expect(roundDecimalString("-0.004", 2)).toBe("0.00");
    expect(roundDecimalString("123456789012345678.995", 2)).toBe("123456789012345679.00");
  });

  it("uses the currency's minor units", () => {
    expect(formatMoney("2500", "USD")).toBe("$2,500.00");
    expect(formatMoney("100000.4", "INR")).toBe("₹100,000.40");
    expect(formatMoney("1500.6", "JPY")).toBe("¥1,501");
    expect(formatMoney("-12.5", "EUR")).toBe("−€12.50");
    expect(formatMoney("3.2", "GBP", { signed: true })).toBe("+£3.20");
    expect(formatMoney(null, "USD")).toBe("—");
  });
});

describe("display rates", () => {
  it("never invents a rate: without one, values stay in USD", () => {
    // Tests run in demo mode; KRW has no demo rate.
    expect(displayRate("KRW")).toEqual({ rate: 1, currency: "USD" });
    expect(formatFiat(10, "KRW")).toBe("$10.00");
  });

  it("reads live rates from the backend store only", () => {
    expect(liveRate("JPY")).toBeNull();
    useFx.setState({ rates: { JPY: { currency: "JPY", rate: "151.25", source: "coingecko", asOf: new Date().toISOString(), stale: false } } });
    expect(liveRate("JPY")).toBe(151.25);
    expect(liveRate("USD")).toBe(1);
  });
});
