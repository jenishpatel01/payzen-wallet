import type { TradeCurrency } from "./types";

/**
 * Formatting for live market values. Values are already in the display
 * currency (the API is asked for INR or USD directly), so no FX is applied.
 * INR uses Indian digit grouping (lakh / crore).
 */
const LOCALE: Record<TradeCurrency, string> = { INR: "en-IN", USD: "en-US" };
const nfCache = new Map<string, Intl.NumberFormat>();

function nf(key: string, make: () => Intl.NumberFormat) {
  let f = nfCache.get(key);
  if (!f) nfCache.set(key, (f = make()));
  return f;
}

/** Price with sensible precision: 2 dp normally, significant digits for sub-unit meme prices. */
export function formatPrice(value: number | null, currency: TradeCurrency) {
  if (value == null) return "—";
  const abs = Math.abs(value);
  if (abs > 0 && abs < 1) {
    const f = nf(`p-sig-${currency}`, () => new Intl.NumberFormat(LOCALE[currency], { style: "currency", currency, minimumSignificantDigits: 2, maximumSignificantDigits: 4 }));
    return f.format(value);
  }
  const f = nf(`p-${currency}`, () => new Intl.NumberFormat(LOCALE[currency], { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  return f.format(value);
}

/** Compact money for market cap / volume: ₹9.4L Cr is unreadable, so INR uses en-IN compact (e.g. ₹11.3T). */
export function formatCompactMoney(value: number | null, currency: TradeCurrency) {
  if (value == null) return "—";
  const f = nf(`c-${currency}`, () => new Intl.NumberFormat("en-US", { style: "currency", currency, notation: "compact", maximumFractionDigits: 2 }));
  return f.format(value);
}

/** Plain fiat amount for order summaries. */
export function formatMoney(value: number, currency: TradeCurrency, decimals = 2) {
  const f = nf(`m-${currency}-${decimals}`, () => new Intl.NumberFormat(LOCALE[currency], { style: "currency", currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  return f.format(value);
}

export function formatSupply(value: number | null, symbol?: string) {
  if (value == null) return "—";
  const f = nf("supply", () => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }));
  return symbol ? `${f.format(value)} ${symbol}` : f.format(value);
}

/** Crypto quantity with precision that scales with size (tiny meme amounts stay readable). */
export function formatCrypto(amount: number, symbol?: string) {
  const abs = Math.abs(amount);
  const max = abs >= 1_000_000 ? 0 : abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 6 : 8;
  const s = nf(`q-${max}`, () => new Intl.NumberFormat("en-US", { maximumFractionDigits: max })).format(amount);
  return symbol ? `${s} ${symbol}` : s;
}

export function currencySymbol(currency: TradeCurrency) {
  return currency === "INR" ? "₹" : "$";
}

/** "updated 2 min ago" from an ISO timestamp. */
export function freshness(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "time unknown";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}
