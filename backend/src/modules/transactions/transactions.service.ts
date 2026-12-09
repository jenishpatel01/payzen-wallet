import { Injectable } from "@nestjs/common";
import { fromBaseUnits, toBaseUnits } from "../../common/amounts.js";
import { ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { afterCursor, decodeCursor, toPage } from "../../common/pagination.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { Prisma, SupportedAsset } from "../../generated/prisma/client.js";
import type { ChainFamily, TxDirection, TxStatus } from "../../generated/prisma/enums.js";
import { BroadcastRejectedError, RpcUnavailableError, type FeeSpeed, type PreparedTx } from "../chains/chain.types.js";
import { ChainsService, toAssetRef, toNetworkRef } from "../chains/chains.service.js";
import { CopilotService } from "../copilot/copilot.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { IdentityService } from "../payments/identity.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import { displayAddress, WalletsService } from "../wallets/wallets.service.js";
import { presentTx } from "./tx-presenter.js";

// TRON: the adapter sets the transaction's own expiration to match (10 minutes).
const INTENT_TTL_MS = { EVM: 10 * 60_000, SOLANA: 60_000, TRON: 10 * 60_000, BITCOIN: 0 } as const;

export interface PrepareInput {
  accountId: string;
  networkId?: string;
  assetId?: string;
  /** Address or @username */
  to?: string;
  amount?: string;
  feeSpeed: FeeSpeed;
  note?: string;
  paymentRequestId?: string;
  recurringExecutionId?: string;
}

/** A contract call requested by a connected app (WalletConnect `eth_sendTransaction`). EVM only. */
export interface PrepareCallInput {
  accountId: string;
  networkId: string;
  to: string;
  /** 0x-prefixed calldata ("0x" for a plain value transfer) */
  data: string;
  /** Native value in base units (wei) */
  valueBase: string;
  feeSpeed: FeeSpeed;
  /** The requesting app's origin, recorded for the audit log and shown in history */
  origin?: string;
}

export interface SubmitInput {
  intentId: string;
  /** Signed payload: 0x-hex (EVM) or base64 wire transaction (Solana) */
  signedTransaction?: string;
  /** For wallets that broadcast themselves: the resulting hash/signature */
  txHash?: string;
}

/**
 * Send pipeline.
 *   prepare → validated, priced, analysed, UNSIGNED transaction + intent (short-lived)
 *   (client signs in the user's wallet; the server never sees keys)
 *   submit  → signed payload verified against the intent, broadcast, tracked
 *   monitor → status from chain receipts/confirmations only (TxMonitorService)
 * A transaction is "confirmed" only when the chain reports it at the network's
 * required confirmation depth — never because a user clicked or signed.
 */
@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
    private readonly wallets: WalletsService,
    private readonly identity: IdentityService,
    private readonly copilot: CopilotService,
    private readonly notifications: NotificationsService,
    private readonly securityEvents: SecurityEventsService,
    private readonly audit: AuditService,
  ) {}

  // ── Prepare ──────────────────────────────────────────────────────────────

  async prepare(userId: string, input: PrepareInput, client: ClientInfo) {
    this.chains.assertTransactionsOpen("TRANSFER");
    const account = await this.wallets.ownedAccount(userId, input.accountId);
    if (account.wallet.kind === "WATCH_ONLY") throw unprocessable(ErrorCode.FORBIDDEN, "Watch-only wallets can't send");

    // Linked flows define what is being paid; the client can't override them.
    const link = await this.resolveLink(userId, input);
    const networkId = link?.networkId ?? input.networkId;
    const assetId = link?.assetId ?? input.assetId;
    if (!networkId || !assetId) throw unprocessable(ErrorCode.VALIDATION_FAILED, "networkId and assetId are required");

    const network = await this.chains.transactableNetwork(networkId);
    if (network.family !== account.family)
      throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, `This account can't send on ${network.name}`);
    const asset = await this.chains.getAsset(network.id, assetId);
    const native = asset.kind === "NATIVE" ? asset : await this.chains.nativeAsset(network.id);

    // Recipient
    let to: string;
    let recipientLabel: string | null = null;
    let recipientKind: "address" | "username" | "payment_request" | "recurring" = "address";
    const rawTo = link?.to ?? input.to;
    if (!rawTo) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Recipient is required");
    if (link) {
      to = this.chains.normaliseAddress(network.family, rawTo, "recipient address");
      recipientKind = link.kind;
      recipientLabel = link.label;
    } else if (rawTo.startsWith("@")) {
      const r = await this.identity.addressFor(rawTo, network.family);
      to = r.address;
      recipientLabel = r.label;
      recipientKind = "username";
    } else {
      to = this.chains.normaliseAddress(network.family, rawTo, "recipient address");
    }
    if (to === account.address) throw unprocessable(ErrorCode.INVALID_ADDRESS, "You can't send to the same address you're sending from");

    // Amount
    const amountStr = link?.amount ?? input.amount;
    if (!amountStr) throw unprocessable(ErrorCode.INVALID_AMOUNT, "Amount is required");
    const amount = link?.amountBase ?? toBaseUnits(amountStr, asset.decimals);
    if (amount <= 0n) throw unprocessable(ErrorCode.INVALID_AMOUNT, "Amount must be greater than zero");

    const adapter = this.chains.adapter(network.family);
    const net = toNetworkRef(network);
    let prepared: PreparedTx;
    let assetBal: bigint;
    let nativeBal: bigint;
    try {
      assetBal = (await adapter.getBalance(net, toAssetRef(asset), account.address)).value;
      nativeBal = asset.kind === "NATIVE" ? assetBal : (await adapter.getBalance(net, toAssetRef(native), account.address)).value;
      if (amount > assetBal)
        throw unprocessable(ErrorCode.INSUFFICIENT_BALANCE, `Not enough ${asset.symbol}`, {
          requested: fromBaseUnits(amount, asset.decimals),
          available: fromBaseUnits(assetBal, asset.decimals),
        });
      prepared = await adapter.prepareTransfer(net, { from: account.address, to, asset: toAssetRef(asset), amount, speed: input.feeSpeed });
    } catch (err) {
      const name = (err as { name?: string }).name ?? "";
      if (/EstimateGas|ExecutionReverted|ContractFunctionExecution|TronSimulation/.test(name))
        throw unprocessable(ErrorCode.INSUFFICIENT_FEE_BALANCE, "The network couldn't simulate this transfer. Check your balances and the recipient.");
      ChainsService.mapError(err);
    }
    const needNative = prepared.chosen.maxFeeBase + (asset.kind === "NATIVE" ? amount : 0n);
    if (nativeBal < needNative)
      throw unprocessable(ErrorCode.INSUFFICIENT_FEE_BALANCE, `Not enough ${native.symbol} to cover the amount and the maximum network fee`, {
        required: fromBaseUnits(needNative, native.decimals),
        available: fromBaseUnits(nativeBal, native.decimals),
      });

    const analysis = await this.copilot.analyze({
      userId,
      network,
      from: account.address,
      // EVM token transfers are contract calls the Copilot decodes; other families pass the recipient directly.
      to: asset.kind === "NATIVE" || network.family !== "EVM" ? to : asset.contractAddress!,
      value: asset.kind === "NATIVE" ? amount : 0n,
      data: network.family === "EVM" ? (prepared.unsignedTx.data as string) : null,
      asset,
      amountBase: amount,
      balanceBase: assetBal,
      feeBase: prepared.chosen.expectedFeeBase,
    });

    const expiresAt = new Date(Date.now() + INTENT_TTL_MS[network.family]);
    const feeJson = {
      method: prepared.fee.method,
      estimatedAt: prepared.fee.estimatedAt,
      chosen: input.feeSpeed,
      options: prepared.fee.options.map((o) => ({ speed: o.speed, expectedFeeBase: o.expectedFeeBase.toString(), maxFeeBase: o.maxFeeBase.toString(), params: o.params })),
      extras: prepared.fee.extras.map((e) => ({ label: e.label, amountBase: e.amountBase.toString() })),
    };
    const intent = await this.prisma.transactionIntent.create({
      data: {
        userId,
        accountId: account.id,
        networkId: network.id,
        assetId: asset.id,
        kind: "TRANSFER",
        toAddress: to,
        amountBase: amount.toString(),
        unsignedTx: prepared.unsignedTx as Prisma.InputJsonValue,
        feeEstimate: { ...feeJson, note: input.note ?? null } as Prisma.InputJsonValue,
        analysis: analysis as unknown as Prisma.InputJsonValue,
        paymentRequestId: link?.kind === "payment_request" ? link.id : null,
        recurringExecutionId: link?.kind === "recurring" ? link.id : null,
        expiresAt,
      },
    });
    await this.audit.record({ actorUserId: userId, action: "tx.prepare", targetType: "intent", targetId: intent.id, metadata: { networkId: network.id, asset: asset.symbol }, client });

    const fmt = (b: bigint) => fromBaseUnits(b, native.decimals);
    return {
      intentId: intent.id,
      expiresAt,
      review: {
        network: { id: network.id, name: network.name, isTestnet: network.isTestnet },
        asset: { id: asset.id, symbol: asset.symbol, decimals: asset.decimals },
        from: displayAddress(network.family, account.address),
        to: displayAddress(network.family, to),
        recipient: { kind: recipientKind, label: recipientLabel },
        amount: { base: amount.toString(), formatted: fromBaseUnits(amount, asset.decimals) },
        balance: { before: fromBaseUnits(assetBal, asset.decimals), afterAmount: fromBaseUnits(assetBal - amount, asset.decimals) },
        fee: {
          estimate: true,
          symbol: native.symbol,
          method: prepared.fee.method,
          chosen: input.feeSpeed,
          options: prepared.fee.options.map((o) => ({ speed: o.speed, expected: fmt(o.expectedFeeBase), max: fmt(o.maxFeeBase) })),
          extras: prepared.fee.extras.map((e) => ({ label: e.label, amount: fmt(e.amountBase) })),
        },
      },
      unsignedTransaction: { family: network.family.toLowerCase(), ...prepared.unsignedTx },
      analysis,
    };
  }

  /**
   * Prepares a dApp's contract call through the same pipeline as transfers:
   * priced from live chain data, simulated by gas estimation, analysed by the
   * Copilot, stored as a short-lived intent, and later verified field-for-field
   * against what the user signed.
   */
  async prepareCall(userId: string, input: PrepareCallInput, client: ClientInfo) {
    this.chains.assertTransactionsOpen("CONTRACT_CALL");
    const account = await this.wallets.ownedAccount(userId, input.accountId);
    if (account.wallet.kind === "WATCH_ONLY") throw unprocessable(ErrorCode.FORBIDDEN, "Watch-only wallets can't send");
    const network = await this.chains.transactableNetwork(input.networkId);
    if (network.family !== "EVM" || account.family !== "EVM") throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, "Contract calls are supported on EVM networks only");
    const to = this.chains.normaliseAddress(network.family, input.to, "contract address");
    const value = BigInt(input.valueBase);
    const native = await this.chains.nativeAsset(network.id);
    const adapter = this.chains.adapter("EVM");
    const net = toNetworkRef(network);
    let prepared: PreparedTx;
    let nativeBal: bigint;
    try {
      nativeBal = (await adapter.getBalance(net, toAssetRef(native), account.address)).value;
      prepared = await adapter.prepareCall!(net, { from: account.address, to, data: input.data as `0x${string}`, value, speed: input.feeSpeed });
    } catch (err) {
      const name = (err as { name?: string }).name ?? "";
      if (/EstimateGas|ExecutionReverted|ContractFunctionExecution/.test(name))
        throw unprocessable(ErrorCode.INSUFFICIENT_FEE_BALANCE, "The network couldn't simulate this call: it would fail or you lack the funds for it.");
      ChainsService.mapError(err);
    }
    const need = prepared.chosen.maxFeeBase + value;
    if (nativeBal < need)
      throw unprocessable(ErrorCode.INSUFFICIENT_FEE_BALANCE, `Not enough ${native.symbol} to cover the value and the maximum network fee`, {
        required: fromBaseUnits(need, native.decimals),
        available: fromBaseUnits(nativeBal, native.decimals),
      });
    const analysis = await this.copilot.analyze({ userId, network, from: account.address, to, value, data: input.data, feeBase: prepared.chosen.expectedFeeBase });
    const expiresAt = new Date(Date.now() + INTENT_TTL_MS.EVM);
    const intent = await this.prisma.transactionIntent.create({
      data: {
        userId,
        accountId: account.id,
        networkId: network.id,
        assetId: native.id,
        kind: "CONTRACT_CALL",
        toAddress: to,
        amountBase: value.toString(),
        unsignedTx: prepared.unsignedTx as Prisma.InputJsonValue,
        feeEstimate: { method: prepared.fee.method, chosen: input.feeSpeed, origin: input.origin ?? null } as Prisma.InputJsonValue,
        analysis: analysis as unknown as Prisma.InputJsonValue,
        expiresAt,
      },
    });
    await this.audit.record({ actorUserId: userId, action: "tx.prepare_call", targetType: "intent", targetId: intent.id, metadata: { networkId: network.id, origin: input.origin ?? null }, client });
    const fmt = (b: bigint) => fromBaseUnits(b, native.decimals);
    return {
      intentId: intent.id,
      expiresAt,
      review: {
        network: { id: network.id, name: network.name, isTestnet: network.isTestnet },
        from: displayAddress("EVM", account.address),
        to: displayAddress("EVM", to),
        value: { base: value.toString(), formatted: fmt(value), symbol: native.symbol },
        data: { selector: input.data.length >= 10 ? input.data.slice(0, 10) : null, bytes: Math.max(0, (input.data.length - 2) / 2) },
        fee: { estimate: true, symbol: native.symbol, method: prepared.fee.method, expected: fmt(prepared.chosen.expectedFeeBase), max: fmt(prepared.chosen.maxFeeBase) },
        origin: input.origin ?? null,
      },
      unsignedTransaction: { family: "evm", ...prepared.unsignedTx },
      analysis,
    };
  }

  private async resolveLink(userId: string, input: PrepareInput) {
    if (input.paymentRequestId && input.recurringExecutionId) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Use either a payment request or a recurring payment");
    if (input.paymentRequestId) {
      const r = await this.prisma.paymentRequest.findUnique({ where: { id: input.paymentRequestId }, include: { requester: { include: { profile: true } } } });
      if (!r || (r.payerId && r.payerId !== userId) || r.requesterId === userId) throw notFound("Payment request");
      if (r.status !== "OPEN" || r.expiresAt <= new Date()) throw unprocessable(ErrorCode.PAYMENT_REQUEST_CLOSED, "This payment request is no longer open");
      return {
        kind: "payment_request" as const,
        id: r.id,
        networkId: r.networkId,
        assetId: r.assetId,
        to: r.receiveAddress,
        amountBase: BigInt(r.amountBase.toFixed()),
        amount: r.amountBase.toFixed(),
        label: r.requester.profile?.displayName ?? null,
      };
    }
    if (input.recurringExecutionId) {
      const e = await this.prisma.recurringPaymentExecution.findUnique({ where: { id: input.recurringExecutionId }, include: { rule: true } });
      if (!e || e.rule.userId !== userId) throw notFound("Scheduled payment");
      if (e.status !== "AWAITING_APPROVAL" || !e.rule.active) throw unprocessable(ErrorCode.CONFLICT, "This scheduled payment isn't awaiting approval");
      if (e.rule.accountId !== input.accountId) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Use the account the schedule was created for");
      return {
        kind: "recurring" as const,
        id: e.id,
        networkId: e.rule.networkId,
        assetId: e.rule.assetId,
        to: e.rule.recipientAddress,
        amountBase: BigInt(e.rule.amountBase.toFixed()),
        amount: e.rule.amountBase.toFixed(),
        label: e.rule.recipientName,
      };
    }
    return null;
  }

  // ── Submit ───────────────────────────────────────────────────────────────

  async submit(userId: string, input: SubmitInput, client: ClientInfo) {
    if (!!input.signedTransaction === !!input.txHash)
      throw unprocessable(ErrorCode.VALIDATION_FAILED, "Provide exactly one of signedTransaction or txHash");
    const intent = await this.prisma.transactionIntent.findFirst({ where: { id: input.intentId, userId }, include: { account: true } });
    if (!intent) throw notFound("Prepared transaction");
    if (intent.consumedAt) throw unprocessable(ErrorCode.INTENT_CONSUMED, "This transaction was already submitted");
    if (intent.expiresAt <= new Date()) throw unprocessable(ErrorCode.INTENT_EXPIRED, "This review expired. Prepare the transaction again for fresh fees.");
    // Also here: an intent prepared just before the pause must not go out after it.
    this.chains.assertTransactionsOpen(intent.kind);

    const network = await this.chains.transactableNetwork(intent.networkId);
    const net = toNetworkRef(network);
    const adapter = this.chains.adapter(network.family);
    const prepared = intent.unsignedTx as Record<string, unknown>;

    let hash: string;
    let nonce: bigint | null = null;
    let intentVerified: boolean | null;
    const notes: string[] = [];

    if (input.signedTransaction) {
      try {
        const v = await adapter.verifySigned(net, input.signedTransaction, prepared, intent.account.address);
        hash = v.hash;
        nonce = v.nonce ?? null;
        notes.push(...v.notes);
        intentVerified = true;
      } catch (err) {
        if ((err as { kind?: string }).kind === "mismatch")
          await this.securityEvents.record(userId, "HIGH_RISK_TRANSACTION_SUBMITTED", { severity: "HIGH", client, metadata: { reason: "signed_tx_mismatch", intentId: intent.id } });
        ChainsService.mapError(err);
      }
    } else {
      const h = adapter.normaliseTxHash(input.txHash!);
      if (!h) throw unprocessable(ErrorCode.SIGNED_TX_INVALID, "That isn't a valid transaction hash for this network");
      hash = h;
      intentVerified = await this.verifyBroadcastByHash(network.family, net, hash, prepared, intent.account.address).catch((err) => {
        if (err instanceof RpcUnavailableError) return null;
        throw err;
      });
      if (intentVerified === false) {
        await this.securityEvents.record(userId, "HIGH_RISK_TRANSACTION_SUBMITTED", { severity: "HIGH", client, metadata: { reason: "broadcast_tx_mismatch", intentId: intent.id } });
        throw unprocessable(ErrorCode.SIGNED_TX_MISMATCH, "The broadcast transaction doesn't match the one you reviewed");
      }
    }

    // Consume the intent and create the record atomically: one intent → at most one transaction.
    const asset = intent.assetId ? await this.prisma.supportedAsset.findUnique({ where: { id: intent.assetId } }) : null;
    const note = ((intent.feeEstimate as { note?: string | null }).note ?? null) || null;
    const tx = await this.prisma.$transaction(async (db) => {
      const consumed = await db.transactionIntent.updateMany({ where: { id: intent.id, consumedAt: null }, data: { consumedAt: new Date() } });
      if (!consumed.count) throw unprocessable(ErrorCode.INTENT_CONSUMED, "This transaction was already submitted");
      const created = await db.transaction.create({
        data: {
          userId,
          accountId: intent.accountId,
          networkId: network.id,
          assetId: intent.assetId,
          intentId: intent.id,
          direction: (intent.kind === "APPROVAL_REVOKE" ? "APPROVAL" : intent.kind === "SWAP" ? "SWAP" : "OUT") satisfies TxDirection,
          status: (input.signedTransaction ? "SUBMITTED" : "PENDING") satisfies TxStatus,
          hash,
          fromAddress: intent.account.address,
          toAddress: intent.toAddress,
          amountBase: intent.amountBase,
          nonce,
          signedPayload: input.signedTransaction ?? null,
          intentVerified,
          note,
          category: intent.kind === "SWAP" ? "DeFi" : intent.kind === "CONTRACT_CALL" ? "Apps" : intent.paymentRequestId ? "Payments" : "Transfers",
          paymentRequestId: intent.paymentRequestId,
          events: { create: { type: "SUBMITTED", data: { mode: input.signedTransaction ? "signed_payload" : "wallet_broadcast", notes } } },
        },
      });
      if (intent.recurringExecutionId)
        await db.recurringPaymentExecution.update({ where: { id: intent.recurringExecutionId }, data: { status: "SUBMITTED", transactionId: created.id } });
      if (intent.swapOrderId) await db.swapOrder.update({ where: { id: intent.swapOrderId }, data: { status: "SOURCE_PENDING", sourceTxId: created.id } });
      return created;
    });

    if (input.signedTransaction) await this.broadcast(tx.id);

    const sym = asset?.symbol ?? network.nativeSymbol;
    await this.notifications.notify(userId, {
      kind: "TRANSACTION",
      title: "Transaction submitted",
      body: `Sending ${fromBaseUnits(BigInt(intent.amountBase.toFixed()), asset?.decimals ?? network.nativeDecimals)} ${sym} on ${network.name}. We'll let you know when it confirms.`,
      data: { transactionId: tx.id },
    });
    await this.audit.record({ actorUserId: userId, action: "tx.submit", targetType: "transaction", targetId: tx.id, metadata: { networkId: network.id, hash }, client });
    return this.get(userId, tx.id);
  }

  /**
   * Applies a change to a transaction only if the row is still as it was read (same `updatedAt`),
   * and records its events in the same database transaction. Returns false when something else
   * (another instance's monitor, the submit path) changed it first: the caller then does nothing,
   * so events, notifications and follow-up bookkeeping happen once. On success returns the row's
   * new `updatedAt`, for a caller that changes it again.
   */
  async transition(tx: { id: string; updatedAt: Date }, data: Prisma.TransactionUpdateManyMutationInput, events: { type: string; data?: Prisma.InputJsonValue }[] = []): Promise<Date | null> {
    const stamp = new Date(Math.max(Date.now(), tx.updatedAt.getTime() + 1));
    return this.prisma.$transaction(async (db) => {
      const { count } = await db.transaction.updateMany({ where: { id: tx.id, updatedAt: tx.updatedAt }, data: { ...data, updatedAt: stamp } });
      if (!count) return null;
      if (events.length) await db.transactionEvent.createMany({ data: events.map((e) => ({ transactionId: tx.id, type: e.type, data: e.data })) });
      return stamp;
    });
  }

  /** Broadcasts a stored signed payload. RPC outages leave it SUBMITTED for the monitor to retry. */
  async broadcast(transactionId: string) {
    const tx = await this.prisma.transaction.findUniqueOrThrow({ where: { id: transactionId }, include: { network: true } });
    if (tx.status !== "SUBMITTED" || !tx.signedPayload) return;
    const adapter = this.chains.adapter(tx.network.family);
    const net = toNetworkRef(tx.network);
    try {
      const hash = await adapter.broadcast(net, tx.signedPayload);
      await this.transition(tx, { status: "PENDING" }, [{ type: "BROADCAST_ACCEPTED", data: { hashMatches: hash.toLowerCase() === tx.hash.toLowerCase() } }]);
    } catch (err) {
      if (err instanceof RpcUnavailableError) {
        await this.prisma.transactionEvent.create({ data: { transactionId: tx.id, type: "BROADCAST_DEFERRED", data: { reason: "rpc_unavailable" } } });
        return;
      }
      if (err instanceof BroadcastRejectedError) {
        // A retry is refused when an earlier attempt already reached the network and only its answer
        // was lost (timeout): "nonce too low" then means this very transaction used the nonce. A
        // rejection is final only if the network doesn't know this transaction.
        let onChain: boolean;
        try {
          const s = await adapter.getStatus(net, { hash: tx.hash, from: tx.fromAddress, nonce: tx.nonce, submittedAt: tx.submittedAt, prepared: undefined });
          onChain = s.state === "pending" || s.state === "included";
        } catch (lookupErr) {
          if (!(lookupErr instanceof RpcUnavailableError)) throw lookupErr;
          await this.prisma.transactionEvent.create({ data: { transactionId: tx.id, type: "BROADCAST_DEFERRED", data: { reason: "rejection_unverified", rejected: err.reasonCode } } });
          return;
        }
        if (onChain) {
          await this.transition(tx, { status: "PENDING" }, [{ type: "BROADCAST_ACCEPTED", data: { alreadyOnChain: true, retryRejected: err.reasonCode } }]);
          return;
        }
        const failed = await this.transition(
          tx,
          { status: "FAILED", failureCode: err.reasonCode, failureReason: rejectionText(err.reasonCode, tx.network.name) },
          [{ type: "BROADCAST_REJECTED", data: { reason: err.reasonCode } }],
        );
        if (failed !== null) await this.notifications.notify(tx.userId, { kind: "TRANSACTION", title: "Transaction failed", body: rejectionText(err.reasonCode, tx.network.name), data: { transactionId: tx.id } });
        return;
      }
      throw err;
    }
  }

  /** Wallet-broadcast mode: compare the on-chain transaction with the intent. null = not visible yet. */
  verifyBroadcastByHash(family: ChainFamily, net: ReturnType<typeof toNetworkRef>, hash: string, prepared: Record<string, unknown>, from: string): Promise<boolean | null> {
    return this.chains.adapter(family).matchesIntentOnChain(net, hash, prepared, from);
  }

  // ── Read ─────────────────────────────────────────────────────────────────

  async list(
    userId: string,
    q: { limit: number; cursor?: string; walletId?: string; accountId?: string; networkId?: string; status?: TxStatus; direction?: TxDirection },
  ) {
    const rows = await this.prisma.transaction.findMany({
      where: {
        userId,
        ...(q.accountId ? { accountId: q.accountId } : {}),
        ...(q.walletId ? { account: { walletId: q.walletId } } : {}),
        ...(q.networkId ? { networkId: q.networkId } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.direction ? { direction: q.direction } : {}),
        ...afterCursor("submittedAt", decodeCursor(q.cursor)),
      },
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
      include: { network: true },
    });
    const assets = await this.assetMap(rows.map((r) => r.assetId), rows.map((r) => r.networkId));
    return toPage(rows, q.limit, (r) => r.submittedAt, (r) => presentTx(r, r.assetId ? (assets.get(r.assetId) ?? null) : null, assets.get(`native:${r.networkId}`) ?? null));
  }

  async get(userId: string, id: string) {
    const tx = await this.prisma.transaction.findFirst({ where: { id, userId }, include: { network: true, events: { orderBy: { createdAt: "asc" } } } });
    if (!tx) throw notFound("Transaction");
    const assets = await this.assetMap([tx.assetId], [tx.networkId]);
    return presentTx(tx, tx.assetId ? (assets.get(tx.assetId) ?? null) : null, assets.get(`native:${tx.networkId}`) ?? null);
  }

  private async assetMap(ids: (string | null)[], networkIds: string[]) {
    const list = await this.prisma.supportedAsset.findMany({
      where: { OR: [{ id: { in: ids.filter((x): x is string => !!x) } }, { networkId: { in: [...new Set(networkIds)] }, kind: "NATIVE" }] },
    });
    const map = new Map<string, SupportedAsset>();
    for (const a of list) {
      map.set(a.id, a);
      if (a.kind === "NATIVE") map.set(`native:${a.networkId}`, a);
    }
    return map;
  }
}

export function rejectionText(code: string, networkName: string) {
  switch (code) {
    case "NONCE_TOO_LOW":
      return `${networkName} rejected the transaction because another transaction from this account already used its sequence number. No funds were sent.`;
    case "INSUFFICIENT_FUNDS":
      return `${networkName} rejected the transaction: the account can't cover the amount plus fees. No funds were sent.`;
    case "FEE_TOO_LOW":
      return `${networkName} rejected the transaction because the fee was below the current minimum. No funds were sent.`;
    case "BLOCKHASH_EXPIRED":
      return "The transaction expired before it reached the network. No funds were sent; please try again.";
    default:
      return `${networkName} rejected the transaction. No funds were sent.`;
  }
}
