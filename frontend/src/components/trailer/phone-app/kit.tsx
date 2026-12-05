/* eslint-disable @next/next/no-img-element -- frame capture needs eager, already-decoded images */
import type { CSSProperties, ReactNode } from "react";

/**
 * DOM port of the PAYZEN mobile app's design system (mobile/src/theme/tokens.ts,
 * components/ui/*). Values are copied from the Expo app so the screens in the
 * trailer phone match what the app actually renders. Dark theme (the app's primary).
 */

export const c = {
  bg: "#101313",
  surface: "#151A19",
  surfaceRaised: "#1B2220",
  surfaceHigh: "#252E2B",
  border: "rgba(245,247,246,0.07)",
  borderStrong: "rgba(245,247,246,0.14)",
  text: "#F5F7F6",
  textSecondary: "#A6B0AC",
  textTertiary: "#6F7A76",
  accent: "#00C987",
  accentSoft: "rgba(0,201,135,0.13)",
  onAccent: "#101313",
  positive: "#00C987",
  negative: "#F2666F",
  negativeSoft: "rgba(242,102,111,0.13)",
  warning: "#F2B544",
  warningSoft: "rgba(242,181,68,0.13)",
  info: "#8CB8FF",
} as const;
export type ColorKey = keyof typeof c;

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radius = { xs: 6, sm: 10, md: 14, lg: 18, xl: 24, pill: 999 } as const;
export const HAIR = 0.5;
export const INSET_TOP = 59;
export const INSET_BOTTOM = 34;

const SANS = "var(--font-trailer-sans)";
export const MONO = "var(--font-trailer-mono)";

export const type = {
  balance: { fontSize: 36, lineHeight: "42px", fontWeight: 600, letterSpacing: -0.8 },
  title1: { fontSize: 24, lineHeight: "30px", fontWeight: 700, letterSpacing: -0.4 },
  title2: { fontSize: 19, lineHeight: "25px", fontWeight: 600, letterSpacing: -0.2 },
  title3: { fontSize: 16, lineHeight: "22px", fontWeight: 600 },
  body: { fontSize: 15, lineHeight: "21px", fontWeight: 500 },
  small: { fontSize: 13, lineHeight: "18px", fontWeight: 500 },
  caption: { fontSize: 12, lineHeight: "16px", fontWeight: 500 },
  micro: { fontSize: 11, lineHeight: "14px", fontWeight: 600, letterSpacing: 0.6 },
  mono: { fontSize: 14, lineHeight: "20px", fontWeight: 400, fontFamily: MONO },
  monoSmall: { fontSize: 12, lineHeight: "16px", fontWeight: 400, fontFamily: MONO },
} as const;
export type TypeVariant = keyof typeof type;

