import { Injectable, Logger } from "@nestjs/common";
import { ErrorCode, unprocessable } from "../../common/errors.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { AssetKind, ChainFamily } from "../../generated/prisma/enums.js";
import type { SupportedAsset } from "../../generated/prisma/client.js";
import { RpcUnavailableError, type TokenMetadata } from "./chain.types.js";
import { ChainsService, toNetworkRef } from "./chains.service.js";
import { networkDefinition } from "./network-registry.js";

/** Token kind a family's tokens are stored as. BEP-20 is ERC-20 compatible and shares the kind. */
const TOKEN_KIND: Partial<Record<ChainFamily, AssetKind>> = { EVM: "ERC20", SOLANA: "SPL", TRON: "TRC20" };

/** Human token standard for a network (BEP-20 on BNB Smart Chain, ERC-20 elsewhere on EVM). */
export function tokenStandard(networkId: string, kind: AssetKind): string {
  if (kind === "NATIVE") return "native";
  if (kind === "SPL") return "SPL";
  if (kind === "TRC20") return "TRC-20";
  return networkDefinition(networkId)?.tokenStandards[0] ?? "ERC-20";
}

/** On-chain strings are attacker-controlled: printable characters only, bounded length. */
export function cleanTokenText(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  // eslint-disable-next-line no-control-regex
  const out = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, max);
  return out || null;
}

export interface TokenCheck {
  assetId: string;
  networkId: string;
  symbol: string;
  ok: boolean;
  problem: string | null;
}

/**
 * Token registry: verified assets (seeded from issuer documentation) and
 * custom tokens (added by users from a contract address).
 *
 * - Metadata for custom tokens is read from the contract; nothing the user
 *   types (symbol, name, decimals) is stored.
 * - One row per (network, contract), so the same contract added twice is
 *   deduplicated. Symbols are not identities: a custom "USDC" is flagged when a
 *   verified USDC with a different contract exists on that network.
 * - `validate()` re-reads verified tokens on-chain; any disagreement disables
 *   the token until someone reviews it.
 */
