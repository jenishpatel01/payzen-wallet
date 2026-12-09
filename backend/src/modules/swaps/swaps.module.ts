import { Controller, Get, HttpCode, Inject, Injectable, Module, Param, ParseUUIDPipe, Post, type OnModuleInit } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { getAddress, type Hex } from "viem";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import { JobsService } from "../../infra/jobs.service.js";
import { fromBaseUnits, toBaseUnits } from "../../common/amounts.js";
import { conflict, ErrorCode, notFound, unavailable, unprocessable } from "../../common/errors.js";
import { Client, CurrentUser, type AuthUser, type ClientInfo } from "../../common/http.js";
import { ApiZBody, zDecimalString, ZBody } from "../../common/zod.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { Prisma, SupportedAsset } from "../../generated/prisma/client.js";
import { ChainsService, toNetworkRef } from "../chains/chains.service.js";
import { CopilotModule } from "../copilot/copilot.module.js";
import { CopilotService } from "../copilot/copilot.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { WalletsModule } from "../wallets/wallets.module.js";
import { WalletsService } from "../wallets/wallets.service.js";
import { assertSwapContracts } from "./swap-allowlist.js";
import { LifiProvider, SwapProviderError, type SwapProvider } from "./swap-provider.js";

export const SWAP_PROVIDER = Symbol("SWAP_PROVIDER");
const QUOTE_TTL_MS = 60_000;
/** LI.FI's convention for the native token on EVM chains. */
const EVM_NATIVE = "0x0000000000000000000000000000000000000000";

const QuoteBody = z.strictObject({
  accountId: z.uuid(),
  fromNetworkId: z.string().max(40),
  toNetworkId: z.string().max(40),
  fromAssetId: z.uuid(),
  toAssetId: z.uuid(),
  amount: zDecimalString,
  slippageBps: z.number().int().min(1).max(300).default(50),
  toAccountId: z.uuid().optional(),
});
const ExecuteBody = z.strictObject({ quoteId: z.uuid(), feeSpeed: z.enum(["slow", "standard", "fast"]).default("standard") });

const tokenAddress = (a: SupportedAsset) => (a.kind === "NATIVE" ? EVM_NATIVE : getAddress(a.contractAddress!));

