/**
 * Coins listed in the app's Market view. Market data only: being listed here does not mean a PAYZEN
 * wallet can hold the coin (that is the supported-asset registry).
 *
 * The same ids as the website's catalogue (frontend/src/lib/market/catalog.ts), checked against
 * CoinGecko's /coins/markets on 2026-12-01. Symbols, names, prices and logos come from the provider.
 */
export type MarketCategory = "layer1" | "layer2" | "defi" | "meme" | "stablecoin" | "bnb-ecosystem" | "infrastructure";

export const MARKET_CATALOGUE: Record<string, MarketCategory[]> = {
  bitcoin: ["layer1"],
  ethereum: ["layer1"],
  binancecoin: ["layer1", "bnb-ecosystem"],
  solana: ["layer1"],
  ripple: ["layer1"],
  cardano: ["layer1"],
  dogecoin: ["layer1", "meme"],
  tron: ["layer1"],
  "avalanche-2": ["layer1"],
  chainlink: ["defi", "infrastructure"],
  polkadot: ["layer1"],
  litecoin: ["layer1"],
  "bitcoin-cash": ["layer1"],
  stellar: ["layer1"],
  sui: ["layer1"],
  "the-open-network": ["layer1"],
  near: ["layer1"],
  uniswap: ["defi"],
  aave: ["defi"],
  cosmos: ["layer1"],
  "shiba-inu": ["meme"],
  pepe: ["meme"],
  bonk: ["meme"],
  floki: ["meme"],
  dogwifcoin: ["meme"],
  "based-brett": ["meme"],
  popcat: ["meme"],
  "mog-coin": ["meme"],
  turbo: ["meme"],
  "baby-doge-coin": ["meme", "bnb-ecosystem"],
  "pancakeswap-token": ["defi", "bnb-ecosystem"],
  venus: ["defi", "bnb-ecosystem"],
  "trust-wallet-token": ["bnb-ecosystem"],
  "first-digital-usd": ["stablecoin", "bnb-ecosystem"],
  lista: ["defi", "bnb-ecosystem"],
  tether: ["stablecoin"],
  "usd-coin": ["stablecoin"],
  dai: ["stablecoin", "defi"],
  "polygon-ecosystem-token": ["layer2"],
  arbitrum: ["layer2"],
  optimism: ["layer2"],
  "lido-dao": ["defi"],
  ethena: ["defi"],
  "ondo-finance": ["defi"],
  "jupiter-exchange-solana": ["defi"],
  "render-token": ["infrastructure"],
  "injective-protocol": ["layer1", "defi"],
  aptos: ["layer1"],
  "hedera-hashgraph": ["layer1"],
  filecoin: ["infrastructure"],
};

export const isListed = (id: string) => Object.hasOwn(MARKET_CATALOGUE, id);

/**
 * Which listed coin a wallet asset is, by symbol. Only ever applied to verified registry assets:
 * anyone can name their own token "ETH".
 */
export const MARKET_ID_BY_SYMBOL: Record<string, string> = {
  BTC: "bitcoin",
  ETH: "ethereum",
  BNB: "binancecoin",
  SOL: "solana",
  TRX: "tron",
  POL: "polygon-ecosystem-token",
  AVAX: "avalanche-2",
  USDC: "usd-coin",
  USDT: "tether",
  LINK: "chainlink",
};

export const marketIdFor = (asset: { symbol: string; verified: boolean; isCustom: boolean }) =>
  asset.verified && !asset.isCustom ? (MARKET_ID_BY_SYMBOL[asset.symbol] ?? null) : null;
