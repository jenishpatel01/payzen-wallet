import { describe, expect, it } from "vitest";
import { checkDecimal, cleanDecimal } from "@/lib/portfolio-input";

describe("My Portfolio amount checks", () => {
  it("accepts exact decimals and strips thousands separators", () => {
    expect(cleanDecimal(" 1,250.50 ")).toBe("1250.50");
    expect(checkDecimal("1,250.50")).toBeNull();
    expect(checkDecimal("0.123456789012345678")).toBeNull();
  });

  it("refuses what the API would refuse", () => {
    expect(checkDecimal("")).toBe("Required");
    expect(checkDecimal("", { required: false })).toBeNull();
    expect(checkDecimal("1e3")).toMatch(/positive number/);
    expect(checkDecimal("-1")).toMatch(/positive number/);
    expect(checkDecimal("0.000")).toBe("Must be greater than zero");
    expect(checkDecimal("0.1234567890123456789")).toMatch(/positive number/);
  });

  it("lets only signed amounts go negative, never to zero", () => {
    expect(checkDecimal("-0.5", { signed: true })).toBeNull();
    expect(checkDecimal("0", { signed: true })).toBe("Must not be zero");
  });

  it("respects a currency's minor units", () => {
    expect(checkDecimal("1000.5", { dp: 0 })).toBe("No decimal places");
    expect(checkDecimal("1000.00", { dp: 0 })).toBeNull();
    expect(checkDecimal("10.505", { dp: 2 })).toBe("At most 2 decimal places");
  });
});
