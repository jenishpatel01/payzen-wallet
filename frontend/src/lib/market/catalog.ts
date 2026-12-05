import type { NetworkId } from "@/lib/types";
import type { Cryptocurrency, MarketCategory } from "./types";

/**
 * The PAYZEN asset catalogue: at most 50 assets, never more.
 *
 * Every id was checked against CoinGecko's /coins/markets on 2026-12-01.
 * Only static facts live here (home network, native vs token, category).
 * Prices, supply and contract addresses are fetched at runtime; contract
 * addresses are never typed in by hand.
 *
 * An asset is buyable (simulated) only when one of its networks is a
 * network PAYZEN supports. Assets on other chains are shown with
 * market data only.
 */

export const MAX_CATALOGUE = 50;

/** The ten networks the multi-chain wallet is prepared for. */
export const SUPPORTED_NETWORKS: NetworkId[] = ["bitcoin", "ethereum", "bnb", "solana", "polygon", "arbitrum", "optimism", "base", "avalanche", "tron"];

const ORIGINAL = "2026-11-27"; // assets in the first PAYZEN release
const EXPANSION = "2026-12-01"; // multi-asset expansion

type Def = [id: string, symbol: string, name: string, kind: Cryptocurrency["kind"], networks: NetworkId[], categories: MarketCategory[], addedAt: string, homeChain?: string];

const DEFS: Def[] = [
  // Major
  ["bitcoin", "BTC", "Bitcoin", "native", ["bitcoin"], ["layer1"], ORIGINAL],
  ["ethereum", "ETH", "Ethereum", "native", ["ethereum", "base", "arbitrum", "optimism"], ["layer1"], ORIGINAL],
  ["binancecoin", "BNB", "BNB", "native", ["bnb"], ["layer1", "bnb-ecosystem"], EXPANSION],
  ["solana", "SOL", "Solana", "native", ["solana"], ["layer1"], ORIGINAL],
  ["ripple", "XRP", "XRP", "native", [], ["layer1"], EXPANSION, "XRP Ledger"],
  ["cardano", "ADA", "Cardano", "native", [], ["layer1"], EXPANSION, "Cardano"],
  ["dogecoin", "DOGE", "Dogecoin", "native", [], ["layer1", "meme"], EXPANSION, "Dogecoin"],
  ["tron", "TRX", "TRON", "native", ["tron"], ["layer1"], EXPANSION],
  ["avalanche-2", "AVAX", "Avalanche", "native", ["avalanche"], ["layer1"], EXPANSION],
  ["chainlink", "LINK", "Chainlink", "token", ["ethereum"], ["defi", "infrastructure"], ORIGINAL],
  ["polkadot", "DOT", "Polkadot", "native", [], ["layer1"], EXPANSION, "Polkadot"],
  ["litecoin", "LTC", "Litecoin", "native", [], ["layer1"], EXPANSION, "Litecoin"],
  ["bitcoin-cash", "BCH", "Bitcoin Cash", "native", [], ["layer1"], EXPANSION, "Bitcoin Cash"],
  ["stellar", "XLM", "Stellar", "native", [], ["layer1"], EXPANSION, "Stellar"],
  ["sui", "SUI", "Sui", "native", [], ["layer1"], EXPANSION, "Sui"],
  ["the-open-network", "TON", "Toncoin", "native", [], ["layer1"], EXPANSION, "TON"],
  ["near", "NEAR", "NEAR Protocol", "native", [], ["layer1"], EXPANSION, "NEAR"],
  ["uniswap", "UNI", "Uniswap", "token", ["ethereum"], ["defi"], EXPANSION],
  ["aave", "AAVE", "Aave", "token", ["ethereum"], ["defi"], ORIGINAL],
  ["cosmos", "ATOM", "Cosmos Hub", "native", [], ["layer1"], EXPANSION, "Cosmos Hub"],
  // Meme
  ["shiba-inu", "SHIB", "Shiba Inu", "token", ["ethereum"], ["meme"], EXPANSION],
  ["pepe", "PEPE", "Pepe", "token", ["ethereum"], ["meme"], EXPANSION],
  ["bonk", "BONK", "Bonk", "token", ["solana"], ["meme"], EXPANSION],
  ["floki", "FLOKI", "Floki", "token", ["ethereum", "bnb"], ["meme"], EXPANSION],
  ["dogwifcoin", "WIF", "dogwifhat", "token", ["solana"], ["meme"], EXPANSION],
  ["based-brett", "BRETT", "Brett", "token", ["base"], ["meme"], EXPANSION],
  ["popcat", "POPCAT", "Popcat", "token", ["solana"], ["meme"], EXPANSION],
  ["mog-coin", "MOG", "Mog Coin", "token", ["ethereum"], ["meme"], EXPANSION],
  ["turbo", "TURBO", "Turbo", "token", ["ethereum"], ["meme"], EXPANSION],
  ["baby-doge-coin", "BABYDOGE", "Baby Doge Coin", "token", ["bnb"], ["meme", "bnb-ecosystem"], EXPANSION],
  // BNB Smart Chain ecosystem
  ["pancakeswap-token", "CAKE", "PancakeSwap", "token", ["bnb"], ["defi", "bnb-ecosystem"], EXPANSION],
  ["venus", "XVS", "Venus", "token", ["bnb"], ["defi", "bnb-ecosystem"], EXPANSION],
  ["trust-wallet-token", "TWT", "Trust Wallet Token", "token", ["bnb"], ["bnb-ecosystem"], EXPANSION],
  ["first-digital-usd", "FDUSD", "First Digital USD", "token", ["bnb", "ethereum"], ["stablecoin", "bnb-ecosystem"], EXPANSION],
  ["lista", "LISTA", "Lista DAO", "token", ["bnb"], ["defi", "bnb-ecosystem"], EXPANSION],
  // Additional: stablecoins, scaling, DeFi, emerging
  ["tether", "USDT", "Tether", "token", ["ethereum", "tron", "bnb", "solana"], ["stablecoin"], ORIGINAL],
  ["usd-coin", "USDC", "USD Coin", "token", ["ethereum", "base", "solana", "arbitrum", "polygon"], ["stablecoin"], ORIGINAL],
  ["dai", "DAI", "Dai", "token", ["ethereum"], ["stablecoin", "defi"], EXPANSION],
  ["polygon-ecosystem-token", "POL", "Polygon", "native", ["polygon"], ["layer2"], ORIGINAL],
  ["arbitrum", "ARB", "Arbitrum", "token", ["arbitrum"], ["layer2"], ORIGINAL],
  ["optimism", "OP", "Optimism", "token", ["optimism"], ["layer2"], EXPANSION],
  ["lido-dao", "LDO", "Lido DAO", "token", ["ethereum"], ["defi"], EXPANSION],
  ["ethena", "ENA", "Ethena", "token", ["ethereum"], ["defi"], EXPANSION],
  ["ondo-finance", "ONDO", "Ondo", "token", ["ethereum"], ["defi"], EXPANSION],
  ["jupiter-exchange-solana", "JUP", "Jupiter", "token", ["solana"], ["defi"], EXPANSION],
  ["render-token", "RENDER", "Render", "token", ["solana"], ["infrastructure"], EXPANSION],
  ["injective-protocol", "INJ", "Injective", "native", [], ["layer1", "defi"], EXPANSION, "Injective"],
  ["aptos", "APT", "Aptos", "native", [], ["layer1"], EXPANSION, "Aptos"],
  ["hedera-hashgraph", "HBAR", "Hedera", "native", [], ["layer1"], EXPANSION, "Hedera"],
  ["filecoin", "FIL", "Filecoin", "native", [], ["infrastructure"], EXPANSION, "Filecoin"],
];

