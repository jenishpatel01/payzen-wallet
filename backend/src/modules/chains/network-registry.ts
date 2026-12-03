import type { ChainFamily, IntegrationStatus } from "../../generated/prisma/enums.js";

/**
 * Network registry: the single source of truth for every network's static facts
 * and capabilities. `prisma/seed.ts` writes the database rows from it (the rows
 * carry the relations and the admin on/off switch); `/networks` adds the
 * capability fields below to each row.
 *
 * RPC endpoints are NOT listed here: they come only from server-side env
 * (`RPC_URLS_<ID>`), so provider credentials never enter the code.
 *
 * Chain ids were checked against chainlist / the networks' own docs and against
 * the live RPC (`eth_chainId`); TRON genesis block ids were read from the live
 * networks (`/wallet/getblockbynum {num: 0}`).
 */

export type TxType = "native_transfer" | "token_transfer" | "contract_call";
export type TokenStandard = "ERC-20" | "BEP-20" | "SPL" | "TRC-20";
export type FeeModel = "eip1559" | "solana" | "tron-resources" | "none";

export interface NetworkVerification {
  /** Date (YYYY-MM-DD) a live read-only check passed: identity pin, latest block, balance read, fee estimate */
  liveRead: string | null;
  /** Date a real transaction was prepared, signed, broadcast and confirmed through PAYZEN. Null = never. */
  liveTransaction: string | null;
}

export interface NetworkDefinition {
  id: string;
  /** Product-level key shared by mainnet and testnet */
  key: string;
  name: string;
  family: ChainFamily;
  /** EVM chain id; null for non-EVM */
  chainId: number | null;
  /** Non-EVM networks: genesis hash (Solana) or block-0 id (TRON), used to pin RPC endpoints to the right network */
  genesisHash?: string;
  isTestnet: boolean;
  native: { symbol: string; name: string; decimals: number; priceId: string | null };
  requiredConfirmations: number;
  avgBlockSeconds: number;
  explorer: { txUrl: string; addressUrl: string };
  integrationStatus: IntegrationStatus;
  enabled: boolean;
  logo: string;
  txTypes: TxType[];
  tokenStandards: TokenStandard[];
  feeModel: FeeModel;
  /** How fees are estimated, in words (shown in docs and the network detail) */
  feeEstimation: string;
  verification: NetworkVerification;
}

const EVM_FEES = "eth_feeHistory over 10 blocks (p10/p50/p90 tips, max fee = 2x base + tip); eth_gasPrice on legacy chains";
const EVM_TX: TxType[] = ["native_transfer", "token_transfer", "contract_call"];
const NOT_VERIFIED: NetworkVerification = { liveRead: null, liveTransaction: null };

type Def = Omit<NetworkDefinition, "isTestnet" | "integrationStatus" | "enabled" | "txTypes" | "tokenStandards" | "feeModel" | "feeEstimation" | "verification"> &
  Partial<Pick<NetworkDefinition, "txTypes" | "tokenStandards" | "feeModel" | "feeEstimation" | "verification">>;

const evm = (d: Def): Def => ({ txTypes: EVM_TX, tokenStandards: ["ERC-20"], feeModel: "eip1559", feeEstimation: EVM_FEES, ...d });

/** Testnet: enabled and implemented (adapter built and covered by automated tests). */
const testnet = (d: Def): NetworkDefinition => ({
  txTypes: [],
  tokenStandards: [],
  feeModel: "none",
  feeEstimation: "",
  verification: NOT_VERIFIED,
  ...d,
  isTestnet: true,
  integrationStatus: "IMPLEMENTED",
  enabled: true,
});

/** Mainnet: seeded disabled and planned. Needs an audit, live verification and ALLOW_MAINNET=true. */
const mainnet = (d: Def): NetworkDefinition => ({
  txTypes: [],
  tokenStandards: [],
  feeModel: "none",
  feeEstimation: "",
  verification: NOT_VERIFIED,
  ...d,
  isTestnet: false,
  integrationStatus: "PLANNED",
  enabled: false,
});

const explorer = (base: string, tx = "/tx/{hash}", address = "/address/{address}", suffix = "") => ({
  txUrl: `${base}${tx}${suffix}`,
  addressUrl: `${base}${address}${suffix}`,
});

/**
 * Live read-only check (`npm run check:live`) of 2026-12-03 passed on every testnet: identity pin,
 * head block, balance read, fee read and verified-token metadata. No live transaction has been made.
 */
const READ_2026_12_03: NetworkVerification = { liveRead: "2026-12-03", liveTransaction: null };

