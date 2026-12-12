import { BACKEND_ENABLED } from "@/lib/api/client";
import { currencyDecimals, type FiatCurrency } from "@/lib/currencies";
import { liveRate } from "@/lib/live/fx";

/**
 * Illustrative USD rates for the offline demo only. Live mode never uses them: it scales by the
 * provider rate from /fx/rates, and shows USD when there is none (see displayRate).
 */
const DEMO_FX: Partial<Record<FiatCurrency, number>> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  INR: 84.3,
  AED: 3.67,
  SGD: 1.34,
};

const fiatCache = new Map<string, Intl.NumberFormat>();

/**
 * The rate used to show a USD amount in `currency`. When no real rate is known (live mode) or no
 * demo rate exists (demo mode), the amount is shown unconverted in USD instead of guessing.
 */
export function displayRate(currency: FiatCurrency): { rate: number; currency: FiatCurrency } {
  const rate = BACKEND_ENABLED ? liveRate(currency) : (DEMO_FX[currency] ?? null);
  return rate === null ? { rate: 1, currency: "USD" } : { rate, currency };
}

export function formatFiat(
  usd: number,
  currency: FiatCurrency = "USD",
  opts: { compact?: boolean; decimals?: number; signed?: boolean } = {},
) {
  const shown = displayRate(currency);
  currency = shown.currency;
  const value = usd * shown.rate;
  const dp = opts.decimals ?? currencyDecimals(currency);
  const key = `${currency}-${opts.compact}-${dp}`;
  let nf = fiatCache.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      notation: opts.compact ? "compact" : "standard",
      minimumFractionDigits: opts.compact ? 0 : dp,
      maximumFractionDigits: opts.compact ? 2 : dp,
    });
    fiatCache.set(key, nf);
  }
  const s = nf.format(Math.abs(value));
  if (opts.signed) return `${value >= 0 ? "+" : "−"}${s}`;
  return value < 0 ? `−${s}` : s;
}

export function formatAmount(amount: number, symbol?: string, maxDecimals?: number) {
  const abs = Math.abs(amount);
  const decimals = maxDecimals ?? (abs >= 1000 ? 2 : abs >= 1 ? 4 : 6);
  const s = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(amount);
  return symbol ? `${s} ${symbol}` : s;
}

export function formatPercent(value: number, signed = true) {
  const s = `${Math.abs(value).toFixed(2)}%`;
  if (!signed) return s;
  return `${value >= 0 ? "+" : "−"}${s}`;
}

export function shortAddress(address: string, lead = 6, tail = 4) {
  if (address.length <= lead + tail + 1) return address;
  return `${address.slice(0, lead)}…${address.slice(-tail)}`;
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });

export function timeAgo(iso: string, now = Date.now()) {
  const diff = (new Date(iso).getTime() - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return "just now";
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86_400 * 30) return rtf.format(Math.round(diff / 86_400), "day");
  return formatDate(iso);
}

export function formatDate(iso: string, withTime = false) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(new Date(iso));
}

export function formatDuration(seconds: number) {
  if (seconds < 60) return `~${Math.max(1, Math.round(seconds))}s`;
  if (seconds < 3600) return `~${Math.round(seconds / 60)} min`;
  return `~${(seconds / 3600).toFixed(1)} h`;
}
