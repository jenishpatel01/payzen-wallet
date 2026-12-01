import type { NetworkId } from "@/lib/types";

/**
 * Market + multi-asset domain types.
 *
 * Catalogue facts (which network an asset lives on, whether PAYZEN supports
 * it) are static. Anything that changes (price, change, market cap, supply,
 * contract addresses) comes from the market-data API at runtime and is never
 * hardcoded.
 */

export type MarketCategory = "layer1" | "layer2" | "defi" | "meme" | "stablecoin" | "bnb-ecosystem" | "infrastructure";

/** Display currencies for markets, Buy and Sell. INR first, USD second. */
export type TradeCurrency = "INR" | "USD";

/** One entry in the PAYZEN asset catalogue (max 50). */
export interface Cryptocurrency {
  /** CoinGecko id, the key for every market-data call */
  id: string;
  /** Fallback label used only while live data is loading or unavailable */
  symbol: string;
  name: string;
  /** native = the chain's own coin; token = issued by a contract on a host chain */
  kind: "native" | "token";
  /**
   * Networks PAYZEN shows for this asset, primary first. For tokens these are
   * the host chains PAYZEN supports; the full live list with contract
   * addresses comes from the market-data API on the detail page.
   */
  networks: NetworkId[];
  /** Human label for the asset's home chain when PAYZEN doesn't support it (e.g. "XRP Ledger") */
  homeChain?: string;
  categories: MarketCategory[];
  /** Date the asset joined the PAYZEN catalogue (catalogue metadata, not a listing date) */
  addedAt: string;
}

/** A catalogue asset that lives on a network PAYZEN supports. */
export interface Token extends Cryptocurrency {
  kind: "token";
}

/** Live market snapshot for one asset, in the requested currency. */
export interface MarketData {
  id: string;
  symbol: string;
  name: string;
  image: string | null;
  currency: TradeCurrency;
  price: number | null;
  change1h: number | null;
  change24h: number | null;
  change7d: number | null;
  marketCap: number | null;
  marketCapRank: number | null;
  volume24h: number | null;
  circulatingSupply: number | null;
  maxSupply: number | null;
  totalSupply: number | null;
  high24h: number | null;
  low24h: number | null;
  /** 7-day hourly prices, oldest first (may be empty) */
  sparkline: number[];
  lastUpdated: string | null;
}

/** A contract deployment of a token on one platform, as reported by the data provider. */
export interface ContractDeployment {
  /** Provider platform id, e.g. "ethereum", "binance-smart-chain" */
  platform: string;
  /** PAYZEN network id when the platform is one PAYZEN supports */
  network: NetworkId | null;
  address: string;
  decimals: number | null;
}

export interface CoinProfile {
  id: string;
  description: string | null;
  homepage: string | null;
  genesisDate: string | null;
  contracts: ContractDeployment[];
}

export type ChartRange = "1H" | "24H" | "7D" | "1M" | "1Y" | "ALL";

export interface ChartPoint {
  t: number;
  price: number;
}

/** Envelope every /api/market response uses, so the UI can be honest about freshness. */
export interface MarketEnvelope<T> {
  data: T;
  source: "coingecko";
  asOf: string;
  /** true when the provider failed and a cached copy was served */
  stale: boolean;
}

/** One asset in a wallet, valued for the multi-chain views. */
export interface WalletAsset {
  symbol: string;
  network: NetworkId;
  amount: number;
  valueUsd: number;
}
