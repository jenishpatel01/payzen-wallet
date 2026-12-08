import type { AssetKind, ChainFamily } from "../../generated/prisma/enums.js";

/**
 * Chain adapter contract. Business logic (transactions, payments, swaps,
 * approvals) talks only to this interface, so RPC providers and SDKs can be
 * swapped without touching it.
 *
 * Adapters NEVER sign. They build unsigned payloads, verify signed payloads
 * against what was prepared, broadcast, and read chain state.
 */

export interface NetworkRef {
  id: string;
  family: ChainFamily;
  chainId: number | null;
  isTestnet: boolean;
  nativeSymbol: string;
  nativeDecimals: number;
  requiredConfirmations: number;
  avgBlockSeconds: number;
}

export interface AssetRef {
  id: string;
  symbol: string;
  decimals: number;
  kind: AssetKind;
  contractAddress: string | null;
}

export interface Balance {
  value: bigint;
  /** Block number (EVM) or slot (Solana) the value was read at */
  atBlock: bigint;
}

export type FeeSpeed = "slow" | "standard" | "fast";

export interface FeeOption {
  speed: FeeSpeed;
  /** Expected fee in native base units */
  expectedFeeBase: bigint;
  /** Worst-case fee the signed transaction allows */
  maxFeeBase: bigint;
  /** Chain-specific parameters (e.g. maxFeePerGas) as decimal strings */
  params: Record<string, string>;
}

export interface FeeEstimate {
  options: FeeOption[];
  /** Where the numbers came from, e.g. "eth_feeHistory(10 blocks, p10/p50/p90)" */
  method: string;
  estimatedAt: string;
  /** Extra one-off costs, e.g. Solana token-account rent */
  extras: { label: string; amountBase: bigint }[];
}

export interface TransferRequest {
  from: string;
  to: string;
  asset: AssetRef;
  amount: bigint;
  speed: FeeSpeed;
}

/** Arbitrary contract call (approval revocation, swap execution). EVM only. */
export interface CallRequest {
  from: string;
  to: string;
  data: `0x${string}`;
  value: bigint;
  speed: FeeSpeed;
}

export interface PreparedTx {
  /** JSON-safe unsigned transaction, exactly what the client's wallet must sign */
  unsignedTx: Record<string, unknown>;
  fee: FeeEstimate;
  chosen: FeeOption;
  nonce?: bigint;
}

export interface VerifiedSignedTx {
  hash: string;
  from: string;
  nonce?: bigint;
  /** Non-fatal observations, e.g. the wallet raised the fee cap */
  notes: string[];
}

export type ChainTxStatus =
  | { state: "not_found" }
  | { state: "pending" }
  | { state: "included"; success: boolean; blockNumber: bigint; confirmations: number; feeBase: bigint | null; revertReason?: string }
  | { state: "dropped"; reason: string };

export interface NetworkHealth {
  ok: boolean;
  latestBlock: bigint | null;
  latencyMs: number | null;
  error?: string;
  /** Per-endpoint health (host only, never the URL) */
  providers?: { endpoint: string; state: string; latencyMs: number | null; consecutiveFailures: number; successes: number; failures: number; lastError: string | null }[];
  /** False with a single provider: confirmations can't be cross-checked */
  quorumCapable?: boolean;
}

/** One incoming transfer observed on-chain (indexer input). Never inferred from balance changes on EVM/TRON. */
export interface ObservedTransfer {
  txHash: string;
  /** Log index for token transfers; -1 for a transaction's native transfer */
  eventIndex: number;
  blockNumber: bigint;
  /** Block hash (EVM, TRON) or slot as text (Solana) */
  blockHash: string;
  from: string;
  to: string;
  /** Canonical token contract / mint; null for the native asset */
  contract: string | null;
  amount: bigint;
  /** False when the transaction failed on-chain: nothing was received */
  success: boolean;
}

/** What a token contract reports about itself. Never taken from user input. */
export type TokenMetadata = { isContract: false } | { isContract: true; symbol: string | null; name: string | null; decimals: number | null };

