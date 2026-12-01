/**
 * Reference data: blockchain networks and supported assets. Idempotent (upserts).
 *
 * - Testnets are enabled and IMPLEMENTED (adapters covered by automated tests with mocked RPC).
 * - Mainnets are seeded DISABLED and PLANNED: the same adapters apply, but mainnet use needs
 *   an audit, live verification and ALLOW_MAINNET=true. Flip them deliberately, not by default.
 * - Testnet assets have no price source: they have no market value.
 * - USDC addresses come from Circle's official list (developers.circle.com/stablecoins/usdc-contract-addresses).
 */
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import type { AssetKind, ChainFamily, IntegrationStatus } from "../src/generated/prisma/enums.js";

interface NetworkSeed {
  id: string;
  key: string;
  name: string;
  family: ChainFamily;
  chainId: number | null;
  isTestnet: boolean;
  nativeSymbol: string;
  nativeName: string;
  nativeDecimals: number;
  nativePriceId: string | null;
  requiredConfirmations: number;
  avgBlockSeconds: number;
  explorerTxUrl: string | null;
  integrationStatus: IntegrationStatus;
  enabled: boolean;
  logo: string;
}

const T = (n: Omit<NetworkSeed, "isTestnet" | "integrationStatus" | "enabled" | "nativePriceId">): NetworkSeed => ({
  ...n,
  isTestnet: true,
  integrationStatus: "IMPLEMENTED",
  enabled: true,
  nativePriceId: null,
});
const M = (n: Omit<NetworkSeed, "isTestnet" | "integrationStatus" | "enabled">): NetworkSeed => ({ ...n, isTestnet: false, integrationStatus: "PLANNED", enabled: false });

