import { currencyDecimals, type FiatCurrency } from "@/lib/currencies";

/** Same shapes the API accepts: decimal strings, up to 24 integer and 18 fractional digits. */
const DECIMAL = /^\d{1,24}(\.\d{1,18})?$/;
const SIGNED = /^-?\d{1,24}(\.\d{1,18})?$/;
const isZero = (s: string) => /^-?0*(\.0*)?$/.test(s);

export type HoldingInput = { kind: "CRYPTO"; marketId: string | null; quantity: string; price: string } | { kind: "FIAT"; currency: FiatCurrency; quantity: string };

/** What's wrong with a new holding, in words for the form, or null if it can be sent. */
export function holdingInputError(input: HoldingInput): string | null {
  const q = input.quantity.trim();
  if (input.kind === "CRYPTO" && !input.marketId) return "Choose an asset";
  if (!DECIMAL.test(q) || isZero(q)) return "Enter a quantity greater than zero";
  if (input.kind === "FIAT") {
    const dp = currencyDecimals(input.currency);
    if ((q.split(".")[1] ?? "").replace(/0+$/, "").length > dp) return dp === 0 ? `${input.currency} has no decimal places` : `${input.currency} has ${dp} decimal places`;
  } else if (input.price.trim() && !DECIMAL.test(input.price.trim())) return "Enter the price as a number";
  return null;
}

/** What's wrong with a ledger entry, or null. Only adjustments may be negative; a sale needs its price. */
export function entryInputError(type: string, quantity: string, price: string): string | null {
  const q = quantity.trim();
  if (!(type === "ADJUSTMENT" ? SIGNED : DECIMAL).test(q) || isZero(q)) return "Enter a valid amount";
  if (type === "SELL" && !DECIMAL.test(price.trim())) return "A sale needs its price";
  if (price.trim() && !DECIMAL.test(price.trim())) return "Enter the price as a number";
  return null;
}
