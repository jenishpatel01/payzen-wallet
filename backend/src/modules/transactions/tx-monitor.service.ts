import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { ENV, type Env } from "../../config/env.js";
import { fromBaseUnits } from "../../common/amounts.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { JobsService } from "../../infra/jobs.service.js";
import { Prisma, type BlockchainNetwork, type Transaction } from "../../generated/prisma/client.js";
import { RpcUnavailableError } from "../chains/chain.types.js";
import { ChainsService, toNetworkRef } from "../chains/chains.service.js";
import type { EvmAdapter } from "../chains/evm.adapter.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import { TransactionsService } from "./transactions.service.js";
import { readApprovalState } from "../security/approval-state.js";

const BATCH = 25;
const RECHECK_SECONDS = 5;

/**
 * Claims up to BATCH in-flight outgoing transactions not checked in the last RECHECK_SECONDS.
 * The enum columns are compared to plain literals (no ::text cast) so the (status, last_checked_at)
 * index answers it: with a cast it read the whole table every tick. Exported for the plan test.
 */
export const claimBatchSql = () => Prisma.sql`
  UPDATE transactions SET last_checked_at = now()
  WHERE id IN (
    SELECT id FROM transactions
    WHERE status IN ('SUBMITTED', 'PENDING')
      AND direction <> 'IN'
      AND (last_checked_at IS NULL OR last_checked_at < now() - make_interval(secs => ${RECHECK_SECONDS}))
    ORDER BY last_checked_at NULLS FIRST
    LIMIT ${BATCH}
    FOR UPDATE SKIP LOCKED
  )
  RETURNING id`;

/**
 * Background confirmation tracker.
 *
 * Every tick it claims a batch of SUBMITTED/PENDING outgoing transactions (incoming
 * ones belong to the IndexerService, which checks block hashes as well) with
 * `FOR UPDATE SKIP LOCKED`, so several API instances can run it without
 * double-processing. Status comes only from chain data (receipts, signature
 * statuses, confirmation depth). Side effects on confirmation: payment request
 * fulfilment, incoming-payment records for PAYZEN recipients, recurring and
 * swap bookkeeping, approval re-reads, notifications.
 */
