import { Injectable } from "@nestjs/common";
import { encodeFunctionData, erc20Abi, getAddress } from "viem";
import { fromBaseUnits } from "../../common/amounts.js";
import { ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { ChainsService, toNetworkRef } from "../chains/chains.service.js";
import { CopilotService } from "../copilot/copilot.service.js";
import { WalletsService } from "../wallets/wallets.service.js";
import { SecurityEventsService } from "./security-events.service.js";

const UNLIMITED_FLOOR = 1n << 160n;
/** Most RPC providers cap eth_getLogs ranges; scan in bounded chunks. */
const CHUNK = 10_000n;
const MAX_CHUNKS = 5;

/**
 * Approval Firewall (EVM ERC-20).
 * - Discovery: Approval(owner, spender) logs in a bounded recent window.
 * - Truth: the CURRENT allowance read from the token contract.
 * - Revocation: an unsigned approve(spender, 0) for the user to sign. The row
 *   becomes REVOKED only after the allowance reads back as zero on-chain.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
    private readonly wallets: WalletsService,
    private readonly copilot: CopilotService,
    private readonly securityEvents: SecurityEventsService,
    private readonly audit: AuditService,
  ) {}

  async list(userId: string) {
    const rows = await this.prisma.tokenApproval.findMany({
      where: { account: { wallet: { userId, deletedAt: null } } },
      orderBy: [{ status: "asc" }, { isUnlimited: "desc" }, { updatedAt: "desc" }],
      include: { account: true },
    });
    const tokens = await this.prisma.supportedAsset.findMany({ where: { contractAddress: { in: rows.map((r) => r.tokenAddress) } } });
    return rows.map((r) => {
      const token = tokens.find((t) => t.contractAddress === r.tokenAddress && t.networkId === r.networkId);
      const allowance = r.allowanceBase !== null ? BigInt(r.allowanceBase.toFixed()) : null;
      const indicators: { code: string; basis: "verified" | "heuristic"; message: string }[] = [];
      if (r.isUnlimited) indicators.push({ code: "UNLIMITED", basis: "verified", message: "Unlimited allowance: the spender can move all of this token until revoked." });
      if (!r.spenderLabel) indicators.push({ code: "UNLABELLED_SPENDER", basis: "heuristic", message: "PAYZEN doesn't recognise this spender." });
      return {
        id: r.id,
        accountId: r.accountId,
        owner: getAddress(r.account.address),
        networkId: r.networkId,
        token: { address: getAddress(r.tokenAddress), symbol: token?.symbol ?? null, decimals: token?.decimals ?? null },
        spender: { address: getAddress(r.spenderAddress), label: r.spenderLabel },
        allowance:
          allowance === null ? null : { base: allowance.toString(), formatted: r.isUnlimited ? "unlimited" : token ? fromBaseUnits(allowance, token.decimals) : allowance.toString(), unlimited: r.isUnlimited },
        status: r.status.toLowerCase(),
        source: r.source.toLowerCase(),
        riskIndicators: indicators,
        lastCheckedAt: r.lastCheckedAt,
        lastCheckedBlock: r.lastCheckedBlock?.toString() ?? null,
      };
    });
  }

  /** Discovers approvals from recent logs, then reads every known pair's live allowance. */
  async scan(userId: string, input: { accountId: string; networkId: string; blocks?: number }) {
    const acc = await this.wallets.ownedAccount(userId, input.accountId);
    const network = await this.chains.readableNetwork(input.networkId);
    if (network.family !== "EVM" || acc.family !== "EVM") throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, "Approval scanning is available for EVM networks");
    const evm = this.chains.adapter("EVM");
    const net = toNetworkRef(network);
    const span = BigInt(Math.min(input.blocks ?? 20_000, Number(CHUNK) * MAX_CHUNKS));
    try {
      const latest = await evm.latestBlock(net);
      const from = latest > span ? latest - span : 0n;
      const found = new Map<string, { token: string; spender: string }>();
      for (let start = from; start <= latest; start += CHUNK) {
        const end = start + CHUNK - 1n > latest ? latest : start + CHUNK - 1n;
        for (const l of await evm.scanApprovalLogs(net, acc.address, start, end)) found.set(`${l.token}:${l.spender}`, l);
      }
      for (const { token, spender } of found.values()) {
        await this.prisma.tokenApproval.upsert({
          where: { accountId_networkId_tokenAddress_spenderAddress: { accountId: acc.id, networkId: network.id, tokenAddress: token, spenderAddress: spender } },
          create: { accountId: acc.id, networkId: network.id, tokenAddress: token, spenderAddress: spender, source: "LOG_SCAN" },
          update: {},
        });
      }
      const pairs = await this.prisma.tokenApproval.findMany({ where: { accountId: acc.id, networkId: network.id } });
      for (const p of pairs) await this.readAllowance(p.id);
      return { scannedBlocks: { from: from.toString(), to: latest.toString() }, discovered: found.size, approvals: await this.list(userId) };
    } catch (err) {
      ChainsService.mapError(err);
    }
  }

  async refresh(userId: string, id: string) {
    await this.owned(userId, id);
    try {
      await this.readAllowance(id);
    } catch (err) {
      ChainsService.mapError(err);
    }
    return (await this.list(userId)).find((a) => a.id === id);
  }

  private async readAllowance(id: string) {
    const a = await this.prisma.tokenApproval.findUniqueOrThrow({ where: { id }, include: { account: true } });
    const network = await this.chains.readableNetwork(a.networkId);
    const { value, atBlock } = await this.chains.adapter("EVM").readAllowance(toNetworkRef(network), a.tokenAddress, a.account.address, a.spenderAddress);
    await this.prisma.tokenApproval.update({
      where: { id },
      data: { allowanceBase: value.toString(), isUnlimited: value >= UNLIMITED_FLOOR, status: value === 0n ? "REVOKED" : "ACTIVE", lastCheckedAt: new Date(), lastCheckedBlock: atBlock },
    });
  }

  private async owned(userId: string, id: string) {
    const a = await this.prisma.tokenApproval.findFirst({ where: { id, account: { wallet: { userId, deletedAt: null } } }, include: { account: true } });
    if (!a) throw notFound("Approval");
    return a;
  }

  /** Builds an unsigned approve(spender, 0). Submit it through POST /transactions/submit. */
  async prepareRevoke(userId: string, id: string, speed: "slow" | "standard" | "fast", client: ClientInfo) {
    const a = await this.owned(userId, id);
    if (a.status === "REVOKED") throw unprocessable(ErrorCode.CONFLICT, "This allowance is already zero on-chain");
    if (a.account.family !== "EVM") throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, "Only EVM approvals can be revoked here");
    const network = await this.chains.transactableNetwork(a.networkId);
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [getAddress(a.spenderAddress), 0n] });
    const evm = this.chains.adapter("EVM");
    let prepared;
    try {
      prepared = await evm.prepareCall(toNetworkRef(network), { from: a.account.address, to: a.tokenAddress, data, value: 0n, speed });
    } catch (err) {
      ChainsService.mapError(err);
    }
    const analysis = await this.copilot.analyze({ userId, network, from: a.account.address, to: a.tokenAddress, value: 0n, data, feeBase: prepared.chosen.expectedFeeBase });
    const intent = await this.prisma.transactionIntent.create({
      data: {
        userId,
        accountId: a.accountId,
        networkId: network.id,
        assetId: null,
        kind: "APPROVAL_REVOKE",
        toAddress: a.tokenAddress,
        amountBase: "0",
        unsignedTx: prepared.unsignedTx as Prisma.InputJsonValue,
        feeEstimate: {
          method: prepared.fee.method,
          options: prepared.fee.options.map((o) => ({ speed: o.speed, expectedFeeBase: o.expectedFeeBase.toString(), maxFeeBase: o.maxFeeBase.toString() })),
        } as Prisma.InputJsonValue,
        analysis: analysis as unknown as Prisma.InputJsonValue,
        approvalId: a.id,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    await this.securityEvents.record(userId, "APPROVAL_REVOKE_PREPARED", { client, metadata: { approvalId: a.id } });
    await this.audit.record({ actorUserId: userId, action: "approval.revoke.prepare", targetType: "token_approval", targetId: a.id, client });
    const native = await this.chains.nativeAsset(network.id);
    return {
      intentId: intent.id,
      expiresAt: intent.expiresAt,
      unsignedTransaction: { family: "evm", ...prepared.unsignedTx },
      fee: { estimate: true, symbol: native.symbol, expected: fromBaseUnits(prepared.chosen.expectedFeeBase, native.decimals), max: fromBaseUnits(prepared.chosen.maxFeeBase, native.decimals) },
      analysis,
      note: "Revoking needs an on-chain transaction signed by your wallet. The approval shows as revoked only after the allowance reads zero on-chain.",
    };
  }
}
