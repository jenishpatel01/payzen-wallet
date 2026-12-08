import { Injectable } from "@nestjs/common";
import { getAddress } from "viem";
import { fromBaseUnits } from "../../common/amounts.js";
import { ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { PERMIT2_ADDRESS, revokeCall } from "../chains/approvals-abi.js";
import { ChainsService, toNetworkRef } from "../chains/chains.service.js";
import type { EvmAdapter } from "../chains/evm.adapter.js";
import { CopilotService } from "../copilot/copilot.service.js";
import { WalletsService } from "../wallets/wallets.service.js";
import { readApprovalState } from "./approval-state.js";
import { SecurityEventsService } from "./security-events.service.js";

type Kind = "ERC20_ALLOWANCE" | "NFT_OPERATOR" | "PERMIT2_ALLOWANCE";
const KIND_NAME: Record<Kind, "erc20" | "nft_operator" | "permit2"> = { ERC20_ALLOWANCE: "erc20", NFT_OPERATOR: "nft_operator", PERMIT2_ALLOWANCE: "permit2" };
/** The only spender PAYZEN labels: a fixed, well-known contract address, not a guess. */
const KNOWN_SPENDERS: Record<string, string> = { [PERMIT2_ADDRESS]: "Permit2 (Uniswap)" };
/** Most RPC providers cap eth_getLogs ranges; scan in bounded chunks. */
const CHUNK = 10_000n;
const MAX_CHUNKS = 5;

/**
 * Approval Firewall (EVM).
 * - Discovery, in a bounded recent window of logs: ERC-20 Approval(owner, spender), ERC-721 /
 *   ERC-1155 ApprovalForAll(owner, operator), and Permit2 Approval / Permit (owner, token, spender).
 * - Truth: the CURRENT state read from the chain (allowance, isApprovedForAll, Permit2 allowance
 *   and expiry), never the logs.
 * - Revocation: an unsigned transaction for the user to sign (approve(spender, 0),
 *   setApprovalForAll(operator, false), Permit2 lockdown). The row becomes REVOKED only after the
 *   chain reads back zero / not approved. PAYZEN never revokes on its own.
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
      if (r.kind === "NFT_OPERATOR" && r.isUnlimited)
        indicators.push({ code: "NFT_OPERATOR_ALL", basis: "verified", message: "Operator approval: this address can move every NFT you hold in this collection, including ones you receive later, until revoked." });
      else if (r.isUnlimited) indicators.push({ code: "UNLIMITED", basis: "verified", message: "Unlimited allowance: the spender can move all of this token until revoked." });
      if (r.kind === "ERC20_ALLOWANCE" && r.spenderAddress === PERMIT2_ADDRESS)
        indicators.push({ code: "PERMIT2_SPENDER", basis: "verified", message: "Approved to Permit2: apps can then spend this token with a signature instead of a transaction. Revoking this cuts off every Permit2 allowance for the token at once." });
      if (r.kind === "PERMIT2_ALLOWANCE")
        indicators.push({ code: "PERMIT2_ALLOWANCE", basis: "verified", message: r.expiresAt ? `Allowance held inside Permit2, valid until ${r.expiresAt.toISOString()}.` : "Allowance held inside Permit2." });
      if (!r.spenderLabel) indicators.push({ code: "UNLABELLED_SPENDER", basis: "heuristic", message: "PAYZEN doesn't recognise this spender." });
      const unit = r.kind === "NFT_OPERATOR" ? null : token;
      return {
        id: r.id,
        accountId: r.accountId,
        owner: getAddress(r.account.address),
        networkId: r.networkId,
        kind: KIND_NAME[r.kind],
        /** Contract a revoke transaction calls (clients build the call themselves). */
        revokeTarget: getAddress(r.kind === "PERMIT2_ALLOWANCE" ? PERMIT2_ADDRESS : r.tokenAddress),
        token: { address: getAddress(r.tokenAddress), symbol: unit?.symbol ?? null, decimals: unit?.decimals ?? null },
        spender: { address: getAddress(r.spenderAddress), label: r.spenderLabel },
        allowance:
          allowance === null
            ? null
            : r.kind === "NFT_OPERATOR"
              ? { base: allowance.toString(), formatted: r.isUnlimited ? "all items" : "none", unlimited: r.isUnlimited }
              : { base: allowance.toString(), formatted: r.isUnlimited ? "unlimited" : unit ? fromBaseUnits(allowance, unit.decimals) : allowance.toString(), unlimited: r.isUnlimited },
        expiresAt: r.expiresAt,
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
      const found = new Map<string, { kind: Kind; token: string; spender: string }>();
      for (let start = from; start <= latest; start += CHUNK) {
        const end = start + CHUNK - 1n > latest ? latest : start + CHUNK - 1n;
        const add = (kind: Kind, l: { token: string; spender: string }) => found.set(`${kind}:${l.token}:${l.spender}`, { kind, token: l.token, spender: l.spender });
        for (const l of await evm.scanApprovalLogs(net, acc.address, start, end)) add("ERC20_ALLOWANCE", l);
        for (const l of await evm.scanOperatorApprovalLogs(net, acc.address, start, end)) add("NFT_OPERATOR", l);
        for (const l of await evm.scanPermit2Logs(net, acc.address, start, end)) add("PERMIT2_ALLOWANCE", l);
      }
      for (const { kind, token, spender } of found.values()) {
        await this.prisma.tokenApproval.upsert({
          where: { accountId_networkId_kind_tokenAddress_spenderAddress: { accountId: acc.id, networkId: network.id, kind, tokenAddress: token, spenderAddress: spender } },
          create: { accountId: acc.id, networkId: network.id, kind, tokenAddress: token, spenderAddress: spender, spenderLabel: KNOWN_SPENDERS[spender] ?? null, source: "LOG_SCAN" },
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
    const state = await readApprovalState(this.chains.adapter("EVM") as EvmAdapter, toNetworkRef(network), { kind: a.kind, tokenAddress: a.tokenAddress, spenderAddress: a.spenderAddress, owner: a.account.address });
    await this.prisma.tokenApproval.update({ where: { id }, data: state });
  }

  private async owned(userId: string, id: string) {
    const a = await this.prisma.tokenApproval.findFirst({ where: { id, account: { wallet: { userId, deletedAt: null } } }, include: { account: true } });
    if (!a) throw notFound("Approval");
    return a;
  }

  /** Builds the unsigned revoke for the approval's kind. Submit it through POST /transactions/submit. */
  async prepareRevoke(userId: string, id: string, speed: "slow" | "standard" | "fast", client: ClientInfo) {
    const a = await this.owned(userId, id);
    if (a.status === "REVOKED") throw unprocessable(ErrorCode.CONFLICT, "This approval is already revoked on-chain");
    if (a.account.family !== "EVM") throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, "Only EVM approvals can be revoked here");
    const network = await this.chains.transactableNetwork(a.networkId);
    const { to, data } = revokeCall(a.kind, a.tokenAddress, a.spenderAddress);
    const evm = this.chains.adapter("EVM");
    let prepared;
    try {
      prepared = await evm.prepareCall(toNetworkRef(network), { from: a.account.address, to, data, value: 0n, speed });
    } catch (err) {
      ChainsService.mapError(err);
    }
    const analysis = await this.copilot.analyze({ userId, network, from: a.account.address, to, value: 0n, data, feeBase: prepared.chosen.expectedFeeBase });
    const intent = await this.prisma.transactionIntent.create({
      data: {
        userId,
        accountId: a.accountId,
        networkId: network.id,
        assetId: null,
        kind: "APPROVAL_REVOKE",
        toAddress: to,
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
      note: "Revoking needs an on-chain transaction signed by your wallet. The approval shows as revoked only after the chain confirms it.",
    };
  }
}
