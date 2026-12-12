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

/** Ticker and name of each listed coin (static facts, same as the website catalogue). */
export const COIN_FACTS: Record<string, { symbol: string; name: string }> = {
  bitcoin: { symbol: "BTC", name: "Bitcoin" },
  ethereum: { symbol: "ETH", name: "Ethereum" },
  binancecoin: { symbol: "BNB", name: "BNB" },
  solana: { symbol: "SOL", name: "Solana" },
  ripple: { symbol: "XRP", name: "XRP" },
  cardano: { symbol: "ADA", name: "Cardano" },
  dogecoin: { symbol: "DOGE", name: "Dogecoin" },
  tron: { symbol: "TRX", name: "TRON" },
  "avalanche-2": { symbol: "AVAX", name: "Avalanche" },
  chainlink: { symbol: "LINK", name: "Chainlink" },
  polkadot: { symbol: "DOT", name: "Polkadot" },
  litecoin: { symbol: "LTC", name: "Litecoin" },
  "bitcoin-cash": { symbol: "BCH", name: "Bitcoin Cash" },
  stellar: { symbol: "XLM", name: "Stellar" },
  sui: { symbol: "SUI", name: "Sui" },
  "the-open-network": { symbol: "TON", name: "Toncoin" },
  near: { symbol: "NEAR", name: "NEAR Protocol" },
  uniswap: { symbol: "UNI", name: "Uniswap" },
  aave: { symbol: "AAVE", name: "Aave" },
  cosmos: { symbol: "ATOM", name: "Cosmos Hub" },
  "shiba-inu": { symbol: "SHIB", name: "Shiba Inu" },
  pepe: { symbol: "PEPE", name: "Pepe" },
  bonk: { symbol: "BONK", name: "Bonk" },
  floki: { symbol: "FLOKI", name: "Floki" },
  dogwifcoin: { symbol: "WIF", name: "dogwifhat" },
  "based-brett": { symbol: "BRETT", name: "Brett" },
  popcat: { symbol: "POPCAT", name: "Popcat" },
  "mog-coin": { symbol: "MOG", name: "Mog Coin" },
  turbo: { symbol: "TURBO", name: "Turbo" },
  "baby-doge-coin": { symbol: "BABYDOGE", name: "Baby Doge Coin" },
  "pancakeswap-token": { symbol: "CAKE", name: "PancakeSwap" },
  venus: { symbol: "XVS", name: "Venus" },
  "trust-wallet-token": { symbol: "TWT", name: "Trust Wallet Token" },
  "first-digital-usd": { symbol: "FDUSD", name: "First Digital USD" },
  lista: { symbol: "LISTA", name: "Lista DAO" },
  tether: { symbol: "USDT", name: "Tether" },
  "usd-coin": { symbol: "USDC", name: "USD Coin" },
  dai: { symbol: "DAI", name: "Dai" },
  "polygon-ecosystem-token": { symbol: "POL", name: "Polygon" },
  arbitrum: { symbol: "ARB", name: "Arbitrum" },
  optimism: { symbol: "OP", name: "Optimism" },
  "lido-dao": { symbol: "LDO", name: "Lido DAO" },
  ethena: { symbol: "ENA", name: "Ethena" },
  "ondo-finance": { symbol: "ONDO", name: "Ondo" },
  "jupiter-exchange-solana": { symbol: "JUP", name: "Jupiter" },
  "render-token": { symbol: "RENDER", name: "Render" },
  "injective-protocol": { symbol: "INJ", name: "Injective" },
  aptos: { symbol: "APT", name: "Aptos" },
  "hedera-hashgraph": { symbol: "HBAR", name: "Hedera" },
  filecoin: { symbol: "FIL", name: "Filecoin" },
};