export const NETWORKS: NetworkSeed[] = [
  T({ id: "ethereum-sepolia", key: "ethereum", name: "Ethereum Sepolia", family: "EVM", chainId: 11155111, nativeSymbol: "ETH", nativeName: "Sepolia Ether", nativeDecimals: 18, requiredConfirmations: 3, avgBlockSeconds: 12, explorerTxUrl: "https://sepolia.etherscan.io/tx/{hash}", logo: "/logos/eth.png" }),
  T({ id: "base-sepolia", key: "base", name: "Base Sepolia", family: "EVM", chainId: 84532, nativeSymbol: "ETH", nativeName: "Sepolia Ether", nativeDecimals: 18, requiredConfirmations: 3, avgBlockSeconds: 2, explorerTxUrl: "https://sepolia.basescan.org/tx/{hash}", logo: "/logos/base.png" }),
  T({ id: "arbitrum-sepolia", key: "arbitrum", name: "Arbitrum Sepolia", family: "EVM", chainId: 421614, nativeSymbol: "ETH", nativeName: "Sepolia Ether", nativeDecimals: 18, requiredConfirmations: 3, avgBlockSeconds: 1, explorerTxUrl: "https://sepolia.arbiscan.io/tx/{hash}", logo: "/logos/arb.png" }),
  T({ id: "optimism-sepolia", key: "optimism", name: "OP Sepolia", family: "EVM", chainId: 11155420, nativeSymbol: "ETH", nativeName: "Sepolia Ether", nativeDecimals: 18, requiredConfirmations: 3, avgBlockSeconds: 2, explorerTxUrl: "https://sepolia-optimism.etherscan.io/tx/{hash}", logo: "/logos/eth.png" }),
  T({ id: "polygon-amoy", key: "polygon", name: "Polygon Amoy", family: "EVM", chainId: 80002, nativeSymbol: "POL", nativeName: "Amoy POL", nativeDecimals: 18, requiredConfirmations: 5, avgBlockSeconds: 2, explorerTxUrl: "https://amoy.polygonscan.com/tx/{hash}", logo: "/logos/pol.png" }),
  T({ id: "bsc-testnet", key: "bsc", name: "BNB Smart Chain Testnet", family: "EVM", chainId: 97, nativeSymbol: "BNB", nativeName: "Test BNB", nativeDecimals: 18, requiredConfirmations: 5, avgBlockSeconds: 3, explorerTxUrl: "https://testnet.bscscan.com/tx/{hash}", logo: "/logos/eth.png" }),
  T({ id: "solana-devnet", key: "solana", name: "Solana Devnet", family: "SOLANA", chainId: null, nativeSymbol: "SOL", nativeName: "Devnet SOL", nativeDecimals: 9, requiredConfirmations: 32, avgBlockSeconds: 1, explorerTxUrl: "https://explorer.solana.com/tx/{hash}?cluster=devnet", logo: "/logos/sol.png" }),

  M({ id: "ethereum", key: "ethereum", name: "Ethereum", family: "EVM", chainId: 1, nativeSymbol: "ETH", nativeName: "Ether", nativeDecimals: 18, nativePriceId: "ethereum", requiredConfirmations: 12, avgBlockSeconds: 12, explorerTxUrl: "https://etherscan.io/tx/{hash}", logo: "/logos/eth.png" }),
  M({ id: "base", key: "base", name: "Base", family: "EVM", chainId: 8453, nativeSymbol: "ETH", nativeName: "Ether", nativeDecimals: 18, nativePriceId: "ethereum", requiredConfirmations: 10, avgBlockSeconds: 2, explorerTxUrl: "https://basescan.org/tx/{hash}", logo: "/logos/base.png" }),
  M({ id: "arbitrum", key: "arbitrum", name: "Arbitrum One", family: "EVM", chainId: 42161, nativeSymbol: "ETH", nativeName: "Ether", nativeDecimals: 18, nativePriceId: "ethereum", requiredConfirmations: 10, avgBlockSeconds: 1, explorerTxUrl: "https://arbiscan.io/tx/{hash}", logo: "/logos/arb.png" }),
  M({ id: "optimism", key: "optimism", name: "OP Mainnet", family: "EVM", chainId: 10, nativeSymbol: "ETH", nativeName: "Ether", nativeDecimals: 18, nativePriceId: "ethereum", requiredConfirmations: 10, avgBlockSeconds: 2, explorerTxUrl: "https://optimistic.etherscan.io/tx/{hash}", logo: "/logos/eth.png" }),
  M({ id: "polygon", key: "polygon", name: "Polygon PoS", family: "EVM", chainId: 137, nativeSymbol: "POL", nativeName: "POL", nativeDecimals: 18, nativePriceId: "polygon-ecosystem-token", requiredConfirmations: 32, avgBlockSeconds: 2, explorerTxUrl: "https://polygonscan.com/tx/{hash}", logo: "/logos/pol.png" }),
  M({ id: "bsc", key: "bsc", name: "BNB Smart Chain", family: "EVM", chainId: 56, nativeSymbol: "BNB", nativeName: "BNB", nativeDecimals: 18, nativePriceId: "binancecoin", requiredConfirmations: 15, avgBlockSeconds: 3, explorerTxUrl: "https://bscscan.com/tx/{hash}", logo: "/logos/eth.png" }),
  M({ id: "solana", key: "solana", name: "Solana", family: "SOLANA", chainId: null, nativeSymbol: "SOL", nativeName: "Solana", nativeDecimals: 9, nativePriceId: "solana", requiredConfirmations: 32, avgBlockSeconds: 1, explorerTxUrl: "https://explorer.solana.com/tx/{hash}", logo: "/logos/sol.png" }),
  // The frontend shows Bitcoin; no backend adapter exists for it.
  { id: "bitcoin", key: "bitcoin", name: "Bitcoin", family: "BITCOIN", chainId: null, isTestnet: false, nativeSymbol: "BTC", nativeName: "Bitcoin", nativeDecimals: 8, nativePriceId: "bitcoin", requiredConfirmations: 3, avgBlockSeconds: 600, explorerTxUrl: "https://mempool.space/tx/{hash}", integrationStatus: "PLANNED", enabled: false, logo: "/logos/btc.png" },
];

