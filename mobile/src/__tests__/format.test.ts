import { cmpDecimal, compactFiat, fiat, fraction, isValidAmountInput, mulDecimal, pct, price, roundDecimal, sumMoney, token } from "@/lib/format";

describe("money formatting is exact (decimal strings, no floats)", () => {
  it("formats fiat with grouping, rounding half-up and privacy", () => {
    expect(fiat("186942.885", "USD")).toBe("$186,942.89");
    expect(fiat("0.1", "EUR")).toBe("€0.10");
    expect(fiat("-12.5", "GBP")).toBe("−£12.50");
    expect(fiat(null, "USD")).toBe("—");
    expect(fiat("100", "USD", { privacy: true })).toBe("$••••••");
  });

  it("does what floats can't", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumMoney(["0.1", "0.2"])).toBe("0.30000000");
    expect(mulDecimal("6.4821", "3051.27", 2)).toBe("19778.64"); // 19778.637267
    expect(mulDecimal("0.000000000000000001", "3051.27", 2)).toBe("0.00");
    expect(roundDecimal("2.675", 2)).toBe("2.68");
    expect(roundDecimal("-0.004", 2)).toBe("0.00");
  });

  it("truncates token amounts instead of rounding up", () => {
    expect(token("1.99999999", "ETH")).toBe("1.9999 ETH");
    expect(token("8420.50", "USDC")).toBe("8,420.5 USDC");
    expect(token("0.0000000001", "ETH")).toBe("<0.000001 ETH");
    expect(token("12", "SOL", { privacy: true })).toBe("•••••• SOL");
  });

  it("signs percentages", () => {
    expect(pct("1.836")).toBe("+1.84%");
    expect(pct("-0.4")).toBe("−0.40%");
  });
});

describe("amount input", () => {
  it("accepts at most the asset's decimals and no exponents", () => {
    expect(isValidAmountInput("1.123456", 6)).toBe(true);
    expect(isValidAmountInput("1.1234567", 6)).toBe(false);
    expect(isValidAmountInput("1e3", 18)).toBe(false);
    expect(isValidAmountInput("01", 18)).toBe(false);
    expect(isValidAmountInput("", 18)).toBe(true);
  });
  it("compares and splits balances exactly", () => {
    expect(cmpDecimal("1.0001", "1.0000999")).toBe(1);
    expect(cmpDecimal("2", "2.000")).toBe(0);
    expect(fraction("6.4821", 25, 8)).toBe("1.620525");
    expect(fraction("8420.5", 100, 6)).toBe("8420.5");
    expect(fraction("10", 50, 0)).toBe("5");
    expect(fraction("10", 100, 0)).toBe("10");
  });
});

describe("market numbers", () => {
  it("keeps tiny prices readable", () => {
    expect(price("46665", "USD")).toBe("$46,665.00");
    expect(price("0.00000368", "USD")).toBe("$0.000003680");
    expect(price("0.12345678", "INR")).toBe("₹0.1235");
    expect(price(null)).toBe("—");
  });

  it("shortens market caps", () => {
    expect(compactFiat("933400000000", "USD")).toBe("$933.4B");
    expect(compactFiat("1700000000000", "USD")).toBe("$1.7T");
    expect(compactFiat("12345678.9", "EUR")).toBe("€12.3M");
    expect(compactFiat("950000", "USD")).toBe("$950,000.00");
  });
});

describe("fiat in every catalogue currency", () => {
  it("uses ISO minor units (none for JPY and KRW)", () => {
    expect(fiat("1500.6", "JPY")).toBe("¥1,501");
    expect(fiat("250000.4", "KRW")).toBe("₩250,000");
    expect(fiat("12.345", "CHF")).toBe("CHF 12.35");
    expect(fiat("99.5", "CAD")).toBe("CA$99.50");
  });
});
