import { Injectable } from "@nestjs/common";
import { getBase58Encoder, getPublicKeyFromAddress, address as solAddress, verifySignature, type SignatureBytes } from "@solana/kit";
import { utils as tronUtils } from "tronweb";
import { getAddress, verifyMessage } from "viem";
import { fromBaseUnits } from "../../common/amounts.js";
import { randomToken } from "../../common/crypto.js";
import { conflict, ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { ChainFamily, WalletKind } from "../../generated/prisma/enums.js";
import { RpcUnavailableError } from "../chains/chain.types.js";
import { ChainsService, toAssetRef, toNetworkRef } from "../chains/chains.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";

export interface AccountInput {
  family: "EVM" | "SOLANA" | "TRON";
  address: string;
  label?: string;
}

const CHALLENGE_TTL_MS = 10 * 60_000;

/** EVM addresses are stored lower-case and shown EIP-55 checksummed. */
export const displayAddress = (family: ChainFamily, a: string) => (family === "EVM" ? getAddress(a) : a);

const walletInclude = {
  accounts: {
    orderBy: { createdAt: "asc" as const },
    include: { assets: { include: { asset: true }, where: { hidden: false } } },
  },
};

/**
 * Wallet metadata (non-custodial). PAYZEN stores public addresses and labels
 * only. Keys and recovery phrases stay in the user's device/wallet: no endpoint
 * accepts them. Associating an address does NOT prove control of it; that needs
 * a signed ownership challenge (ownershipVerified).
 */
@Injectable()
export class WalletsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
    private readonly audit: AuditService,
    private readonly securityEvents: SecurityEventsService,
  ) {}

  async list(userId: string) {
    const rows = await this.prisma.wallet.findMany({ where: { userId, deletedAt: null }, orderBy: { createdAt: "asc" }, include: walletInclude });
    return rows.map((w) => this.present(w));
  }

  async owned(userId: string, walletId: string) {
    const w = await this.prisma.wallet.findFirst({ where: { id: walletId, userId, deletedAt: null }, include: walletInclude });
    if (!w) throw notFound("Wallet");
    return w;
  }

  /** Loads an account the user owns (through an active wallet). */
  async ownedAccount(userId: string, accountId: string) {
    const a = await this.prisma.walletAccount.findFirst({ where: { id: accountId, wallet: { userId, deletedAt: null } }, include: { wallet: true } });
    if (!a) throw notFound("Wallet account");
    return a;
  }

  async get(userId: string, walletId: string) {
    return this.present(await this.owned(userId, walletId));
  }

  async create(
    userId: string,
    input: { name: string; kind: WalletKind; connector?: string; tone?: string; backupConfirmed?: boolean; accounts: AccountInput[] },
    client: ClientInfo,
  ) {
    const accounts = await this.normaliseAccounts(userId, input.accounts);
    const wallet = await this.prisma.wallet.create({
      data: {
        userId,
        name: input.name,
        kind: input.kind,
        connector: input.connector,
        tone: input.tone ?? "emerald",
        backupConfirmedAt: input.backupConfirmed ? new Date() : null,
        accounts: { create: accounts.map((a) => ({ family: a.family, address: a.address, label: a.label })) },
      },
      include: { accounts: true },
    });
    for (const acc of wallet.accounts) await this.trackNativeAssets(acc.id, acc.family);
    await this.securityEvents.record(userId, "WALLET_ADDED", { client, metadata: { walletId: wallet.id, kind: input.kind } });
    await this.audit.record({ actorUserId: userId, action: "wallet.create", targetType: "wallet", targetId: wallet.id, metadata: { kind: input.kind, accounts: accounts.length }, client });
    return this.get(userId, wallet.id);
  }

  private async normaliseAccounts(userId: string, list: AccountInput[]) {
    const out = list.map((a) => ({ ...a, address: this.chains.normaliseAddress(a.family, a.address) }));
    const keys = new Set<string>();
    for (const a of out) {
      const k = `${a.family}:${a.address}`;
      if (keys.has(k)) throw unprocessable(ErrorCode.VALIDATION_FAILED, "The same address is listed twice");
      keys.add(k);
    }
    const dup = await this.prisma.walletAccount.findFirst({
      where: { wallet: { userId, deletedAt: null }, OR: out.map((a) => ({ family: a.family, address: a.address })) },
    });
    if (dup) throw conflict(ErrorCode.CONFLICT, "This address is already in one of your wallets");
    return out;
  }

  /** Tracks the native asset of every enabled, implemented network of the account's family. */
  private async trackNativeAssets(accountId: string, family: ChainFamily) {
    const natives = await this.prisma.supportedAsset.findMany({
      where: { kind: "NATIVE", enabled: true, network: { family, enabled: true, integrationStatus: "IMPLEMENTED" } },
    });
    if (natives.length)
      await this.prisma.walletAsset.createMany({ data: natives.map((a) => ({ accountId, assetId: a.id })), skipDuplicates: true });
  }

  async addAccount(userId: string, walletId: string, input: AccountInput, client: ClientInfo) {
    await this.owned(userId, walletId);
    const [a] = await this.normaliseAccounts(userId, [input]);
    const acc = await this.prisma.walletAccount.create({ data: { walletId, family: a!.family, address: a!.address, label: a!.label } });
    await this.trackNativeAssets(acc.id, acc.family);
    await this.audit.record({ actorUserId: userId, action: "wallet.account.add", targetType: "wallet_account", targetId: acc.id, client });
    return this.get(userId, walletId);
  }

  async update(userId: string, walletId: string, patch: { name?: string; tone?: string; backupConfirmed?: boolean }, client: ClientInfo) {
    const w = await this.owned(userId, walletId);
    await this.prisma.wallet.update({
      where: { id: w.id },
      data: {
        name: patch.name,
        tone: patch.tone,
        ...(patch.backupConfirmed !== undefined ? { backupConfirmedAt: patch.backupConfirmed ? (w.backupConfirmedAt ?? new Date()) : null } : {}),
      },
    });
    await this.audit.record({ actorUserId: userId, action: "wallet.update", targetType: "wallet", targetId: w.id, metadata: { fields: Object.keys(patch) }, client });
    return this.get(userId, walletId);
  }

  /** Removes the wallet from PAYZEN. Funds are on-chain and unaffected; history is kept (soft delete). */
  async remove(userId: string, walletId: string, client: ClientInfo) {
    const w = await this.owned(userId, walletId);
    await this.prisma.wallet.update({ where: { id: w.id }, data: { deletedAt: new Date(), status: "ARCHIVED" } });
    await this.securityEvents.record(userId, "WALLET_REMOVED", { client, metadata: { walletId } });
    await this.audit.record({ actorUserId: userId, action: "wallet.remove", targetType: "wallet", targetId: w.id, client });
    return { removed: true, note: "Removed from PAYZEN only. Your funds stay on-chain and remain accessible with your keys." };
  }

  // ── Ownership proof ──────────────────────────────────────────────────────

  async ownershipChallenge(userId: string, accountId: string) {
    const acc = await this.ownedAccount(userId, accountId);
    const issued = new Date();
    const expires = new Date(issued.getTime() + CHALLENGE_TTL_MS);
    const message = [
      "PAYZEN wants you to confirm you control this address:",
      displayAddress(acc.family, acc.address),
      "",
      "Signing proves ownership only. It does not authorise any transaction, approval or spending.",
      "",
      `Account: ${acc.id}`,
      `Nonce: ${randomToken(16)}`,
      `Issued At: ${issued.toISOString()}`,
      `Expiration Time: ${expires.toISOString()}`,
    ].join("\n");
    const c = await this.prisma.ownershipChallenge.create({ data: { accountId: acc.id, message, expiresAt: expires } });
    const signWith = { EVM: "personal_sign (EIP-191)", SOLANA: "signMessage (ed25519, base58 signature)", TRON: "signMessageV2 (TIP-191, hex signature)", BITCOIN: "unsupported" }[acc.family];
    return { challengeId: c.id, message, expiresAt: expires, signWith };
  }

  async proveOwnership(userId: string, accountId: string, input: { challengeId: string; signature: string }, client: ClientInfo) {
    const acc = await this.ownedAccount(userId, accountId);
    const c = await this.prisma.ownershipChallenge.findFirst({ where: { id: input.challengeId, accountId: acc.id, consumedAt: null } });
    if (!c || c.expiresAt <= new Date()) throw unprocessable(ErrorCode.INVALID_CODE, "This challenge has expired. Request a new one.");
    const consumed = await this.prisma.ownershipChallenge.updateMany({ where: { id: c.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (!consumed.count) throw unprocessable(ErrorCode.INVALID_CODE, "This challenge was already used");

    let valid: boolean;
    try {
      if (acc.family === "EVM") {
        if (!/^0x[0-9a-fA-F]{130}$/.test(input.signature)) throw new Error("bad sig");
        valid = await verifyMessage({ address: getAddress(acc.address), message: c.message, signature: input.signature as `0x${string}` });
      } else if (acc.family === "TRON") {
        // TIP-191 ("\x19TRON Signed Message:\n" + length): TronLink signMessageV2. Recovers the signer's base58 address.
        if (!/^(0x)?[0-9a-fA-F]{130}$/.test(input.signature)) throw new Error("bad sig");
        valid = tronUtils.message.verifyMessage(c.message, input.signature) === acc.address;
      } else {
        const sig = getBase58Encoder().encode(input.signature) as unknown as SignatureBytes;
        if (sig.length !== 64) throw new Error("bad sig");
        const key = await getPublicKeyFromAddress(solAddress(acc.address));
        valid = await verifySignature(key, sig, new TextEncoder().encode(c.message));
      }
    } catch {
      valid = false;
    }
    if (!valid) throw unprocessable(ErrorCode.SIGNED_TX_INVALID, "The signature doesn't match this address");
    await this.prisma.walletAccount.update({ where: { id: acc.id }, data: { ownershipVerifiedAt: new Date() } });
    await this.securityEvents.record(userId, "ADDRESS_OWNERSHIP_VERIFIED", { client, metadata: { accountId: acc.id } });
    return { ownershipVerified: true };
  }

  // ── Assets & balances ────────────────────────────────────────────────────

  /** Throws 404 unless the account belongs to this user's wallet. */
  async ownedAccountInWallet(userId: string, walletId: string, accountId: string) {
    const w = await this.owned(userId, walletId);
    const acc = w.accounts.find((a) => a.id === accountId);
    if (!acc) throw notFound("Wallet account");
    return acc;
  }

  async trackAsset(userId: string, walletId: string, input: { accountId: string; assetId: string }) {
    const w = await this.owned(userId, walletId);
    const acc = w.accounts.find((a) => a.id === input.accountId);
    if (!acc) throw notFound("Wallet account");
    const asset = await this.prisma.supportedAsset.findFirst({ where: { id: input.assetId, enabled: true }, include: { network: true } });
    if (!asset || asset.network.family !== acc.family) throw unprocessable(ErrorCode.UNSUPPORTED_ASSET, "This asset can't be held by this account");
    await this.prisma.walletAsset.upsert({
      where: { accountId_assetId: { accountId: acc.id, assetId: asset.id } },
      create: { accountId: acc.id, assetId: asset.id },
      update: { hidden: false },
    });
    return this.get(userId, walletId);
  }

  /**
   * Reads live balances from the chain for every tracked asset. Each item
   * reports its own outcome, so one unavailable RPC doesn't hide the rest.
   */
  async refreshBalances(userId: string, walletId: string) {
    const w = await this.owned(userId, walletId);
    type Result = { walletAssetId: string; networkId: string; symbol: string; ok: boolean; error?: string };
    const failure = (err: unknown) => (err instanceof RpcUnavailableError ? "RPC_UNAVAILABLE" : ((err as { code?: string }).code ?? "READ_FAILED"));

    // Networks are read in parallel (each has its own providers), the assets of one network one
    // after another, so a refresh costs about one network's reads instead of all of them in a row.
    const byNetwork = new Map<string, { acc: (typeof w.accounts)[number]; wa: (typeof w.accounts)[number]["assets"][number] }[]>();
    for (const acc of w.accounts) for (const wa of acc.assets) byNetwork.set(wa.asset.networkId, [...(byNetwork.get(wa.asset.networkId) ?? []), { acc, wa }]);

    const perNetwork = await Promise.all(
      [...byNetwork].map(async ([networkId, items]): Promise<Result[]> => {
        let n: Awaited<ReturnType<ChainsService["readableNetwork"]>>;
        try {
          n = await this.chains.readableNetwork(networkId);
        } catch (err) {
          return items.map(({ wa }) => ({ walletAssetId: wa.id, networkId, symbol: wa.asset.symbol, ok: false, error: failure(err) }));
        }
        const adapter = this.chains.adapter(n.family);
        const out: Result[] = [];
        for (const { acc, wa } of items) {
          try {
            const bal = await adapter.getBalance(toNetworkRef(n), toAssetRef(wa.asset), acc.address);
            // Two refreshes can overlap; a reading never replaces one taken at a later block.
            await this.prisma.walletAsset.updateMany({
              where: { id: wa.id, OR: [{ balanceBlock: null }, { balanceBlock: { lte: bal.atBlock } }] },
              data: { balanceBase: bal.value.toString(), balanceBlock: bal.atBlock, balanceFetchedAt: new Date() },
            });
            out.push({ walletAssetId: wa.id, networkId, symbol: wa.asset.symbol, ok: true });
          } catch (err) {
            out.push({ walletAssetId: wa.id, networkId, symbol: wa.asset.symbol, ok: false, error: failure(err) });
          }
        }
        return out;
      }),
    );
    // Same order as the wallet's accounts and assets, as before.
    const results = perNetwork.flat();
    const order = new Map(w.accounts.flatMap((a) => a.assets).map((wa, i) => [wa.id, i]));
    results.sort((a, b) => order.get(a.walletAssetId)! - order.get(b.walletAssetId)!);
    return { wallet: await this.get(userId, walletId), results };
  }

  present(w: Awaited<ReturnType<WalletsService["owned"]>>) {
    return {
      id: w.id,
      name: w.name,
      kind: w.kind.toLowerCase(),
      custody: "non-custodial" as const,
      connector: w.connector,
      tone: w.tone,
      status: w.status.toLowerCase(),
      backupConfirmed: w.backupConfirmedAt !== null,
      createdAt: w.createdAt,
      accounts: w.accounts.map((a) => ({
        id: a.id,
        family: a.family.toLowerCase(),
        address: displayAddress(a.family, a.address),
        label: a.label,
        ownershipVerified: a.ownershipVerifiedAt !== null,
        assets: a.assets.map((wa) => ({
          id: wa.id,
          assetId: wa.assetId,
          networkId: wa.asset.networkId,
          symbol: wa.asset.symbol,
          decimals: wa.asset.decimals,
          verified: wa.asset.verified,
          custom: wa.asset.isCustom,
          balance:
            wa.balanceBase === null
              ? null
              : { base: wa.balanceBase.toFixed(), formatted: fromBaseUnits(BigInt(wa.balanceBase.toFixed()), wa.asset.decimals), atBlock: wa.balanceBlock?.toString() ?? null, fetchedAt: wa.balanceFetchedAt },
        })),
      })),
    };
  }
}