export const CATALOGUE: Cryptocurrency[] = DEFS.map(([id, symbol, name, kind, networks, categories, addedAt, homeChain]) => ({
  id,
  symbol,
  name,
  kind,
  networks,
  categories,
  addedAt,
  homeChain,
}));

if (CATALOGUE.length > MAX_CATALOGUE) throw new Error(`PAYZEN catalogue exceeds ${MAX_CATALOGUE} assets`);

export const CATALOGUE_IDS = CATALOGUE.map((c) => c.id);
const BY_ID = new Map(CATALOGUE.map((c) => [c.id, c]));
const BY_SYMBOL = new Map(CATALOGUE.map((c) => [c.symbol, c]));

export const getCoin = (id: string) => BY_ID.get(id) ?? null;
export const getCoinBySymbol = (symbol: string) => BY_SYMBOL.get(symbol.toUpperCase()) ?? null;

/** True when PAYZEN supports at least one network this asset lives on. */
export const isWalletSupported = (c: Cryptocurrency) => c.networks.some((n) => SUPPORTED_NETWORKS.includes(n));

/** Where the asset lives, in words, for labels. */
export function homeLabel(c: Cryptocurrency, networkName: (n: NetworkId) => string) {
  if (c.networks.length) return networkName(c.networks[0]);
  return c.homeChain ?? "Unsupported network";
}

/** Map CoinGecko platform ids to PAYZEN network ids. */
export const PLATFORM_TO_NETWORK: Record<string, NetworkId> = {
  ethereum: "ethereum",
  "binance-smart-chain": "bnb",
  solana: "solana",
  "polygon-pos": "polygon",
  "arbitrum-one": "arbitrum",
  "optimistic-ethereum": "optimism",
  base: "base",
  avalanche: "avalanche",
  tron: "tron",
};

export const CATEGORY_LABEL: Record<MarketCategory, string> = {
  layer1: "Layer 1",
  layer2: "Layer 2",
  defi: "DeFi",
  meme: "Meme",
  stablecoin: "Stablecoin",
  "bnb-ecosystem": "BNB Chain",
  infrastructure: "Infrastructure",
};
