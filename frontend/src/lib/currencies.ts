/**
 * Fiat currency catalogue, the same list as backend/src/common/currencies.ts.
 * `decimals` is the ISO 4217 minor unit. Demo mode only has rates for DEMO_CURRENCIES.
 */
export const FIAT_CATALOGUE = [
  { code: "USD", name: "US Dollar", decimals: 2 },
  { code: "EUR", name: "Euro", decimals: 2 },
  { code: "GBP", name: "British Pound", decimals: 2 },
  { code: "INR", name: "Indian Rupee", decimals: 2 },
  { code: "AED", name: "UAE Dirham", decimals: 2 },
  { code: "JPY", name: "Japanese Yen", decimals: 0 },
  { code: "CAD", name: "Canadian Dollar", decimals: 2 },
  { code: "AUD", name: "Australian Dollar", decimals: 2 },
  { code: "CHF", name: "Swiss Franc", decimals: 2 },
  { code: "SGD", name: "Singapore Dollar", decimals: 2 },
  { code: "CNY", name: "Chinese Yuan", decimals: 2 },
  { code: "HKD", name: "Hong Kong Dollar", decimals: 2 },
  { code: "NZD", name: "New Zealand Dollar", decimals: 2 },
  { code: "SEK", name: "Swedish Krona", decimals: 2 },
  { code: "KRW", name: "South Korean Won", decimals: 0 },
] as const;

export type FiatCurrency = (typeof FIAT_CATALOGUE)[number]["code"];

/** The currencies the offline demo has (illustrative) rates for. */
export const DEMO_CURRENCIES: FiatCurrency[] = ["USD", "EUR", "GBP", "INR", "AED", "SGD"];

export const isFiatCurrency = (c: string): c is FiatCurrency => FIAT_CATALOGUE.some((f) => f.code === c);

export const currencyName = (c: FiatCurrency) => FIAT_CATALOGUE.find((f) => f.code === c)?.name ?? c;

export const currencyDecimals = (c: string) => FIAT_CATALOGUE.find((f) => f.code === c)?.decimals ?? 2;

/**
 * Formats an exact decimal string as money in its currency, using the currency's minor units.
 * Rounding is done on the digits (half-even is not needed for display: half-up, like a receipt).
 */
export function formatMoney(value: string | null | undefined, currency: string, opts: { signed?: boolean; compact?: boolean } = {}) {
  if (value === null || value === undefined || value === "") return "—";
  const dp = currencyDecimals(currency);
  const rounded = roundDecimalString(value, dp);
  const negative = rounded.startsWith("-");
  const abs = negative ? rounded.slice(1) : rounded;
  // Intl takes a decimal string exactly (no float conversion) when given a string.
  const nf = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: opts.compact ? "compact" : "standard",
    minimumFractionDigits: opts.compact ? 0 : dp,
    maximumFractionDigits: opts.compact ? 2 : dp,
  });
  const s = nf.format(abs as unknown as number);
  if (opts.signed) return `${negative ? "−" : "+"}${s}`;
  return negative && !/^0(\.0+)?$/.test(abs) ? `−${s}` : s;
}

/** Half-up rounding on decimal digits, no floats. "1.005", 2 → "1.01". */
export function roundDecimalString(value: string, dp: number): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m) return value;
  const [, sign, int, frac = ""] = m;
  const padded = (frac + "0".repeat(dp + 1)).slice(0, dp + 1);
  let digits = BigInt(int + padded.slice(0, dp));
  if (Number(padded[dp] ?? "0") >= 5) digits += BigInt(1);
  const s = digits.toString().padStart(dp + 1, "0");
  const out = dp ? `${s.slice(0, -dp)}.${s.slice(-dp)}` : s;
  return (sign && digits !== BigInt(0) ? "-" : "") + out;
}