export function Txt({ v = "body", col = "text", tabular, center, style, children }: { v?: TypeVariant; col?: ColorKey; tabular?: boolean; center?: boolean; style?: CSSProperties; children: ReactNode }) {
  return (
    <div
      style={{
        fontFamily: SANS,
        ...type[v],
        color: c[col],
        fontVariantNumeric: tabular ? "tabular-nums" : undefined,
        textAlign: center ? "center" : undefined,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ background: c.surface, borderRadius: radius.lg, border: `${HAIR}px solid ${c.border}`, padding: space.lg, ...style }}>{children}</div>;
}

/* ───────────────────────── Sample data (mobile/src/data/preview.ts) ───────────────────────── */

export interface Holding {
  key: string;
  symbol: string;
  name: string;
  networkId: string;
  networkName: string;
  balance: string;
  price: number;
  change24h: number;
}

const NET: Record<string, string> = { ethereum: "Ethereum", base: "Base", arbitrum: "Arbitrum One", polygon: "Polygon", solana: "Solana", bitcoin: "Bitcoin" };
const PRICE: Record<string, [number, number]> = {
  BTC: [97412.3, 1.84],
  ETH: [3051.27, 2.36],
  SOL: [182.4, -1.12],
  USDC: [1.0, 0.0],
  ARB: [0.81, -3.05],
  LINK: [18.92, 4.21],
  POL: [0.52, 0.64],
};
const NAMES: Record<string, string> = { BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", USDC: "USD Coin", ARB: "Arbitrum", LINK: "Chainlink", POL: "Polygon" };
const RAW: [string, string, string][] = [
  ["ETH", "ethereum", "6.4821"],
  ["BTC", "bitcoin", "0.3412"],
  ["USDC", "base", "8420.50"],
  ["ETH", "base", "1.2"],
  ["LINK", "ethereum", "240"],
  ["ARB", "arbitrum", "3150"],
  ["SOL", "solana", "92.415"],
  ["USDC", "solana", "12500"],
  ["POL", "polygon", "4100"],
  ["SOL", "solana", "0.0042"],
];

export const HOLDINGS: Holding[] = RAW.map(([symbol, networkId, balance], i) => ({
  key: `${symbol}:${networkId}:${i}`,
  symbol,
  name: NAMES[symbol] ?? symbol,
  networkId,
  networkName: NET[networkId] ?? networkId,
  balance,
  price: PRICE[symbol]![0],
  change24h: PRICE[symbol]![1],
}))
  .map((h) => ({ h, v: value(h) }))
  .sort((a, b) => b.v - a.v)
  .map((x) => x.h);

export function value(h: Holding) {
  return Math.round(Number(h.balance) * h.price * 100) / 100;
}

export const TOTAL = HOLDINGS.reduce((s, h) => s + value(h), 0);
const BEFORE = HOLDINGS.reduce((s, h) => s + value(h) / (1 + h.change24h / 100), 0);
export const CHANGE_VALUE = TOTAL - BEFORE;
export const CHANGE_PCT = (CHANGE_VALUE / BEFORE) * 100;

export const ETH_MAIN = HOLDINGS.find((h) => h.symbol === "ETH" && h.networkId === "ethereum")!;
export const FROM_ADDRESS = "0x7a3F9e2B41c8D05e6A1f3b92C4d8E70a5B6c19D2";
/** Fictional recipient for the simulated transfer (not a real person's address). */
export const TO_ADDRESS = "0x4B2e9C7d1A0f5E83b6D2c9F04a7E1B35dC8f6A92";
export const SEND_AMOUNT = "1.25";
export const FEE = "0.00042";
export const FEE_MAX = "0.00061";

export const CONTACTS = [
  { name: "Riya Kapoor", sub: "@riya" },
  { name: "Kabir Shah", sub: "@kabir.eth" },
  { name: "Meera Iyer", sub: "@meera" },
];

/* ───────────────────────── Formatting (mobile/src/lib/format.ts) ───────────────────────── */

const group = (int: string) => int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export function fiat(v: number, dp = 2) {
  const neg = v < 0;
  const [i, f] = Math.abs(v).toFixed(dp).split(".");
  return `${neg ? "−" : ""}$${group(i!)}${f ? `.${f}` : ""}`;
}
export function token(v: string, symbol?: string) {
  const [i = "0", f = ""] = v.split(".");
  const maxDp = i === "0" ? 6 : i.length > 3 ? 2 : 4;
  const fr = f.slice(0, maxDp).replace(/0+$/, "");
  return `${group(i)}${fr ? `.${fr}` : ""}${symbol ? ` ${symbol}` : ""}`;
}
export const pct = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(2)}%`;
export const shortAddress = (a: string, head = 6, tail = 4) => `${a.slice(0, head)}…${a.slice(-tail)}`;

/* ───────────────────────── Logos (public/logos, shared with the website) ───────────────────────── */

const LOGO: Record<string, string> = { BTC: "btc", ETH: "eth", SOL: "sol", USDC: "usdc", USDT: "usdt", ARB: "arb", POL: "pol", LINK: "link", AAVE: "aave" };
const NET_LOGO: Record<string, string> = { ethereum: "eth", base: "base", arbitrum: "arb", polygon: "pol", solana: "sol", bitcoin: "btc" };

/** Token logo with the network badge bottom-right (mobile/src/components/wallet/AssetIcon.tsx). */
export function AssetIcon({ symbol, networkId, size = 40 }: { symbol: string; networkId?: string; size?: number }) {
  const badge = Math.round(size * 0.42);
  const same = networkId && (networkId.startsWith(symbol.toLowerCase()) || (symbol === "ETH" && networkId.startsWith("ethereum")) || (symbol === "BTC" && networkId === "bitcoin") || (symbol === "SOL" && networkId === "solana"));
  const net = networkId ? NET_LOGO[networkId] : undefined;
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <img src={`/logos/${LOGO[symbol] ?? "eth"}.png`} alt="" style={{ width: size, height: size, borderRadius: size / 2, display: "block" }} />
      {net && !same ? (
        <div style={{ position: "absolute", right: -3, bottom: -3, width: badge + 4, height: badge + 4, borderRadius: (badge + 4) / 2, background: c.bg, display: "grid", placeItems: "center" }}>
          <img src={`/logos/${net}.png`} alt="" style={{ width: badge, height: badge, borderRadius: badge / 2, display: "block" }} />
        </div>
      ) : null}
    </div>
  );
}

/** Deterministic sample curve (same generator as previewSeries in the app; geometry only). */
export function sampleSeries(n: number, vol: number, seed = 7) {
  let x = seed * 9973 + n;
  const rand = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  const vals = [1];
  for (let i = 1; i < n; i++) vals.push(vals[i - 1]! * (1 + (rand() - 0.47) * 2 * vol));
  return vals;
}

export function chartPath(vals: number[], w: number, h: number) {
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const pad = 6;
  const xy = vals.map((v, i) => [(i / (vals.length - 1)) * w, pad + (1 - (v - min) / span) * (h - pad * 2)] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return { line, area: `${line} L${w} ${h} L0 ${h} Z` };
}
