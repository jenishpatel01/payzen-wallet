/** Every image the trailer shows, so the renderer can decode them all before frame 0. */

const site = (f: string) => `/trailer/site/${f}`;

/** Real website captures (scripts/trailer/capture-site.mjs). Light = the brand default theme. */
export const SITE = {
  lightHero: site("light-hero.jpg"),
  lightCapabilities: site("light-03-capabilities.jpg"),
  lightAssets: site("light-04-assets.jpg"),
  lightNetworks: site("light-07-networks.jpg"),
  darkHero: site("dark-hero.jpg"),
  darkEcosystem: site("dark-06-ecosystem.jpg"),
  darkApp: site("dark-10-app.jpg"),
} as const;

/** Networks in the web app's catalogue (src/lib/data/catalog.ts), with their logos. */
export const NETWORKS = [
  { id: "ethereum", name: "Ethereum", kind: "EVM", logo: "/logos/eth.png" },
  { id: "base", name: "Base", kind: "EVM", logo: "/logos/base.png" },
  { id: "arbitrum", name: "Arbitrum One", kind: "EVM", logo: "/logos/arb.png" },
  { id: "polygon", name: "Polygon PoS", kind: "EVM", logo: "/logos/pol.png" },
  { id: "solana", name: "Solana", kind: "SVM", logo: "/logos/sol.png" },
  { id: "bitcoin", name: "Bitcoin", kind: "UTXO", logo: "/logos/btc.png" },
  { id: "bnb", name: "BNB Smart Chain", kind: "EVM", logo: "/logos/bnb.png" },
  { id: "optimism", name: "OP Mainnet", kind: "EVM", logo: "/logos/op.png" },
  { id: "avalanche", name: "Avalanche C-Chain", kind: "EVM", logo: "/logos/avax.png" },
  { id: "tron", name: "TRON", kind: "TVM", logo: "/logos/trx.png" },
] as const;

/** Assets in the catalogue that have logos. */
export const ASSETS = ["btc", "eth", "sol", "usdc", "usdt", "link", "aave", "arb", "pol"].map((s) => ({ symbol: s.toUpperCase(), logo: `/logos/${s}.png` }));

export const ALL_IMAGES = [...Object.values(SITE), ...NETWORKS.map((n) => n.logo), ...ASSETS.map((a) => a.logo)];
