/**
 * Display formatting for money and tokens, done on decimal STRINGS.
 * Amounts arrive from the API as exact strings ({ base, formatted }); they are
 * never parsed into JS floats for arithmetic. Totals use bigint cents.
 */
import { currencyDecimals, type FiatCurrency as Currency } from "@/lib/currencies";

const SYMBOL: Record<Currency, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  INR: "₹",
  AED: "AED ",
  JPY: "¥",
  CAD: "CA$",
  AUD: "A$",
  CHF: "CHF ",
  SGD: "S$",
  CNY: "CN¥",
  HKD: "HK$",
  NZD: "NZ$",
  SEK: "SEK ",
  KRW: "₩",
};
export const MASK = "••••••";

const groupInt = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

function split(value: string) {
  const neg = value.trim().startsWith("-");
  const [i = "0", f = ""] = value.trim().replace(/^[-+]/, "").split(".");
  return { neg, int: i.replace(/^0+(?=\d)/, "") || "0", frac: f };
}

/** Round half-up a decimal string to `dp` places, purely on digits. */
export function roundDecimal(value: string, dp: number): string {
  const { neg, int, frac } = split(value);
  const padded = (frac + "0".repeat(dp + 1)).slice(0, dp + 1);
  let digits = BigInt(int + padded.slice(0, dp));
  if (Number(padded[dp] ?? "0") >= 5) digits += 1n;
  const s = digits.toString().padStart(dp + 1, "0");
  const out = dp ? `${s.slice(0, -dp)}.${s.slice(-dp)}` : s;
  return (neg && digits !== 0n ? "-" : "") + out;
}

/** "$186,942.89". null → em dash (value unknown, never zero-filled). */
export function fiat(value: string | null | undefined, currency: Currency = "USD", opts: { privacy?: boolean; dp?: number } = {}) {
  if (opts.privacy) return `${SYMBOL[currency]}${MASK}`;
  if (value === null || value === undefined || value === "") return "—";
  const r = roundDecimal(value, opts.dp ?? currencyDecimals(currency));
  const { neg, int, frac } = split(r);
  return `${neg ? "−" : ""}${SYMBOL[currency]}${groupInt(int)}${frac ? `.${frac}` : ""}`;
}

/** Token amount, truncated (not rounded up) to `maxDp` significant decimals. */
export function token(value: string | null | undefined, symbol?: string, opts: { privacy?: boolean; maxDp?: number } = {}) {
  if (opts.privacy) return `${MASK}${symbol ? ` ${symbol}` : ""}`;
  if (value === null || value === undefined) return "—";
  const { neg, int, frac } = split(value);
  const maxDp = opts.maxDp ?? (int === "0" ? 6 : int.length > 3 ? 2 : 4);
  const f = frac.slice(0, maxDp).replace(/0+$/, "");
  const shown = `${neg ? "−" : ""}${groupInt(int)}${f ? `.${f}` : ""}`;
  const tiny = int === "0" && !f && /[1-9]/.test(frac);
  return `${tiny ? "<0.000001" : shown}${symbol ? ` ${symbol}` : ""}`;
}

/** "+1.62%" / "−0.40%" from a percentage string. */
export function pct(value: string | null | undefined) {
  if (value === null || value === undefined) return "—";
  const r = roundDecimal(value, 2);
  const neg = r.startsWith("-");
  return `${neg ? "−" : "+"}${r.replace(/^-/, "")}%`;
}

export const isNegative = (v: string | null | undefined) => !!v && v.trim().startsWith("-") && /[1-9]/.test(v);

/** Exact sum of money strings via bigint (8 decimal places of precision). */
export function sumMoney(values: (string | null | undefined)[]): string {
  const SCALE = 8;
  let total = 0n;
  for (const v of values) {
    if (!v) continue;
    const { neg, int, frac } = split(v);
    const n = BigInt(int + (frac + "0".repeat(SCALE)).slice(0, SCALE));
    total += neg ? -n : n;
  }
  const neg = total < 0n;
  const s = (neg ? -total : total).toString().padStart(SCALE + 1, "0");
  return `${neg ? "-" : ""}${s.slice(0, -SCALE)}.${s.slice(-SCALE)}`;
}

/** Multiply a decimal string by another (price × amount) exactly, returning `dp` places. */
export function mulDecimal(a: string, b: string, dp = 2): string {
  const A = split(a);
  const B = split(b);
  const prod = BigInt(A.int + A.frac) * BigInt(B.int + B.frac);
  const scale = A.frac.length + B.frac.length;
  const s = prod.toString().padStart(scale + 1, "0");
  const raw = scale ? `${s.slice(0, -scale)}.${s.slice(-scale)}` : s;
  return roundDecimal((A.neg !== B.neg ? "-" : "") + raw, dp);
}

export const shortAddress = (a: string, head = 6, tail = 4) => (a.length > head + tail + 1 ? `${a.slice(0, head)}…${a.slice(-tail)}` : a);

export function timeAgo(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso);
  const key = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (key(d) === key(now)) return "Today";
  if (key(d) === key(y)) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export const clockTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** Valid positive decimal input with at most `decimals` places (no exponent, no sign). */
export function isValidAmountInput(s: string, decimals: number) {
  return new RegExp(`^(?:0|[1-9]\\d*)(?:\\.\\d{0,${decimals}})?$`).test(s) || s === "";
}

/** Compare two non-negative decimal strings: -1, 0, 1. */
export function cmpDecimal(a: string, b: string) {
  const A = split(a);
  const B = split(b);
  const len = Math.max(A.frac.length, B.frac.length);
  const x = BigInt(A.int + A.frac.padEnd(len, "0"));
  const y = BigInt(B.int + B.frac.padEnd(len, "0"));
  return x < y ? -1 : x > y ? 1 : 0;
}

/** amount × (pct/100) truncated to `decimals` (for 25/50/75/Max shortcuts). */
export function fraction(amount: string, pctInt: number, decimals: number) {
  const A = split(amount);
  const units = BigInt(A.int + (A.frac + "0".repeat(decimals)).slice(0, decimals));
  const part = (units * BigInt(pctInt)) / 100n;
  const s = part.toString().padStart(decimals + 1, "0");
  const out = decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}` : s;
  return out.includes(".") ? out.replace(/0+$/, "").replace(/\.$/, "") : out;
}

/** Market price: cents from 1 upwards, otherwise enough places for 4 significant digits (meme coins). */
export function price(value: string | null | undefined, currency: Currency = "USD") {
  if (value === null || value === undefined || value === "") return "—";
  const { int, frac } = split(value);
  const zeros = frac.length - frac.replace(/^0+/, "").length;
  return fiat(value, currency, { dp: int !== "0" ? 2 : Math.min(zeros + 4, 12) });
}

/** "$933.4B" for market caps and volumes. */
export function compactFiat(value: string | null | undefined, currency: Currency = "USD") {
  if (value === null || value === undefined || value === "") return "—";
  const digits = split(value).int.length;
  const unit = digits > 12 ? { shift: 12, name: "T" } : digits > 9 ? { shift: 9, name: "B" } : digits > 6 ? { shift: 6, name: "M" } : null;
  if (!unit) return fiat(value, currency);
  const { int } = split(value);
  const scaled = `${int.slice(0, -unit.shift)}.${int.slice(-unit.shift)}`;
  return `${fiat(scaled, currency, { dp: 1 })}${unit.name}`;
}