@Injectable()
export class TxMonitorService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger("TxMonitor");
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
    private readonly txs: TransactionsService,
    private readonly notifications: NotificationsService,
    private readonly securityEvents: SecurityEventsService,
    private readonly scheduler: SchedulerRegistry,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit() {
    if (!this.env.JOBS_ENABLED) return;
    this.jobs.register("tx-monitor");
    const handle = setInterval(() => void this.jobs.run("tx-monitor", () => this.tick()), this.env.TX_MONITOR_INTERVAL_MS);
    this.scheduler.addInterval("tx-monitor", handle);
  }

  onApplicationShutdown() {
    if (this.scheduler.doesExist("interval", "tx-monitor")) this.scheduler.deleteInterval("tx-monitor");
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const claimed = await this.prisma.$queryRaw<{ id: string }[]>(claimBatchSql());
      // One transaction failing to check never blocks the rest of the batch; a failed
      // claim (database unavailable) propagates to the job runner, which records it.
      for (const { id } of claimed) await this.checkOne(id).catch((err) => this.log.warn({ err, id }, "Status check failed"));
    } finally {
      this.running = false;
    }
  }

  /** Checks one transaction against the chain and applies any state change. */
  async checkOne(id: string) {
    const tx = await this.prisma.transaction.findUnique({ where: { id }, include: { network: true, intent: true } });
    if (!tx || (tx.status !== "SUBMITTED" && tx.status !== "PENDING")) return;
    if (tx.status === "SUBMITTED") {
      await this.txs.broadcast(tx.id);
      return;
    }
    const net = toNetworkRef(tx.network);
    const adapter = this.chains.adapter(tx.network.family);
    const prepared = (tx.intent?.unsignedTx ?? undefined) as Record<string, unknown> | undefined;

    // Wallet-broadcast transactions are verified against the intent once visible.
    if (tx.intentVerified === null && prepared) {
      const verdict = await this.txs.verifyBroadcastByHash(tx.network.family, net, tx.hash, prepared, tx.fromAddress).catch(() => null);
      if (verdict !== null) {
        const stamp = await this.txs.transition(tx, { intentVerified: verdict }, [{ type: verdict ? "INTENT_VERIFIED" : "INTENT_MISMATCH" }]);
        if (!stamp) return; // another check of this transaction is in progress
        tx.updatedAt = stamp;
        if (!verdict) {
          await this.securityEvents.record(tx.userId, "HIGH_RISK_TRANSACTION_SUBMITTED", { severity: "HIGH", metadata: { transactionId: tx.id, reason: "broadcast_tx_mismatch" } });
          await this.notifications.notify(tx.userId, {
            kind: "SECURITY",
            force: true,
            title: "Transaction didn't match your review",
            body: "A transaction you submitted differs from the one PAYZEN showed you. Check your wallet and connected apps.",
            data: { transactionId: tx.id },
          });
        }
        tx.intentVerified = verdict;
      }
    }

    let status;
    try {
      status = await adapter.getStatus(net, { hash: tx.hash, from: tx.fromAddress, nonce: tx.nonce, submittedAt: tx.submittedAt, prepared });
    } catch (err) {
      if (err instanceof RpcUnavailableError) return;
      throw err;
    }

    if (status.state === "pending" || status.state === "not_found") return;

    if (status.state === "dropped") {
      const dropped = await this.txs.transition(tx, { status: "DROPPED", failureCode: "DROPPED", failureReason: status.reason }, [{ type: "DROPPED", data: { reason: status.reason } }]);
      if (!dropped) return;
      await this.notifications.notify(tx.userId, {
        kind: "TRANSACTION",
        title: "Transaction didn't go through",
        body: `${tx.network.name} never included this transaction. No funds left your wallet.`,
        data: { transactionId: tx.id },
      });
      await this.afterTerminal(tx, false);
      return;
    }

    // Included
    const firstSeen = tx.blockNumber === null;
    const done = !status.success || status.confirmations >= tx.network.requiredConfirmations;
    const nextStatus = !status.success ? "FAILED" : done ? "CONFIRMED" : "PENDING";
    const applied = await this.txs.transition(
      tx,
      {
        status: nextStatus,
        blockNumber: status.blockNumber,
        confirmations: status.confirmations,
        feeBase: status.feeBase?.toString() ?? undefined,
        confirmedAt: nextStatus === "CONFIRMED" ? new Date() : undefined,
        failureCode: status.success ? undefined : "REVERTED",
        failureReason: status.success ? undefined : "The transaction was included but failed on-chain. The network fee was spent; no funds were transferred.",
      },
      [
        ...(firstSeen ? [{ type: "INCLUDED", data: { block: status.blockNumber.toString() } }] : []),
        ...(nextStatus === "CONFIRMED" ? [{ type: "CONFIRMED", data: { confirmations: status.confirmations } }] : []),
        ...(nextStatus === "FAILED" ? [{ type: "REVERTED" }] : []),
      ],
    );
    // Lost the race: another check already applied this (or a newer) state and its side effects.
    if (!applied || nextStatus === "PENDING") return;
    const updated = await this.prisma.transaction.findUniqueOrThrow({ where: { id: tx.id }, include: { network: true } });

    const asset = updated.assetId ? await this.prisma.supportedAsset.findUnique({ where: { id: updated.assetId } }) : null;
    const amount = `${fromBaseUnits(BigInt(updated.amountBase.toFixed()), asset?.decimals ?? updated.network.nativeDecimals)} ${asset?.symbol ?? updated.network.nativeSymbol}`;
    await this.notifications.notify(tx.userId, {
      kind: "TRANSACTION",
      title: nextStatus === "CONFIRMED" ? "Transaction confirmed" : "Transaction failed",
      body:
        nextStatus === "CONFIRMED"
          ? `${amount} on ${updated.network.name} is confirmed.`
          : `Your ${amount} transaction failed on ${updated.network.name}. The network fee was spent; no funds were transferred.`,
      data: { transactionId: tx.id },
    });
    await this.afterTerminal(updated, nextStatus === "CONFIRMED");
  }

  /** Follow-up bookkeeping once a transaction is final. Only verified, confirmed transfers move money-related state. */
  private async afterTerminal(tx: Transaction & { network: BlockchainNetwork }, confirmed: boolean) {
    const intent = tx.intentId ? await this.prisma.transactionIntent.findUnique({ where: { id: tx.intentId } }) : null;

    if (intent?.recurringExecutionId)
      await this.prisma.recurringPaymentExecution.update({ where: { id: intent.recurringExecutionId }, data: { status: confirmed ? "COMPLETED" : "FAILED" } });

    if (intent?.swapOrderId) {
      const order = await this.prisma.swapOrder.findUnique({ where: { id: intent.swapOrderId } });
      if (order)
        await this.prisma.swapOrder.update({
          where: { id: order.id },
          data: { status: !confirmed ? "FAILED" : order.crossChain ? "BRIDGE_PENDING" : "DONE" },
        });
    }

    if (intent?.approvalId && confirmed && tx.network.family === "EVM") {
      const approval = await this.prisma.tokenApproval.findUnique({ where: { id: intent.approvalId }, include: { account: true } });
      if (approval) {
        try {
          const state = await readApprovalState(this.chains.adapter("EVM") as EvmAdapter, toNetworkRef(tx.network), {
            kind: approval.kind,
            tokenAddress: approval.tokenAddress,
            spenderAddress: approval.spenderAddress,
            owner: approval.account.address,
          });
          await this.prisma.tokenApproval.update({ where: { id: approval.id }, data: state });
          if (state.status === "REVOKED") await this.securityEvents.record(tx.userId, "APPROVAL_REVOKED", { metadata: { approvalId: approval.id, kind: approval.kind, transactionId: tx.id } });
        } catch (err) {
          this.log.warn({ err }, "Allowance re-read failed; will stay ACTIVE until the next refresh");
        }
      }
    }

    if (!confirmed || tx.direction !== "OUT" || tx.intentVerified !== true) return;

    await this.prisma.paymentRecipient.updateMany({ where: { userId: tx.userId, address: tx.toAddress }, data: { lastPaidAt: new Date() } });

    // Payment request: the intent was built from the request, and the chain transaction matched the intent.
    if (tx.paymentRequestId) {
      const paid = await this.prisma.paymentRequest.updateMany({
        where: { id: tx.paymentRequestId, status: "OPEN", receiveAddress: tx.toAddress, amountBase: tx.amountBase, assetId: tx.assetId ?? undefined, networkId: tx.networkId },
        data: { status: "PAID", paidAt: new Date() },
      });
      if (paid.count) {
        const req = await this.prisma.paymentRequest.findUniqueOrThrow({ where: { id: tx.paymentRequestId } });
        await this.notifications.notify(req.requesterId, {
          kind: "PAYMENT",
          title: "Payment request paid",
          body: `Request ${req.reference} was paid and confirmed on ${tx.network.name}.`,
          data: { paymentRequestId: req.id },
        });
      }
    }

    // Incoming record for any PAYZEN user who owns the destination address.
    const recipients = await this.prisma.walletAccount.findMany({
      where: { family: tx.network.family, address: tx.toAddress, wallet: { deletedAt: null, userId: { not: tx.userId } } },
      include: { wallet: true },
    });
    for (const acc of recipients) {
      const created = await this.prisma.transaction
        .create({
          data: {
            userId: acc.wallet.userId,
            accountId: acc.id,
            networkId: tx.networkId,
            assetId: tx.assetId,
            direction: "IN",
            status: "CONFIRMED",
            hash: tx.hash,
            fromAddress: tx.fromAddress,
            toAddress: tx.toAddress,
            amountBase: tx.amountBase,
            blockNumber: tx.blockNumber,
            confirmations: tx.confirmations,
            intentVerified: true,
            category: tx.category,
            paymentRequestId: tx.paymentRequestId,
            confirmedAt: new Date(),
            events: { create: { type: "CONFIRMED", data: { source: "payzen_internal_transfer" } } },
          },
        })
        .catch((err) => ((err as { code?: string }).code === "P2002" ? null : Promise.reject(err)));
      if (created)
        await this.notifications.notify(acc.wallet.userId, {
          kind: "PAYMENT",
          title: "Payment received",
          body: `You received a confirmed payment on ${tx.network.name}.`,
          data: { transactionId: created.id },
        });
    }
  }
}
