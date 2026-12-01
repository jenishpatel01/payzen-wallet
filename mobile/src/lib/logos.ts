import type { ImageSourcePropType } from "react-native";

/**
 * Coin and network logos (from the open-source Trust Wallet assets repository,
 * already used by the PAYZEN website). Logos belong to their projects.
 */
const L: Record<string, ImageSourcePropType> = {
  BTC: require("../../assets/logos/btc.png"),
  ETH: require("../../assets/logos/eth.png"),
  SOL: require("../../assets/logos/sol.png"),
  USDC: require("../../assets/logos/usdc.png"),
  USDT: require("../../assets/logos/usdt.png"),
  ARB: require("../../assets/logos/arb.png"),
  POL: require("../../assets/logos/pol.png"),
  LINK: require("../../assets/logos/link.png"),
  AAVE: require("../../assets/logos/aave.png"),
  XRP: require("../../assets/logos/xrp.png"),
  BASE: require("../../assets/logos/base.png"),
};

export const tokenLogo = (symbol: string) => L[symbol.toUpperCase()];

/** Network badge from a network id such as "ethereum", "base-sepolia", "solana-devnet". */
export function networkLogo(networkId: string) {
  const key = networkId.split("-")[0] ?? networkId;
  const map: Record<string, string> = { ethereum: "ETH", base: "BASE", arbitrum: "ARB", polygon: "POL", solana: "SOL", bitcoin: "BTC", optimism: "ETH", bsc: "ETH" };
  return L[map[key] ?? ""];
}

export const TOKEN_NAMES: Record<string, string> = {
  BTC: "Bitcoin",
  ETH: "Ethereum",
  SOL: "Solana",
  USDC: "USD Coin",
  USDT: "Tether USD",
  ARB: "Arbitrum",
  POL: "Polygon",
  LINK: "Chainlink",
  AAVE: "Aave",
  BNB: "BNB",
};
