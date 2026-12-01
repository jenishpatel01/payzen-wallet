import { describe, expect, it } from "vitest";
import { checkAmount, cmpDecimal, toBaseUnits } from "../amounts";

describe("amount input", () => {
  it("accepts plain decimals within the asset's precision", () => {
    expect(checkAmount("0.5", 18)).toBeNull();
    expect(checkAmount("12", 6)).toBeNull();
    expect(checkAmount("1.123456", 6)).toBeNull();
  });

  it("rejects bad input with a reason", () => {
    expect(checkAmount("", 18)).toMatch(/Enter/);
    expect(checkAmount("1e3", 18)).toMatch(/digits/);
    expect(checkAmount("-1", 18)).toMatch(/digits/);
    expect(checkAmount("0.0", 18)).toMatch(/greater than zero/);
    expect(checkAmount("1.1234567", 6)).toMatch(/6 decimal/);
  });
});

describe("exact comparison", () => {
  it("converts to base units without float error", () => {
    expect(toBaseUnits("0.1", 18) + toBaseUnits("0.2", 18)).toBe(toBaseUnits("0.3", 18));
    expect(toBaseUnits("1.5", 6)).toBe(BigInt(1_500_000));
  });

  it("compares balances exactly", () => {
    expect(cmpDecimal("0.30000000000000004", "0.3")).toBe(1);
    expect(cmpDecimal("2", "2.000")).toBe(0);
    expect(cmpDecimal("0.999999", "1", 6)).toBe(-1);
  });
});