export const NETWORK_REGISTRY: NetworkDefinition[] = [
  // ── Testnets ─────────────────────────────────────────────────────────────
  testnet(evm({ id: "ethereum-sepolia", key: "ethereum", name: "Ethereum Sepolia", family: "EVM", chainId: 11155111, native: { symbol: "ETH", name: "Sepolia Ether", decimals: 18, priceId: null }, requiredConfirmations: 3, avgBlockSeconds: 12, explorer: explorer("https://sepolia.etherscan.io"), logo: "/logos/eth.png", verification: READ_2026_12_03 })),
  testnet(evm({ id: "base-sepolia", key: "base", name: "Base Sepolia", family: "EVM", chainId: 84532, native: { symbol: "ETH", name: "Sepolia Ether", decimals: 18, priceId: null }, requiredConfirmations: 3, avgBlockSeconds: 2, explorer: explorer("https://sepolia.basescan.org"), logo: "/logos/base.png", verification: READ_2026_12_03 })),
  testnet(evm({ id: "arbitrum-sepolia", key: "arbitrum", name: "Arbitrum Sepolia", family: "EVM", chainId: 421614, native: { symbol: "ETH", name: "Sepolia Ether", decimals: 18, priceId: null }, requiredConfirmations: 3, avgBlockSeconds: 1, explorer: explorer("https://sepolia.arbiscan.io"), logo: "/logos/arb.png", verification: READ_2026_12_03 })),
  testnet(evm({ id: "optimism-sepolia", key: "optimism", name: "OP Sepolia", family: "EVM", chainId: 11155420, native: { symbol: "ETH", name: "Sepolia Ether", decimals: 18, priceId: null }, requiredConfirmations: 3, avgBlockSeconds: 2, explorer: explorer("https://sepolia-optimism.etherscan.io"), logo: "/logos/op.png", verification: READ_2026_12_03 })),
  testnet(evm({ id: "polygon-amoy", key: "polygon", name: "Polygon Amoy", family: "EVM", chainId: 80002, native: { symbol: "POL", name: "Amoy POL", decimals: 18, priceId: null }, requiredConfirmations: 5, avgBlockSeconds: 2, explorer: explorer("https://amoy.polygonscan.com"), logo: "/logos/pol.png", verification: READ_2026_12_03 })),
  testnet(evm({ id: "bsc-testnet", key: "bsc", name: "BNB Smart Chain Testnet", family: "EVM", chainId: 97, tokenStandards: ["BEP-20"], native: { symbol: "BNB", name: "Test BNB", decimals: 18, priceId: null }, requiredConfirmations: 5, avgBlockSeconds: 3, explorer: explorer("https://testnet.bscscan.com"), logo: "/logos/bnb.png", verification: READ_2026_12_03 })),
  // Avalanche C-Chain finalises a block once it is accepted (Snowman consensus), so one confirmation is final.
  testnet(evm({ id: "avalanche-fuji", key: "avalanche", name: "Avalanche Fuji C-Chain", family: "EVM", chainId: 43113, native: { symbol: "AVAX", name: "Fuji AVAX", decimals: 18, priceId: null }, requiredConfirmations: 1, avgBlockSeconds: 2, explorer: explorer("https://testnet.snowtrace.io"), logo: "/logos/avax.png", verification: READ_2026_12_03 })),
  // TRON: a block is irreversible once 19 of the 27 super representatives have built on it ("solidified").
  testnet({ id: "tron-nile", key: "tron", name: "TRON Nile Testnet", family: "TRON", chainId: null, genesisHash: "0000000000000000d698d4192c56cb6be724a558448e2684802de4d6cd8690dc", native: { symbol: "TRX", name: "Nile TRX", decimals: 6, priceId: null }, requiredConfirmations: 19, avgBlockSeconds: 3, explorer: explorer("https://nile.tronscan.org", "/#/transaction/{hash}", "/#/address/{address}"), logo: "/logos/trx.png", txTypes: ["native_transfer", "token_transfer"], tokenStandards: ["TRC-20"], feeModel: "tron-resources", feeEstimation: "Bandwidth bytes and simulated energy (triggerconstantcontract) priced from chain parameters; staked and free resources used first; account activation fee stated separately", verification: READ_2026_12_03 }),
  testnet({ id: "solana-devnet", key: "solana", name: "Solana Devnet", family: "SOLANA", chainId: null, genesisHash: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", native: { symbol: "SOL", name: "Devnet SOL", decimals: 9, priceId: null }, requiredConfirmations: 32, avgBlockSeconds: 1, explorer: explorer("https://explorer.solana.com", "/tx/{hash}", "/address/{address}", "?cluster=devnet"), logo: "/logos/sol.png", txTypes: ["native_transfer", "token_transfer"], tokenStandards: ["SPL"], feeModel: "solana", feeEstimation: "getFeeForMessage on the exact prepared message, plus token-account rent when the recipient has none", verification: READ_2026_12_03 }),

  // ── Mainnets (disabled) ──────────────────────────────────────────────────
  mainnet(evm({ id: "ethereum", key: "ethereum", name: "Ethereum", family: "EVM", chainId: 1, native: { symbol: "ETH", name: "Ether", decimals: 18, priceId: "ethereum" }, requiredConfirmations: 12, avgBlockSeconds: 12, explorer: explorer("https://etherscan.io"), logo: "/logos/eth.png" })),
  mainnet(evm({ id: "base", key: "base", name: "Base", family: "EVM", chainId: 8453, native: { symbol: "ETH", name: "Ether", decimals: 18, priceId: "ethereum" }, requiredConfirmations: 10, avgBlockSeconds: 2, explorer: explorer("https://basescan.org"), logo: "/logos/base.png" })),
  mainnet(evm({ id: "arbitrum", key: "arbitrum", name: "Arbitrum One", family: "EVM", chainId: 42161, native: { symbol: "ETH", name: "Ether", decimals: 18, priceId: "ethereum" }, requiredConfirmations: 10, avgBlockSeconds: 1, explorer: explorer("https://arbiscan.io"), logo: "/logos/arb.png" })),
  mainnet(evm({ id: "optimism", key: "optimism", name: "OP Mainnet", family: "EVM", chainId: 10, native: { symbol: "ETH", name: "Ether", decimals: 18, priceId: "ethereum" }, requiredConfirmations: 10, avgBlockSeconds: 2, explorer: explorer("https://optimistic.etherscan.io"), logo: "/logos/op.png" })),
  mainnet(evm({ id: "polygon", key: "polygon", name: "Polygon PoS", family: "EVM", chainId: 137, native: { symbol: "POL", name: "POL", decimals: 18, priceId: "polygon-ecosystem-token" }, requiredConfirmations: 32, avgBlockSeconds: 2, explorer: explorer("https://polygonscan.com"), logo: "/logos/pol.png" })),
  mainnet(evm({ id: "bsc", key: "bsc", name: "BNB Smart Chain", family: "EVM", chainId: 56, tokenStandards: ["BEP-20"], native: { symbol: "BNB", name: "BNB", decimals: 18, priceId: "binancecoin" }, requiredConfirmations: 15, avgBlockSeconds: 3, explorer: explorer("https://bscscan.com"), logo: "/logos/bnb.png" })),
  mainnet(evm({ id: "avalanche", key: "avalanche", name: "Avalanche C-Chain", family: "EVM", chainId: 43114, native: { symbol: "AVAX", name: "Avalanche", decimals: 18, priceId: "avalanche-2" }, requiredConfirmations: 1, avgBlockSeconds: 2, explorer: explorer("https://snowtrace.io"), logo: "/logos/avax.png" })),
  mainnet({ id: "solana", key: "solana", name: "Solana", family: "SOLANA", chainId: null, genesisHash: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d", native: { symbol: "SOL", name: "Solana", decimals: 9, priceId: "solana" }, requiredConfirmations: 32, avgBlockSeconds: 1, explorer: explorer("https://explorer.solana.com"), logo: "/logos/sol.png", txTypes: ["native_transfer", "token_transfer"], tokenStandards: ["SPL"], feeModel: "solana" }),
  mainnet({ id: "tron", key: "tron", name: "TRON", family: "TRON", chainId: null, genesisHash: "00000000000000001ebf88508a03865c71d452e25f4d51194196a1d22b6653dc", native: { symbol: "TRX", name: "TRON", decimals: 6, priceId: "tron" }, requiredConfirmations: 19, avgBlockSeconds: 3, explorer: explorer("https://tronscan.org", "/#/transaction/{hash}", "/#/address/{address}"), logo: "/logos/trx.png", txTypes: ["native_transfer", "token_transfer"], tokenStandards: ["TRC-20"], feeModel: "tron-resources" }),
  // The frontend shows Bitcoin; no backend adapter exists for it.
  mainnet({ id: "bitcoin", key: "bitcoin", name: "Bitcoin", family: "BITCOIN", chainId: null, native: { symbol: "BTC", name: "Bitcoin", decimals: 8, priceId: "bitcoin" }, requiredConfirmations: 3, avgBlockSeconds: 600, explorer: explorer("https://mempool.space"), logo: "/logos/btc.png" }),
];

/** Throws on a registry mistake that would corrupt the seed (duplicate ids or chain ids). Run by the seed and the tests. */
export function assertRegistryConsistent(list: NetworkDefinition[] = NETWORK_REGISTRY) {
  const ids = new Set<string>();
  const chainIds = new Set<number>();
  for (const n of list) {
    if (ids.has(n.id)) throw new Error(`Duplicate network id ${n.id}`);
    ids.add(n.id);
    if (n.chainId !== null) {
      if (chainIds.has(n.chainId)) throw new Error(`Duplicate chain id ${n.chainId}`);
      chainIds.add(n.chainId);
    }
    if ((n.family === "EVM") !== (n.chainId !== null)) throw new Error(`${n.id}: EVM networks need a chain id, others must not have one`);
    if ((n.family === "TRON" || n.family === "SOLANA") && !n.genesisHash) throw new Error(`${n.id}: ${n.family} networks need a genesis hash to pin endpoints`);
    if (!n.isTestnet && (n.enabled || n.integrationStatus !== "PLANNED")) throw new Error(`${n.id}: mainnets must stay disabled and planned`);
  }
}

const BY_ID = new Map(NETWORK_REGISTRY.map((n) => [n.id, n]));
export const networkDefinition = (id: string) => BY_ID.get(id) ?? null;

/** Env var holding a network's RPC endpoints, e.g. RPC_URLS_AVALANCHE_FUJI. */
export const rpcEnvVar = (id: string) => `RPC_URLS_${id.toUpperCase().replace(/-/g, "_")}`;