@Injectable()
export class TokenRegistryService {
  private readonly log = new Logger("TokenRegistry");

  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
  ) {}

  private async read(networkId: string, contractInput: string) {
    const network = await this.chains.readableNetwork(networkId);
    const kind = TOKEN_KIND[network.family];
    const adapter = this.chains.adapter(network.family);
    if (!kind || !adapter.readTokenMetadata) throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, `Tokens aren't supported on ${network.name}`);
    const contract = this.chains.normaliseAddress(network.family, contractInput, "token contract address");
    let meta: TokenMetadata;
    try {
      meta = await adapter.readTokenMetadata(toNetworkRef(network), contract);
    } catch (err) {
      ChainsService.mapError(err);
    }
    return { network, kind, contract, meta };
  }

  /** What the chain says about a contract, and whether the registry already knows it. Nothing is stored. */
  async inspect(networkId: string, contractInput: string) {
    const { network, kind, contract, meta } = await this.read(networkId, contractInput);
    const known = await this.prisma.supportedAsset.findUnique({ where: { networkId_contractAddress: { networkId: network.id, contractAddress: contract } } });
    const symbol = meta.isContract ? cleanTokenText(meta.symbol, 16) : null;
    return {
      networkId: network.id,
      contractAddress: contract,
      standard: tokenStandard(network.id, kind),
      isContract: meta.isContract,
      onchain: meta.isContract ? { symbol, name: cleanTokenText(meta.name, 64), decimals: meta.decimals } : null,
      registry: known ? { assetId: known.id, verified: known.verified, custom: known.isCustom, enabled: known.enabled } : null,
      symbolCollision: symbol ? await this.collision(network.id, symbol, contract) : null,
    };
  }

  /** A verified token on the same network with the same symbol but another contract: a classic impersonation. */
  private async collision(networkId: string, symbol: string, contract: string) {
    const other = await this.prisma.supportedAsset.findFirst({
      where: { networkId, verified: true, isCustom: false, symbol: { equals: symbol, mode: "insensitive" }, NOT: { contractAddress: contract } },
    });
    return other ? { verifiedAssetId: other.id, verifiedContract: other.contractAddress } : null;
  }

  /** Adds (or reuses) a custom token row for a contract. Returns the row and any symbol collision. */
  async addCustom(userId: string, networkId: string, contractInput: string): Promise<{ asset: SupportedAsset; symbolCollision: Awaited<ReturnType<TokenRegistryService["collision"]>> }> {
    const { network, kind, contract, meta } = await this.read(networkId, contractInput);
    const existing = await this.prisma.supportedAsset.findUnique({ where: { networkId_contractAddress: { networkId: network.id, contractAddress: contract } } });
    if (existing) {
      if (!existing.enabled) throw unprocessable(ErrorCode.UNSUPPORTED_ASSET, "This token is disabled in PAYZEN");
      return { asset: existing, symbolCollision: existing.verified ? null : await this.collision(network.id, existing.symbol, contract) };
    }
    if (!meta.isContract) throw unprocessable(ErrorCode.UNSUPPORTED_ASSET, "There is no token contract at that address on this network");
    if (meta.decimals === null || !Number.isInteger(meta.decimals) || meta.decimals < 0 || meta.decimals > 36)
      throw unprocessable(ErrorCode.UNSUPPORTED_ASSET, "That contract doesn't report valid token decimals");
    const symbol = cleanTokenText(meta.symbol, 16) ?? "UNKNOWN";
    const name = cleanTokenText(meta.name, 64) ?? symbol;
    const asset = await this.prisma.supportedAsset
      .create({
        data: { networkId: network.id, kind, contractAddress: contract, symbol, name, decimals: meta.decimals, verified: false, isCustom: true, addedByUserId: userId, priceSourceId: null, onchainCheckedAt: new Date() },
      })
      .catch(async (err: { code?: string }) => {
        // Added concurrently by someone else: same contract, same row.
        if (err.code === "P2002") return this.prisma.supportedAsset.findUniqueOrThrow({ where: { networkId_contractAddress: { networkId: network.id, contractAddress: contract } } });
        throw err;
      });
    return { asset, symbolCollision: await this.collision(network.id, symbol, contract) };
  }

  /**
   * Re-reads every enabled verified token on readable networks and compares
   * contract code, decimals and symbol with the registry. A mismatch disables
   * the token (balances and sends refuse it) and records why.
   */
  async validate(networkId?: string): Promise<TokenCheck[]> {
    const tokens = await this.prisma.supportedAsset.findMany({
      where: { kind: { not: "NATIVE" }, isCustom: false, enabled: true, ...(networkId ? { networkId } : {}), network: { enabled: true, integrationStatus: "IMPLEMENTED" } },
      orderBy: [{ networkId: "asc" }, { symbol: "asc" }],
    });
    const out: TokenCheck[] = [];
    for (const t of tokens) {
      let meta: TokenMetadata;
      try {
        ({ meta } = await this.read(t.networkId, t.contractAddress!));
      } catch (err) {
        const reason = err instanceof RpcUnavailableError || (err as { code?: string }).code === "RPC_UNAVAILABLE" ? "rpc unavailable" : "read failed";
        out.push({ assetId: t.id, networkId: t.networkId, symbol: t.symbol, ok: false, problem: `not checked: ${reason}` });
        continue;
      }
      const problems: string[] = [];
      if (!meta.isContract) problems.push("no contract code at the address");
      else {
        if (meta.decimals !== t.decimals) problems.push(`decimals ${meta.decimals ?? "unreadable"} on-chain, ${t.decimals} in registry`);
        const sym = cleanTokenText(meta.symbol, 16);
        // Solana mints carry no symbol without the Metaplex metadata program; absence is not a mismatch.
        if (sym !== null && sym.toUpperCase() !== t.symbol.toUpperCase()) problems.push(`symbol "${sym}" on-chain, "${t.symbol}" in registry`);
      }
      const problem = problems.length ? problems.join("; ") : null;
      await this.prisma.supportedAsset.update({
        where: { id: t.id },
        data: { onchainCheckedAt: new Date(), onchainMismatch: problem, ...(problem ? { enabled: false } : {}) },
      });
      if (problem) this.log.error(`${t.networkId} ${t.symbol}: disabled after on-chain check: ${problem}`);
      out.push({ assetId: t.id, networkId: t.networkId, symbol: t.symbol, ok: !problem, problem });
    }
    return out;
  }
}