@Injectable()
export class SwapsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
    private readonly wallets: WalletsService,
    private readonly copilot: CopilotService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    @Inject(SWAP_PROVIDER) private readonly provider: SwapProvider | null,
  ) {}

  private requireProvider() {
    if (!this.provider) throw unavailable(ErrorCode.PROVIDER_NOT_CONFIGURED, "Swaps aren't available: no swap provider is configured.");
    return this.provider;
  }

  async quote(userId: string, input: z.infer<typeof QuoteBody>, client: ClientInfo) {
    const provider = this.requireProvider();
    const account = await this.wallets.ownedAccount(userId, input.accountId);
    const fromNet = await this.chains.transactableNetwork(input.fromNetworkId);
    const toNet = await this.chains.transactableNetwork(input.toNetworkId);
    if (fromNet.family !== "EVM" || toNet.family !== "EVM" || account.family !== "EVM")
      throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, "Swaps are implemented for EVM networks only in this version");
    const fromAsset = await this.chains.getAsset(fromNet.id, input.fromAssetId);
    const toAsset = await this.chains.getAsset(toNet.id, input.toAssetId);
    if (fromAsset.id === toAsset.id) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Choose two different assets");
    const destination = input.toAccountId ? (await this.wallets.ownedAccount(userId, input.toAccountId)).address : account.address;
    const amount = toBaseUnits(input.amount, fromAsset.decimals);
    if (amount <= 0n) throw unprocessable(ErrorCode.INVALID_AMOUNT, "Amount must be greater than zero");

    let q;
    try {
      q = await provider.quote({
        fromChainId: fromNet.chainId!,
        toChainId: toNet.chainId!,
        fromToken: tokenAddress(fromAsset),
        toToken: tokenAddress(toAsset),
        fromAmountBase: amount,
        fromAddress: getAddress(account.address),
        toAddress: getAddress(destination),
        slippageBps: input.slippageBps,
      });
    } catch (err) {
      if (err instanceof SwapProviderError)
        throw err.retryable
          ? unavailable(ErrorCode.PROVIDER_UNAVAILABLE, "The swap provider is unavailable. Try again shortly.")
          : unprocessable(ErrorCode.PROVIDER_UNAVAILABLE, `No route available: ${err.message}`);
      throw err;
    }

    // The router and the approval spender come from the provider: only pinned contracts (P7-05).
    assertSwapContracts(fromNet.chainId, q.transactionRequest?.to ?? null, q.approvalAddress);

    // Does the provider's contract need an allowance first? Read it from chain.
    let approvalRequired = false;
    if (fromAsset.kind !== "NATIVE" && q.approvalAddress) {
      const { value } = await this.chains
        .adapter("EVM")
        .readAllowance(toNetworkRef(fromNet), fromAsset.contractAddress!, account.address, q.approvalAddress.toLowerCase())
        .catch((err) => ChainsService.mapError(err));
      approvalRequired = value < amount;
    }

    const row = await this.prisma.swapQuote.create({
      data: {
        userId,
        provider: q.provider,
        providerQuoteId: q.providerQuoteId,
        accountId: account.id,
        fromNetworkId: fromNet.id,
        toNetworkId: toNet.id,
        fromAssetId: fromAsset.id,
        toAssetId: toAsset.id,
        fromAmountBase: amount.toString(),
        toAmountBase: q.toAmountBase.toString(),
        toAmountMinBase: q.toAmountMinBase.toString(),
        slippageBps: input.slippageBps,
        approvalAddress: q.approvalAddress?.toLowerCase() ?? null,
        estimatedSeconds: q.estimatedSeconds,
        tool: q.tool,
        fees: { fees: q.fees, gasCosts: q.gasCosts } as unknown as Prisma.InputJsonValue,
        route: q.route as unknown as Prisma.InputJsonValue,
        transactionRequest: (q.transactionRequest ?? undefined) as Prisma.InputJsonValue | undefined,
        expiresAt: new Date(Date.now() + QUOTE_TTL_MS),
      },
    });
    await this.audit.record({ actorUserId: userId, action: "swap.quote", targetType: "swap_quote", targetId: row.id, metadata: { provider: q.provider }, client });
    return {
      quoteId: row.id,
      provider: q.provider,
      tool: q.tool,
      crossChain: fromNet.id !== toNet.id,
      from: { networkId: fromNet.id, symbol: fromAsset.symbol, amount: fromBaseUnits(amount, fromAsset.decimals) },
      to: {
        networkId: toNet.id,
        symbol: toAsset.symbol,
        estimatedAmount: fromBaseUnits(q.toAmountBase, toAsset.decimals),
        minimumAmount: fromBaseUnits(q.toAmountMinBase, toAsset.decimals),
      },
      slippageBps: input.slippageBps,
      fees: q.fees,
      gasCosts: q.gasCosts,
      route: q.route,
      estimatedSeconds: q.estimatedSeconds,
      approvalRequired,
      approvalAddress: q.approvalAddress,
      /** The contract the swap transaction calls: on the pinned list, and pinned again by the signing device. */
      router: q.transactionRequest!.to.toLowerCase(),
      expiresAt: row.expiresAt,
      disclaimer: "All amounts, fees and times are the provider's estimates. The minimum amount reflects your slippage setting.",
    };
  }

  async execute(userId: string, input: z.infer<typeof ExecuteBody>, client: ClientInfo) {
    this.chains.assertTransactionsOpen("SWAP");
    const quote = await this.prisma.swapQuote.findFirst({ where: { id: input.quoteId, userId } });
    if (!quote) throw notFound("Quote");
    if (quote.expiresAt <= new Date()) throw unprocessable(ErrorCode.QUOTE_EXPIRED, "This quote expired. Get a new one.");
    const tr = quote.transactionRequest as { to: string; data: string; value: string; chainId: number } | null;
    if (!tr) throw unprocessable(ErrorCode.PROVIDER_UNAVAILABLE, "The provider didn't return an executable transaction for this quote");
    const fromNet = await this.chains.transactableNetwork(quote.fromNetworkId);
    if (tr.chainId !== fromNet.chainId) throw unprocessable(ErrorCode.SIGNED_TX_MISMATCH, "Provider transaction targets a different chain");
    // Checked again here: a quote stored before the list changed must not execute (P7-05).
    assertSwapContracts(fromNet.chainId, tr.to, quote.approvalAddress);
    const account = await this.wallets.ownedAccount(userId, quote.accountId);
    const fromAsset = await this.prisma.supportedAsset.findUniqueOrThrow({ where: { id: quote.fromAssetId } });
    const amount = BigInt(quote.fromAmountBase.toFixed());

    if (fromAsset.kind !== "NATIVE" && quote.approvalAddress) {
      const { value } = await this.chains
        .adapter("EVM")
        .readAllowance(toNetworkRef(fromNet), fromAsset.contractAddress!, account.address, quote.approvalAddress)
        .catch((err) => ChainsService.mapError(err));
      if (value < amount)
        throw conflict(ErrorCode.CONFLICT, "Approve the swap contract to spend this token first", { approvalAddress: getAddress(quote.approvalAddress), requiredBase: amount.toString() });
    }

    const existing = await this.prisma.swapOrder.findFirst({ where: { quoteId: quote.id, userId } });
    if (existing) throw conflict(ErrorCode.CONFLICT, "This quote was already used. Get a new one.");

    let prepared;
    try {
      prepared = await this.chains.adapter("EVM").prepareCall(toNetworkRef(fromNet), { from: account.address, to: tr.to, data: tr.data as Hex, value: BigInt(tr.value), speed: input.feeSpeed });
    } catch (err) {
      ChainsService.mapError(err);
    }
    const analysis = await this.copilot.analyze({ userId, network: fromNet, from: account.address, to: tr.to.toLowerCase(), value: BigInt(tr.value), data: tr.data, feeBase: prepared.chosen.expectedFeeBase });
    const order = await this.prisma.swapOrder.create({ data: { userId, quoteId: quote.id, crossChain: quote.fromNetworkId !== quote.toNetworkId } });
    const intent = await this.prisma.transactionIntent.create({
      data: {
        userId,
        accountId: account.id,
        networkId: fromNet.id,
        assetId: fromAsset.id,
        kind: "SWAP",
        toAddress: tr.to.toLowerCase(),
        amountBase: amount.toString(),
        unsignedTx: prepared.unsignedTx as Prisma.InputJsonValue,
        feeEstimate: { method: prepared.fee.method } as Prisma.InputJsonValue,
        analysis: analysis as unknown as Prisma.InputJsonValue,
        swapOrderId: order.id,
        expiresAt: quote.expiresAt,
      },
    });
    await this.audit.record({ actorUserId: userId, action: "swap.execute.prepare", targetType: "swap_order", targetId: order.id, client });
    return {
      orderId: order.id,
      intentId: intent.id,
      expiresAt: intent.expiresAt,
      unsignedTransaction: { family: "evm", ...prepared.unsignedTx },
      analysis,
      next: "Sign in your wallet, then POST /transactions/submit with this intentId.",
    };
  }

  async orders(userId: string) {
    const rows = await this.prisma.swapOrder.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50, include: { quote: true } });
    return rows.map((o) => this.presentOrder(o));
  }

  async order(userId: string, id: string) {
    const o = await this.prisma.swapOrder.findFirst({ where: { id, userId }, include: { quote: true } });
    if (!o) throw notFound("Swap");
    return this.presentOrder(o);
  }

  private presentOrder(o: Prisma.SwapOrderGetPayload<{ include: { quote: true } }>) {
    return {
      id: o.id,
      status: o.status.toLowerCase(),
      crossChain: o.crossChain,
      provider: o.quote.provider,
      tool: o.quote.tool,
      fromNetworkId: o.quote.fromNetworkId,
      toNetworkId: o.quote.toNetworkId,
      fromAmountBase: o.quote.fromAmountBase.toFixed(),
      estimatedToAmountBase: o.quote.toAmountBase.toFixed(),
      minimumToAmountBase: o.quote.toAmountMinBase.toFixed(),
      receivedAmountBase: o.receivedAmountBase?.toFixed() ?? null,
      sourceTransactionId: o.sourceTxId,
      destinationTxHash: o.destinationTxHash,
      providerStatus: o.providerStatus,
      providerSubstatus: o.providerSubstatus,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
    };
  }

  /** Polls the provider for cross-chain orders whose source transaction confirmed. */
  async pollBridges() {
    if (!this.provider) return;
    const orders = await this.prisma.swapOrder.findMany({
      where: { status: "BRIDGE_PENDING", OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(Date.now() - 30_000) } }] },
      include: { quote: true },
      take: 20,
    });
    for (const o of orders) {
      const src = o.sourceTxId ? await this.prisma.transaction.findUnique({ where: { id: o.sourceTxId } }) : null;
      const [fromNet, toNet] = await Promise.all([
        this.prisma.blockchainNetwork.findUniqueOrThrow({ where: { id: o.quote.fromNetworkId } }),
        this.prisma.blockchainNetwork.findUniqueOrThrow({ where: { id: o.quote.toNetworkId } }),
      ]);
      if (!src) continue;
      const s = await this.provider.status({ txHash: src.hash, fromChainId: fromNet.chainId!, toChainId: toNet.chainId!, tool: o.quote.tool }).catch(() => null);
      if (!s) continue;
      const refunded = s.substatus === "REFUNDED";
      const status = s.status === "DONE" ? (refunded ? "REFUNDED" : "DONE") : s.status === "FAILED" ? "FAILED" : "BRIDGE_PENDING";
      await this.prisma.swapOrder.update({
        where: { id: o.id },
        data: { status, providerStatus: s.status, providerSubstatus: s.substatus, destinationTxHash: s.receivingTxHash, receivedAmountBase: s.receivedAmountBase, lastCheckedAt: new Date() },
      });
      if (status !== "BRIDGE_PENDING")
        await this.notifications.notify(o.userId, {
          kind: "TRANSACTION",
          title: status === "DONE" ? "Cross-chain transfer complete" : status === "REFUNDED" ? "Cross-chain transfer refunded" : "Cross-chain transfer failed",
          body: status === "DONE" ? `Funds arrived on ${toNet.name}.` : status === "REFUNDED" ? "The bridge refunded your funds on the source network." : "The provider reported a failure. Check the transfer details.",
          data: { swapOrderId: o.id },
        });
    }
  }
}