interface TokenSeed {
  networkId: string;
  symbol: string;
  name: string;
  decimals: number;
  kind: AssetKind;
  contractAddress: string;
  priceSourceId: string | null;
  verified: boolean;
  logo: string;
}

const usdc = (networkId: string, address: string, mainnet: boolean, kind: AssetKind = "ERC20"): TokenSeed => ({
  networkId,
  symbol: "USDC",
  name: mainnet ? "USD Coin" : "USD Coin (testnet)",
  decimals: 6,
  kind,
  contractAddress: kind === "ERC20" ? address.toLowerCase() : address,
  priceSourceId: mainnet ? "usd-coin" : null,
  verified: true,
  logo: "/logos/usdc.png",
});

export const TOKENS: TokenSeed[] = [
  usdc("ethereum-sepolia", "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", false),
  usdc("base-sepolia", "0x036CbD53842c5426634e7929541eC2318f3dCF7e", false),
  usdc("arbitrum-sepolia", "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d", false),
  usdc("optimism-sepolia", "0x5fd84259d66Cd46123540766Be93DFE6D43130D7", false),
  usdc("polygon-amoy", "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582", false),
  usdc("solana-devnet", "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU", false, "SPL"),
  ...MAINNET_USDC(),
];

/** Mainnet USDC (Circle). Networks stay disabled until mainnet is approved. */
function MAINNET_USDC(): TokenSeed[] {
  return [
    usdc("ethereum", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", true),
    usdc("base", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", true),
    usdc("arbitrum", "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", true),
    usdc("optimism", "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", true),
    usdc("polygon", "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", true),
    usdc("solana", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", true, "SPL"),
  ];
}

export async function seed(prisma: PrismaClient) {
  for (const n of NETWORKS) {
    const data = {
      key: n.key,
      name: n.name,
      family: n.family,
      chainId: n.chainId,
      isTestnet: n.isTestnet,
      nativeSymbol: n.nativeSymbol,
      nativeDecimals: n.nativeDecimals,
      requiredConfirmations: n.requiredConfirmations,
      avgBlockSeconds: n.avgBlockSeconds,
      explorerTxUrl: n.explorerTxUrl,
      integrationStatus: n.integrationStatus,
      enabled: n.enabled,
    };
    await prisma.blockchainNetwork.upsert({ where: { id: n.id }, create: { id: n.id, ...data }, update: data });
    const native = await prisma.supportedAsset.findFirst({ where: { networkId: n.id, kind: "NATIVE" } });
    const nativeData = { symbol: n.nativeSymbol, name: n.nativeName, decimals: n.nativeDecimals, priceSourceId: n.nativePriceId, logoPath: n.logo, verified: true };
    if (native) await prisma.supportedAsset.update({ where: { id: native.id }, data: nativeData });
    else await prisma.supportedAsset.create({ data: { networkId: n.id, kind: "NATIVE", contractAddress: null, ...nativeData } });
  }
  for (const t of TOKENS) {
    const data = { symbol: t.symbol, name: t.name, decimals: t.decimals, kind: t.kind, priceSourceId: t.priceSourceId, verified: t.verified, logoPath: t.logo };
    await prisma.supportedAsset.upsert({
      where: { networkId_contractAddress: { networkId: t.networkId, contractAddress: t.contractAddress } },
      create: { networkId: t.networkId, contractAddress: t.contractAddress, ...data },
      update: data,
    });
  }
}

// CLI entry (npm run db:seed / prisma db seed)
if (process.argv[1]?.replace(/\\/g, "/").endsWith("prisma/seed.ts")) {
  // Only the CLI reads .env; importing seed() (tests) must not touch the environment.
  if (existsSync(".env")) loadEnvFile(".env");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  seed(prisma)
    .then(async () => {
      console.log(`Seeded ${NETWORKS.length} networks and ${TOKENS.length} tokens.`);
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error(err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
