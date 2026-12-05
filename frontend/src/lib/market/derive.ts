import { CATALOGUE, isWalletSupported } from "./catalog";
import type { Cryptocurrency, MarketData } from "./types";

/** Catalogue entry joined with its live snapshot (snapshot may be missing). */
export interface MarketRow {
  coin: Cryptocurrency;
  market: MarketData | null;
  /** Live name/symbol win over catalogue fallbacks (e.g. a ticker rebrand) */
  name: string;
  symbol: string;
  buyable: boolean;
}

export function joinRows(byId: Map<string, MarketData>): MarketRow[] {
  return CATALOGUE.map((coin) => {
    const market = byId.get(coin.id) ?? null;
    return { coin, market, name: market?.name ?? coin.name, symbol: market?.symbol || coin.symbol, buyable: isWalletSupported(coin) };
  });
}

export type MarketTab =
  | "all"
  | "favorites"
  | "trending"
  | "gainers"
  | "losers"
  | "market-cap"
  | "recent"
  | "meme"
  | "layer1"
  | "defi"
  | "stablecoin"
  | "bnb-ecosystem";

export const MARKET_TABS: { value: MarketTab; label: string }[] = [
  { value: "all", label: "All assets" },
  { value: "favorites", label: "Favourites" },
  { value: "trending", label: "Trending" },
  { value: "gainers", label: "Top gainers" },
  { value: "losers", label: "Top losers" },
  { value: "market-cap", label: "Market cap" },
  { value: "recent", label: "Recently added" },
  { value: "meme", label: "Meme" },
  { value: "layer1", label: "Layer 1" },
  { value: "defi", label: "DeFi" },
  { value: "stablecoin", label: "Stablecoins" },
  { value: "bnb-ecosystem", label: "BNB Chain" },
];

const byCap = (a: MarketRow, b: MarketRow) => (b.market?.marketCap ?? -1) - (a.market?.marketCap ?? -1);
const ch = (r: MarketRow) => r.market?.change24h ?? null;

/** Rows for a tab plus a one-line explanation of how the list was built. */
export function selectTab(rows: MarketRow[], tab: MarketTab, opts: { favorites: string[]; trending: string[] | undefined }): { rows: MarketRow[]; basis: string } {
  switch (tab) {
    case "favorites":
      return { rows: rows.filter((r) => opts.favorites.includes(r.coin.id)).sort(byCap), basis: "Your favourites, by market cap." };
    case "trending": {
      if (opts.trending?.length) {
        const order = new Map(opts.trending.map((id, i) => [id, i]));
        const hits = rows.filter((r) => order.has(r.coin.id)).sort((a, b) => order.get(a.coin.id)! - order.get(b.coin.id)!);
        if (hits.length) return { rows: hits, basis: "Catalogue assets among CoinGecko's most-searched coins in the last 24 hours." };
      }
      // Fallback: turnover (24h volume relative to market cap), a real activity signal.
      const turnover = (r: MarketRow) => (r.market?.volume24h && r.market.marketCap ? r.market.volume24h / r.market.marketCap : -1);
      return { rows: rows.filter((r) => turnover(r) > 0 && !r.coin.categories.includes("stablecoin")).sort((a, b) => turnover(b) - turnover(a)).slice(0, 12), basis: "Highest 24h trading volume relative to market cap." };
    }
    case "gainers":
      return { rows: rows.filter((r) => (ch(r) ?? 0) > 0).sort((a, b) => ch(b)! - ch(a)!), basis: "Biggest 24h price rises in the catalogue." };
    case "losers":
      return { rows: rows.filter((r) => (ch(r) ?? 0) < 0).sort((a, b) => ch(a)! - ch(b)!), basis: "Biggest 24h price falls in the catalogue." };
    case "market-cap":
      return { rows: [...rows].sort(byCap), basis: "Largest market capitalisation first." };
    case "recent": {
      const latest = rows.reduce((d, r) => (r.coin.addedAt > d ? r.coin.addedAt : d), "");
      return { rows: rows.filter((r) => r.coin.addedAt === latest).sort(byCap), basis: "Assets added to PAYZEN in the latest catalogue update." };
    }
    case "meme":
    case "layer1":
    case "defi":
    case "stablecoin":
    case "bnb-ecosystem":
      return { rows: rows.filter((r) => r.coin.categories.includes(tab)).sort(byCap), basis: "" };
    default:
      return { rows: [...rows].sort(byCap), basis: "" };
  }
}

export function searchRows(rows: MarketRow[], q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return rows;
  return rows.filter((r) => r.name.toLowerCase().includes(s) || r.symbol.toLowerCase().includes(s) || r.coin.symbol.toLowerCase().includes(s) || r.coin.id.includes(s));
}

/**
 * Risk indicators for volatile assets, computed only from live market data.
 * There is no "safe" or "low risk" outcome: meme coins start at High.
 */
export interface RiskIndicator {
  level: "High" | "Very high";
  factors: string[];
}

export function memeRisk(m: MarketData | null): RiskIndicator {
  const factors: string[] = [];
  if (!m) return { level: "High", factors: ["Live market data unavailable"] };
  if (m.marketCapRank == null || m.marketCapRank > 300) factors.push("Small market cap");
  if (m.volume24h != null && m.marketCap) {
    const turnover = m.volume24h / m.marketCap;
    if (turnover < 0.02) factors.push("Thin trading volume");
  }
  if (m.change24h != null && Math.abs(m.change24h) >= 10) factors.push("Large 24h swing");
  if (m.change7d != null && Math.abs(m.change7d) >= 25) factors.push("Large 7-day swing");
  return { level: factors.length >= 2 ? "Very high" : "High", factors };
}
