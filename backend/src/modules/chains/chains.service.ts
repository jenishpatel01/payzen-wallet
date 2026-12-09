import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { AppError, badRequest, ErrorCode, unavailable, unprocessable } from "../../common/errors.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { BlockchainNetwork, SupportedAsset } from "../../generated/prisma/client.js";
import type { ChainFamily, IntentKind } from "../../generated/prisma/enums.js";
import { BroadcastRejectedError, RpcUnavailableError, SignedTxError, type AssetRef, type ChainAdapter, type NetworkRef } from "./chain.types.js";
import type { EvmAdapter } from "./evm.adapter.js";
import type { SolanaAdapter } from "./solana.adapter.js";
import type { TronAdapter } from "./tron.adapter.js";
import { networkDefinition, type NetworkDefinition } from "./network-registry.js";

export const CHAIN_ADAPTERS = Symbol("CHAIN_ADAPTERS");
export interface ChainAdapters {
  EVM: EvmAdapter;
  SOLANA: SolanaAdapter;
  TRON: TronAdapter;
}

/** Human name of an address family, for messages. */
export const FAMILY_LABEL: Record<ChainFamily, string> = { EVM: "EVM", SOLANA: "Solana", TRON: "TRON", BITCOIN: "Bitcoin" };

export const toNetworkRef = (n: BlockchainNetwork): NetworkRef => ({
  id: n.id,
  family: n.family,
  chainId: n.chainId,
  isTestnet: n.isTestnet,
  nativeSymbol: n.nativeSymbol,
  nativeDecimals: n.nativeDecimals,
  requiredConfirmations: n.requiredConfirmations,
  avgBlockSeconds: n.avgBlockSeconds,
});

export const toAssetRef = (a: SupportedAsset): AssetRef => ({
  id: a.id,
  symbol: a.symbol,
  decimals: a.decimals,
  kind: a.kind,
  contractAddress: a.contractAddress,
});

/**
 * Network registry + adapter selection. The single place that decides whether
 * a network may be read from or transacted on:
 *   - the network row must be enabled and IMPLEMENTED,
 *   - RPC URLs must be configured for it,
 *   - mainnets additionally need ALLOW_MAINNET=true (off by default).
 */
