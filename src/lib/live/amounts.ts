/**
 * Exact decimal-string helpers for amounts the user types. Money is never
 * compared as a JS float: "0.1 + 0.2" style errors would let a user send
 * more than their balance or block a valid Max.
 */

/** A positive decimal with at most `decimals` fraction digits (no exponents, no signs). */
export function checkAmount(input: string, decimals: number): string | null {
  const s = input.trim();
  if (!s) return "Enter an amount.";
  if (!/^\d+(\.\d+)?$/.test(s)) return "Use digits and an optional decimal point only.";
  const frac = s.split(".")[1] ?? "";
  if (frac.length > decimals) return `This asset allows at most ${decimals} decimal places.`;
  if (/^0+(\.0+)?$/.test(s)) return "Enter an amount greater than zero.";
  return null;
}

/** Decimal string → bigint in base units (assumes a valid input). */
export function toBaseUnits(s: string, decimals: number): bigint {
  const [whole, frac = ""] = s.trim().split(".");
  return BigInt(whole || "0") * BigInt(10) ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** -1, 0, 1 comparing two decimal strings exactly. */
export function cmpDecimal(a: string, b: string, decimals = 18): -1 | 0 | 1 {
  const x = toBaseUnits(a, decimals);
  const y = toBaseUnits(b, decimals);
  return x === y ? 0 : x < y ? -1 : 1;
}
