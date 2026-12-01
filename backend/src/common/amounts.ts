import { Decimal } from "decimal.js";
import { ErrorCode, unprocessable } from "./errors.js";

/**
 * Exact amount handling. On-chain values are integers in base units (bigint).
 * Human amounts travel as decimal strings. Floating point is never used.
 */

Decimal.set({ precision: 80, rounding: Decimal.ROUND_DOWN });

/** "1.5" + 6 decimals → 1500000n. Rejects more fractional digits than the asset supports. */
export function toBaseUnits(amount: string, decimals: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!m?.[1]) throw unprocessable(ErrorCode.INVALID_AMOUNT, "Amount must be a positive decimal string");
  const whole = m[1];
  const frac = m[2] ?? "";
  if (frac.length > decimals)
    throw unprocessable(ErrorCode.INVALID_AMOUNT, `This asset supports at most ${decimals} decimal places`);
  return BigInt(whole + frac.padEnd(decimals, "0"));
}

/** 1500000n + 6 decimals → "1.5" (no trailing zeros, no exponent). */
export function fromBaseUnits(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const s = abs.toString().padStart(decimals + 1, "0");
  const whole = decimals ? s.slice(0, -decimals) : s;
  const frac = decimals ? s.slice(-decimals).replace(/0+$/, "") : "";
  return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/** Prisma Decimal / string / bigint → bigint (base-unit columns are integral). */
export function decToBigInt(value: { toFixed(): string } | string | bigint | null | undefined): bigint | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value;
  const s = typeof value === "string" ? value : value.toFixed();
  if (!/^-?\d+$/.test(s)) throw new Error(`Non-integral base-unit value: ${s}`);
  return BigInt(s);
}

export const bigToDec = (value: bigint) => new Decimal(value.toString());

/** Fiat value of a base-unit amount at a price, as an exact decimal string with 2–8 dp. */
export function fiatValue(baseUnits: bigint, decimals: number, price: Decimal.Value): Decimal {
  return new Decimal(baseUnits.toString()).div(new Decimal(10).pow(decimals)).mul(price);
}

export const money = (d: Decimal, dp = 2) => d.toDecimalPlaces(dp, Decimal.ROUND_HALF_EVEN).toFixed(dp);

export const MAX_UINT256 = (1n << 256n) - 1n;

export { Decimal };