/** Provider pool statistics for one network (endpoint hosts only, never full URLs). */
export interface PoolReport {
  networkId: string;
  providers: NonNullable<NetworkHealth["providers"]>;
  quorumCapable: boolean;
  /** Quorum reads where this network's endpoints disagreed, since process start. */
  disagreements: number;
}

export interface ChainAdapter {
  readonly family: ChainFamily;
  /** Canonical form of a valid address, or null. */
  normaliseAddress(address: string): string | null;
  /** Canonical form of a transaction hash / signature / id, or null when malformed. */
  normaliseTxHash(hash: string): string | null;
  getBalance(network: NetworkRef, asset: AssetRef, owner: string): Promise<Balance>;
  prepareTransfer(network: NetworkRef, req: TransferRequest): Promise<PreparedTx>;
  prepareCall?(network: NetworkRef, req: CallRequest): Promise<PreparedTx>;
  /** Checks a signed payload matches the prepared one and was signed by `expectedFrom`. */
  verifySigned(network: NetworkRef, signed: string, prepared: Record<string, unknown>, expectedFrom: string): Promise<VerifiedSignedTx>;
  broadcast(network: NetworkRef, signed: string): Promise<string>;
  getStatus(network: NetworkRef, tx: { hash: string; from: string; nonce: bigint | null; submittedAt: Date; prepared?: Record<string, unknown> }): Promise<ChainTxStatus>;
  health(network: NetworkRef): Promise<NetworkHealth>;
  /** Passive provider statistics for metrics (no RPC calls). */
  poolStats?(): PoolReport[];
  /** Wallet-broadcast mode: does the on-chain transaction match the prepared intent? null = not visible yet. */
  matchesIntentOnChain(network: NetworkRef, hash: string, prepared: Record<string, unknown>, from: string): Promise<boolean | null>;
  /** True when the address holds contract code (Copilot). Families without the concept omit it. */
  isContract?(network: NetworkRef, address: string): Promise<boolean>;
  /** Reads a token contract's metadata from the chain. */
  readTokenMetadata?(network: NetworkRef, contract: string): Promise<TokenMetadata>;

  // ── Incoming-transfer indexing ──
  /** Block-range families (EVM, TRON): current head */
  latestBlockNumber?(network: NetworkRef): Promise<bigint>;
  /** Block-range families: transfers into `recipients` in [from, to]; tokens limited to `tokens` (canonical contracts). */
  scanBlocks?(network: NetworkRef, from: bigint, to: bigint, recipients: Set<string>, tokens: Set<string>, opts: { native: boolean }): Promise<ObservedTransfer[]>;
  /** Block-range families: canonical block hash at a height (cross-checked across providers when possible); null if absent */
  canonicalBlockHash?(network: NetworkRef, height: bigint): Promise<string | null>;
  /** Address-scanned families (Solana): transfers into `owner` newer than `until` */
  scanAddress?(network: NetworkRef, owner: string, until: string | null, tokens: Set<string>, limit: number): Promise<{ transfers: ObservedTransfer[]; newest: string | null; gap: boolean }>;
  /** Address-scanned families: finality of an observed transfer */
  transferFinality?(network: NetworkRef, t: { txHash: string; firstSeenAt: Date }): Promise<"final" | "pending" | "orphaned">;
}

/** Thrown by adapters when every configured RPC endpoint failed. */
export class RpcUnavailableError extends Error {
  constructor(networkId: string, cause?: unknown) {
    super(`RPC unavailable for ${networkId}`);
    this.name = "RpcUnavailableError";
    this.cause = cause;
  }
}

/** Thrown when the network refuses a broadcast (bad nonce, underpriced, insufficient funds...). */
export class BroadcastRejectedError extends Error {
  constructor(
    readonly reasonCode: string,
    message: string,
  ) {
    super(message);
    this.name = "BroadcastRejectedError";
  }
}

/** Thrown by verifySigned. */
export class SignedTxError extends Error {
  constructor(
    readonly kind: "invalid" | "mismatch",
    message: string,
  ) {
    super(message);
    this.name = "SignedTxError";
  }
}