@Injectable()
class SwapsJobs implements OnModuleInit {
  constructor(
    private readonly swaps: SwapsService,
    private readonly scheduler: SchedulerRegistry,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}
  onModuleInit() {
    if (!this.env.JOBS_ENABLED || this.env.SWAP_PROVIDER === "none") return;
    this.jobs.register("swap-bridges");
    this.scheduler.addInterval("swap-bridges", setInterval(() => void this.jobs.run("swap-bridges", () => this.swaps.pollBridges()), 30_000));
  }
}

@ApiTags("swaps")
@ApiCookieAuth()
@Controller("swaps")
class SwapsController {
  constructor(private readonly swaps: SwapsService) {}

  @Post("quote")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Get a swap / cross-chain quote (provider estimate, expires in 60 s)" })
  @ApiZBody(QuoteBody)
  quote(@CurrentUser() user: AuthUser, @ZBody(QuoteBody) body: z.infer<typeof QuoteBody>, @Client() client: ClientInfo) {
    return this.swaps.quote(user.id, body, client);
  }

  @Post("execute")
  @HttpCode(200)
  @ApiOperation({ summary: "Turn a quote into an unsigned transaction + intent. Nothing executes without your signature." })
  @ApiZBody(ExecuteBody)
  execute(@CurrentUser() user: AuthUser, @ZBody(ExecuteBody) body: z.infer<typeof ExecuteBody>, @Client() client: ClientInfo) {
    return this.swaps.execute(user.id, body, client);
  }

  @Get("orders")
  orders(@CurrentUser() user: AuthUser) {
    return this.swaps.orders(user.id);
  }

  @Get("orders/:id")
  order(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe({ version: "4" })) id: string) {
    return this.swaps.order(user.id, id);
  }
}

@Module({
  imports: [WalletsModule, CopilotModule],
  controllers: [SwapsController],
  providers: [
    {
      provide: SWAP_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env): SwapProvider | null => (env.SWAP_PROVIDER === "lifi" ? new LifiProvider(env.LIFI_API_KEY, env.LIFI_INTEGRATOR) : null),
    },
    SwapsService,
    SwapsJobs,
  ],
})
export class SwapsModule {}
