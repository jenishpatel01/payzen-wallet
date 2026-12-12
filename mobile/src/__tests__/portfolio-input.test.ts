import { entryInputError, holdingInputError } from "@/lib/portfolio-input";

describe("My Portfolio input checks", () => {
  it("needs an asset and a positive quantity for crypto", () => {
    expect(holdingInputError({ kind: "CRYPTO", marketId: null, quantity: "1", price: "" })).toBe("Choose an asset");
    expect(holdingInputError({ kind: "CRYPTO", marketId: "bitcoin", quantity: "0.000", price: "" })).toMatch(/greater than zero/);
    expect(holdingInputError({ kind: "CRYPTO", marketId: "bitcoin", quantity: "1e3", price: "" })).toMatch(/greater than zero/);
    expect(holdingInputError({ kind: "CRYPTO", marketId: "bitcoin", quantity: "0.5", price: "60,000" })).toMatch(/price/);
    expect(holdingInputError({ kind: "CRYPTO", marketId: "bitcoin", quantity: "0.123456789012345678", price: "60000.5" })).toBeNull();
  });

  it("respects each cash currency's decimal places", () => {
    expect(holdingInputError({ kind: "FIAT", currency: "JPY", quantity: "1000.5" })).toBe("JPY has no decimal places");
    expect(holdingInputError({ kind: "FIAT", currency: "JPY", quantity: "1000.00" })).toBeNull();
    expect(holdingInputError({ kind: "FIAT", currency: "INR", quantity: "2500.505" })).toBe("INR has 2 decimal places");
    expect(holdingInputError({ kind: "FIAT", currency: "INR", quantity: "2500.50" })).toBeNull();
  });

  it("only lets adjustments go negative and asks a sale for its price", () => {
    expect(entryInputError("BUY", "-1", "")).toBe("Enter a valid amount");
    expect(entryInputError("ADJUSTMENT", "-0.25", "")).toBeNull();
    expect(entryInputError("ADJUSTMENT", "0", "")).toBe("Enter a valid amount");
    expect(entryInputError("SELL", "0.25", "")).toBe("A sale needs its price");
    expect(entryInputError("SELL", "0.25", "90000")).toBeNull();
    expect(entryInputError("BUY", "1", "abc")).toMatch(/price/);
  });
});
