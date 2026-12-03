/**
 * Reference data: blockchain networks and supported assets. Idempotent (upserts).
 *
 * - Networks are defined in the code registry (testnets enabled and IMPLEMENTED; mainnets
 *   DISABLED and PLANNED until audited, live-verified and ALLOW_MAINNET=true).
 * - Testnet assets have no price source: they have no market value.
 * - USDC addresses come from Circle's official list (developers.circle.com/stablecoins/usdc-contract-addresses).
 */
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import type { AssetKind } from "../src/generated/prisma/enums.js";
import { assertRegistryConsistent, NETWORK_REGISTRY } from "../src/modules/chains/network-registry.js";

/** Networks come from the code registry; see src/modules/chains/network-registry.ts. */
export const NETWORKS = NETWORK_REGISTRY;

interface TokenSeed {
  networkId: string;
  symbol: string;
  name: string;
  decimals: number;
  kind: AssetKind;
  contractAddress: string;
  priceSourceId: string | null;
  verified: boolean;
  /** Where the contract address was verified */
  verificationSource: string;
  logo: string;
}

const CIRCLE = "https://developers.circle.com/stablecoins/usdc-contract-addresses";

const usdc = (networkId: string, address: string, mainnet: boolean, kind: AssetKind = "ERC20"): TokenSeed => ({
  networkId,
  symbol: "USDC",
  name: mainnet ? "USD Coin" : "USD Coin (testnet)",
  decimals: 6,
  kind,
  contractAddress: kind === "ERC20" ? address.toLowerCase() : address,
  priceSourceId: mainnet ? "usd-coin" : null,
  verified: true,
  verificationSource: CIRCLE,
  logo: "/logos/usdc.png",
});

export const TOKENS: TokenSeed[] = [
  usdc("ethereum-sepolia", "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", false),
  usdc("base-sepolia", "0x036CbD53842c5426634e7929541eC2318f3dCF7e", false),
  usdc("arbitrum-sepolia", "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d", false),
  usdc("optimism-sepolia", "0x5fd84259d66Cd46123540766Be93DFE6D43130D7", false),
  usdc("polygon-amoy", "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582", false),
  usdc("avalanche-fuji", "0x5425890298aed601595a70AB815c96711a31Bc65", false),
  usdc("solana-devnet", "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU", false, "SPL"),
  // Nile's test USDT, as listed by the Nile operators (nileex.io); symbol and decimals confirmed on-chain 2026-12-02.
  { networkId: "tron-nile", symbol: "USDT", name: "Tether USD (Nile testnet)", decimals: 6, kind: "TRC20", contractAddress: "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf", priceSourceId: null, verified: true, verificationSource: "https://nileex.io (Nile testnet operators); symbol and decimals read on-chain", logo: "/logos/usdt.png" },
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
    usdc("avalanche", "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", true),
    usdc("solana", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", true, "SPL"),
    // Tether's official TRC-20 USDT contract.
    { networkId: "tron", symbol: "USDT", name: "Tether USD", decimals: 6, kind: "TRC20", contractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", priceSourceId: "tether", verified: true, verificationSource: "https://tether.to/en/supported-protocols", logo: "/logos/usdt.png" },
  ];
}

/** Verified tokens: one row per (network, symbol) and per (network, contract); contract forms valid for the family. */
export function assertTokensConsistent(tokens: TokenSeed[] = TOKENS) {
  const seen = new Set<string>();
  for (const t of tokens) {
    for (const key of [`${t.networkId}:sym:${t.symbol}`, `${t.networkId}:addr:${t.contractAddress}`]) {
      if (seen.has(key)) throw new Error(`Duplicate verified token ${key}`);
      seen.add(key);
    }
    const ok = t.kind === "ERC20" ? /^0x[0-9a-f]{40}$/.test(t.contractAddress) : t.kind === "TRC20" ? /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(t.contractAddress) : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(t.contractAddress);
    if (!ok) throw new Error(`${t.networkId} ${t.symbol}: contract address is not in the canonical ${t.kind} form`);
    if (!NETWORKS.some((n) => n.id === t.networkId)) throw new Error(`${t.symbol}: unknown network ${t.networkId}`);
  }
}

export async function seed(prisma: PrismaClient) {
  assertRegistryConsistent();
  assertTokensConsistent();
  for (const n of NETWORKS) {
    const data = {
      key: n.key,
      name: n.name,
      family: n.family,
      chainId: n.chainId,
      isTestnet: n.isTestnet,
      nativeSymbol: n.native.symbol,
      nativeDecimals: n.native.decimals,
      requiredConfirmations: n.requiredConfirmations,
      avgBlockSeconds: n.avgBlockSeconds,
      explorerTxUrl: n.explorer.txUrl,
      integrationStatus: n.integrationStatus,
      enabled: n.enabled,
    };
    await prisma.blockchainNetwork.upsert({ where: { id: n.id }, create: { id: n.id, ...data }, update: data });
    const native = await prisma.supportedAsset.findFirst({ where: { networkId: n.id, kind: "NATIVE" } });
    const nativeData = { symbol: n.native.symbol, name: n.native.name, decimals: n.native.decimals, priceSourceId: n.native.priceId, logoPath: n.logo, verified: true, verificationSource: "native asset of the network" };
    if (native) await prisma.supportedAsset.update({ where: { id: native.id }, data: nativeData });
    else await prisma.supportedAsset.create({ data: { networkId: n.id, kind: "NATIVE", contractAddress: null, ...nativeData } });
  }
  for (const t of TOKENS) {
    const data = { symbol: t.symbol, name: t.name, decimals: t.decimals, kind: t.kind, priceSourceId: t.priceSourceId, verified: t.verified, verificationSource: t.verificationSource, isCustom: false, logoPath: t.logo };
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