@Injectable()
export class ChainsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    @Inject(CHAIN_ADAPTERS) private readonly adapters: ChainAdapters,
  ) {}

  adapter(family: "EVM"): EvmAdapter;
  adapter(family: "SOLANA"): SolanaAdapter;
  adapter(family: "TRON"): TronAdapter;
  adapter(family: ChainFamily): ChainAdapter;
  adapter(family: ChainFamily): ChainAdapter {
    if (family === "EVM") return this.adapters.EVM;
    if (family === "SOLANA") return this.adapters.SOLANA;
    if (family === "TRON") return this.adapters.TRON;
    throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, "Bitcoin is not supported by this backend yet");
  }

  async listNetworks(opts: { includeTestnets?: boolean } = {}) {
    const rows = await this.prisma.blockchainNetwork.findMany({ orderBy: [{ isTestnet: "asc" }, { name: "asc" }] });
    return rows.filter((n) => opts.includeTestnets !== false || !n.isTestnet).map((n) => this.present(n));
  }

  present(n: BlockchainNetwork) {
    const rpcConfigured = (this.env.rpcUrls[n.id]?.length ?? 0) > 0;
    const usable = n.enabled && n.integrationStatus === "IMPLEMENTED" && rpcConfigured;
    const def = networkDefinition(n.id);
    return {
      id: n.id,
      key: n.key,
      name: n.name,
      family: n.family.toLowerCase(),
      chainId: n.chainId,
      isTestnet: n.isTestnet,
      nativeSymbol: n.nativeSymbol,
      nativeDecimals: n.nativeDecimals,
      requiredConfirmations: n.requiredConfirmations,
      avgBlockSeconds: n.avgBlockSeconds,
      explorerTxUrl: n.explorerTxUrl,
      integrationStatus: n.integrationStatus.toLowerCase(),
      enabled: n.enabled,
      rpcConfigured,
      /** Balances and history can be read */
      readable: usable,
      /** Transactions can be prepared/broadcast */
      transactable: usable && (n.isTestnet || this.env.ALLOW_MAINNET),
      explorerAddressUrl: def?.explorer.addressUrl ?? null,
      capabilities: def
        ? { txTypes: def.txTypes, tokenStandards: def.tokenStandards, feeModel: def.feeModel, feeEstimation: def.feeEstimation }
        : null,
      verification: def?.verification ?? { liveRead: null, liveTransaction: null },
      /** What the evidence supports. Only "live_transaction_verified" may be labelled "supported". */
      supportLevel: supportLevel(n, def),
    };
  }

  async getNetwork(id: string) {
    const n = await this.prisma.blockchainNetwork.findUnique({ where: { id } });
    if (!n) throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, `Unknown network "${id}"`);
    return n;
  }

  /** Network usable for reads (balances, status). */
  async readableNetwork(id: string) {
    const n = await this.getNetwork(id);
    if (!n.enabled || n.integrationStatus !== "IMPLEMENTED")
      throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, `${n.name} is not supported yet`);
    if (!this.env.rpcUrls[n.id]?.length) throw unavailable(ErrorCode.RPC_UNAVAILABLE, `${n.name} has no RPC provider configured`);
    return n;
  }

  /** Network usable for preparing and broadcasting transactions. */
  /**
   * Kill switch (TRANSACTIONS_PAUSED), checked when a transaction is prepared and again when it is
   * submitted. Revoking a token approval stays allowed: it only takes risk away.
   */
  assertTransactionsOpen(kind: IntentKind) {
    if (this.env.TRANSACTIONS_PAUSED && kind !== "APPROVAL_REVOKE")
      throw unavailable(ErrorCode.TRANSACTIONS_PAUSED, "Sending is paused on PAYZEN for now. Your wallets and keys aren't affected. Try again later.");
  }

  async transactableNetwork(id: string) {
    const n = await this.readableNetwork(id);
    if (!n.isTestnet && !this.env.ALLOW_MAINNET)
      throw unprocessable(ErrorCode.MAINNET_DISABLED, `${n.name} mainnet transactions are disabled in this environment`);
    return n;
  }

  async getAsset(networkId: string, assetId: string) {
    const a = await this.prisma.supportedAsset.findFirst({ where: { id: assetId, networkId, enabled: true } });
    if (!a) throw unprocessable(ErrorCode.UNSUPPORTED_ASSET, "This asset isn't supported on the selected network");
    return a;
  }

  nativeAsset(networkId: string) {
    return this.prisma.supportedAsset.findFirstOrThrow({ where: { networkId, kind: "NATIVE" } });
  }

  /** Validates and canonicalises an address for a family. Throws INVALID_ADDRESS. */
  normaliseAddress(family: ChainFamily, value: string, label = "address") {
    const out = this.adapter(family).normaliseAddress(value);
    if (!out) {
      const looksEvm = /^0x[0-9a-fA-F]{40}$/.test(value.trim());
      const hint = looksEvm && family !== "EVM" ? " That looks like an EVM address." : "";
      throw unprocessable(ErrorCode.INVALID_ADDRESS, `Not a valid ${FAMILY_LABEL[family]} ${label}.${hint}`);
    }
    return out;
  }

  /** Translates adapter errors into API errors. */
  static mapError(err: unknown): never {
    if (err instanceof AppError) throw err;
    if (err instanceof RpcUnavailableError)
      throw unavailable(ErrorCode.RPC_UNAVAILABLE, "The blockchain provider is unavailable right now. Nothing was sent; try again shortly.");
    if (err instanceof BroadcastRejectedError) throw unprocessable(ErrorCode.BROADCAST_REJECTED, err.message, { reason: err.reasonCode });
    if (err instanceof SignedTxError)
      throw err.kind === "mismatch" ? unprocessable(ErrorCode.SIGNED_TX_MISMATCH, err.message) : badRequest(ErrorCode.SIGNED_TX_INVALID, err.message);
    throw err;
  }
}

export type SupportLevel = "planned" | "mock_tested" | "live_read_verified" | "live_transaction_verified";

/** Evidence ladder: built and mock-tested → live reads checked → a real transaction confirmed through PAYZEN. */
export function supportLevel(n: Pick<BlockchainNetwork, "integrationStatus">, def: NetworkDefinition | null): SupportLevel {
  if (n.integrationStatus !== "IMPLEMENTED") return "planned";
  if (def?.verification.liveTransaction) return "live_transaction_verified";
  if (def?.verification.liveRead) return "live_read_verified";
  return "mock_tested";
}
