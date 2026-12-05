import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { ENV, type Env } from "../../config/env.js";
import { fromBaseUnits } from "../../common/amounts.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { JobsService } from "../../infra/jobs.service.js";
import type { BlockchainNetwork, ChainTransfer } from "../../generated/prisma/client.js";
import { InconsistentRpcError } from "../chains/rpc/provider-pool.js";
import type { ChainAdapter, NetworkRef, ObservedTransfer } from "../chains/chain.types.js";
import { ChainsService, toNetworkRef } from "../chains/chains.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";

const BLOCK_STREAM = "blocks";
const LEASE_SECONDS = 120;
const MAX_RETRY_MS = 10 * 60_000;
const SOLANA_PAGE = 50;

export interface IndexerRunReport {
  networkId: string;
  stream: string;
  scanned: string | null;
  observed: number;
  error?: string;
}

/**
 * Incoming-transfer indexer.
 *
 * Every tick, for each readable network:
 *  1. scan: from the stored cursor up to the head (bounded per tick), find transfers into
 *     any tracked address, for the native asset and every enabled registry token;
 *  2. record: one `chain_transfers` row per (network, tx, event, recipient), so rescans
 *     are idempotent, and a PENDING incoming transaction for each owning user;
 *  3. settle: a PENDING transfer becomes CONFIRMED only at the network's confirmation
 *     depth AND when the block it was seen in is still canonical. A changed block hash
 *     marks it REORGED (the user's transaction becomes DROPPED with a reason) and rewinds
 *     the cursor so the range is scanned again; if the transfer reappears in another
 *     block it goes back to PENDING.
 *
 * Cursors are leased (`lease_until`), so several API instances can run it safely.
 * RPC failures back off exponentially per stream; nothing is guessed in the meantime.
 */
@Injectable()
export class IndexerService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger("Indexer");
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly chains: ChainsService,
    private readonly notifications: NotificationsService,
    private readonly scheduler: SchedulerRegistry,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit() {
    if (!this.env.JOBS_ENABLED || !this.env.INDEXER_ENABLED) return;
    this.jobs.register("indexer");
    // The runner catches rejections (e.g. database unavailable mid-tick); a bare `void this.tick()` would crash the process.
    const handle = setInterval(() => void this.jobs.run("indexer", () => this.tick()), this.env.INDEXER_INTERVAL_MS);
    this.scheduler.addInterval("indexer", handle);
  }

  onApplicationShutdown() {
    if (this.scheduler.doesExist("interval", "indexer")) this.scheduler.deleteInterval("indexer");
  }

  async tick(): Promise<IndexerRunReport[]> {
    if (this.running) return [];
    this.running = true;
    const reports: IndexerRunReport[] = [];
    try {
      const networks = await this.prisma.blockchainNetwork.findMany({ where: { enabled: true, integrationStatus: "IMPLEMENTED", family: { in: ["EVM", "TRON", "SOLANA"] } } });
      for (const n of networks) {
        if (!this.env.rpcUrls[n.id]?.length || (!n.isTestnet && !this.env.ALLOW_MAINNET)) continue;
        reports.push(...(await this.runNetwork(n)));
        await this.settle(n).catch((err) => this.log.warn({ err, networkId: n.id }, "Settling transfers failed; will retry"));
      }
    } finally {
      this.running = false;
    }
    return reports;
  }

  // ── Scanning ─────────────────────────────────────────────────────────────

  private async runNetwork(network: BlockchainNetwork): Promise<IndexerRunReport[]> {
    const adapter = this.chains.adapter(network.family);
    const net = toNetworkRef(network);
    const recipients = await this.recipients(network);
    if (!recipients.size) return [];
    const tokens = await this.tokens(network.id);
    if (adapter.scanBlocks && adapter.latestBlockNumber) return [await this.runBlockStream(network, net, adapter, recipients, tokens)];
    if (adapter.scanAddress) {
      const out: IndexerRunReport[] = [];
      for (const owner of recipients) out.push(await this.runAddressStream(network, net, adapter, owner, tokens));
      return out;
    }
    return [];
  }

  /** Claims a stream for this instance (creating its cursor on first use). Null if leased elsewhere or backing off. */
  private async claim(networkId: string, stream: string, init: { nextBlock?: bigint }) {
    await this.prisma.indexerCursor.upsert({ where: { networkId_stream: { networkId, stream } }, create: { networkId, stream, nextBlock: init.nextBlock ?? null }, update: {} });
    const claimed = await this.prisma.indexerCursor.updateMany({
      where: {
        networkId,
        stream,
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }],
        AND: [{ OR: [{ retryAfter: null }, { retryAfter: { lt: new Date() } }] }],
      },
      data: { leaseUntil: new Date(Date.now() + LEASE_SECONDS * 1000) },
    });
    return claimed.count ? this.prisma.indexerCursor.findUniqueOrThrow({ where: { networkId_stream: { networkId, stream } } }) : null;
  }

  private async release(networkId: string, stream: string, data: { nextBlock?: bigint; cursorText?: string | null; error?: unknown }) {
    const cursor = await this.prisma.indexerCursor.findUniqueOrThrow({ where: { networkId_stream: { networkId, stream } } });
    const failures = data.error ? cursor.failures + 1 : 0;
    const backoff = Math.min(MAX_RETRY_MS, this.env.INDEXER_INTERVAL_MS * 2 ** Math.min(failures, 10));
    await this.prisma.indexerCursor.update({
      where: { networkId_stream: { networkId, stream } },
      data: {
        leaseUntil: null,
        lastRunAt: new Date(),
        failures,
        lastError: data.error ? errorName(data.error) : null,
        retryAfter: data.error ? new Date(Date.now() + backoff) : null,
        ...(data.nextBlock !== undefined ? { nextBlock: data.nextBlock } : {}),
        ...(data.cursorText !== undefined ? { cursorText: data.cursorText } : {}),
      },
    });
  }

  private async runBlockStream(network: BlockchainNetwork, net: NetworkRef, adapter: ChainAdapter, recipients: Set<string>, tokens: Map<string, string>): Promise<IndexerRunReport> {
    const report: IndexerRunReport = { networkId: network.id, stream: BLOCK_STREAM, scanned: null, observed: 0 };
    const cursor = await this.claim(network.id, BLOCK_STREAM, {});
    if (!cursor) return { ...report, error: "leased or backing off" };
    try {
      const head = await adapter.latestBlockNumber!(net);
      // Historical sync on first run: a bounded window behind the head.
      const backfill = BigInt(this.env.INDEXER_BACKFILL_BLOCKS);
      const from = cursor.nextBlock ?? (head > backfill ? head - backfill : 0n);
      if (from > head) {
        await this.release(network.id, BLOCK_STREAM, { nextBlock: from });
        return report;
      }
      const last = from + BigInt(this.env.INDEXER_MAX_BLOCKS - 1);
      const to = last < head ? last : head;
      const observed = await adapter.scanBlocks!(net, from, to, recipients, IndexerService.contracts(tokens), { native: this.env.INDEXER_NATIVE_SCAN });
      for (const t of observed) await this.record(network, t, tokens);
      await this.release(network.id, BLOCK_STREAM, { nextBlock: to + 1n });
      return { ...report, scanned: `${from}-${to}`, observed: observed.length };
    } catch (err) {
      this.log.warn({ err: errorName(err), networkId: network.id }, "Block scan failed; backing off");
      await this.release(network.id, BLOCK_STREAM, { error: err });
      return { ...report, error: errorName(err) };
    }
  }

  private async runAddressStream(network: BlockchainNetwork, net: NetworkRef, adapter: ChainAdapter, owner: string, tokens: Map<string, string>): Promise<IndexerRunReport> {
    const stream = `address:${owner}`;
    const report: IndexerRunReport = { networkId: network.id, stream, scanned: null, observed: 0 };
    const cursor = await this.claim(network.id, stream, {});
    if (!cursor) return { ...report, error: "leased or backing off" };
    try {
      const r = await adapter.scanAddress!(net, owner, cursor.cursorText, IndexerService.contracts(tokens), SOLANA_PAGE);
      if (r.gap) this.log.warn(`${network.id}: more than ${SOLANA_PAGE * 10} new signatures for an address; older ones were skipped this run`);
      for (const t of r.transfers) await this.record(network, t, tokens);
      await this.release(network.id, stream, { cursorText: r.newest });
      return { ...report, scanned: r.newest, observed: r.transfers.length };
    } catch (err) {
      await this.release(network.id, stream, { error: err });
      return { ...report, error: errorName(err) };
    }
  }

  /** Canonical addresses of every active wallet account in the network's family. */
  private async recipients(network: BlockchainNetwork) {
    const rows = await this.prisma.walletAccount.findMany({ where: { family: network.family, wallet: { deletedAt: null } }, select: { address: true }, distinct: ["address"] });
    return new Set(rows.map((r) => r.address));
  }

  /** Canonical contract → asset id for enabled tokens (verified and custom), plus "" → native asset. */
  private async tokens(networkId: string) {
    const rows = await this.prisma.supportedAsset.findMany({ where: { networkId, enabled: true } });
    return new Map(rows.map((a) => [a.contractAddress ?? "", a.id]));
  }

  /** Token contracts only (the "" native key is not an address). */
  private static contracts(tokens: Map<string, string>) {
    return new Set([...tokens.keys()].filter(Boolean));
  }

  // ── Recording ────────────────────────────────────────────────────────────

  private async record(network: BlockchainNetwork, t: ObservedTransfer, tokens: Map<string, string>) {
    const assetId = tokens.get(t.contract ?? "");
    if (!assetId) return; // not a registry asset: never shown
    const key = { networkId_txHash_eventIndex_toAddress: { networkId: network.id, txHash: t.txHash, eventIndex: t.eventIndex, toAddress: t.to } };
    const existing = await this.prisma.chainTransfer.findUnique({ where: key });
    const status = t.success ? "PENDING" : "FAILED";
    if (existing) {
      // Same event seen again: only a re-inclusion after a reorg changes anything.
      if (existing.status === "REORGED" || (existing.status === "PENDING" && existing.blockHash !== t.blockHash)) {
        const updated = await this.prisma.chainTransfer.update({ where: { id: existing.id }, data: { status, blockNumber: t.blockNumber, blockHash: t.blockHash } });
        if (status === "PENDING") await this.reopenTransactions(updated);
      }
      return;
    }
    const created = await this.prisma.chainTransfer
      .create({ data: { networkId: network.id, txHash: t.txHash, eventIndex: t.eventIndex, blockNumber: t.blockNumber, blockHash: t.blockHash, fromAddress: t.from, toAddress: t.to, assetId, amountBase: t.amount.toString(), status } })
      .catch((err: { code?: string }) => (err.code === "P2002" ? null : Promise.reject(err)));
    // A failed transaction moved nothing: it is recorded for audit, never shown as received.
    if (created && status === "PENDING") await this.createTransactions(network, created);
  }

  /** One PENDING incoming transaction per user who owns the destination. */
  private async createTransactions(network: BlockchainNetwork, t: ChainTransfer) {
    const owners = await this.prisma.walletAccount.findMany({ where: { family: network.family, address: t.toAddress, wallet: { deletedAt: null } }, include: { wallet: true } });
    for (const acc of owners) {
      await this.prisma.transaction
        .create({
          data: {
            userId: acc.wallet.userId,
            accountId: acc.id,
            networkId: network.id,
            assetId: t.assetId,
            direction: "IN",
            status: "PENDING",
            hash: t.txHash,
            fromAddress: t.fromAddress,
            toAddress: t.toAddress,
            amountBase: t.amountBase,
            blockNumber: t.blockNumber,
            intentVerified: null,
            category: "Transfers",
            events: { create: { type: "DETECTED", data: { source: "indexer", block: t.blockNumber.toString() } } },
          },
        })
        // Already recorded (e.g. a PAYZEN-to-PAYZEN transfer, or another event of the same transaction).
        .catch((err: { code?: string }) => (err.code === "P2002" ? null : Promise.reject(err)));
    }
  }

  private async reopenTransactions(t: ChainTransfer) {
    await this.prisma.transaction.updateMany({
      where: { networkId: t.networkId, hash: t.txHash, direction: "IN", status: "DROPPED", failureCode: "REORGED" },
      data: { status: "PENDING", failureCode: null, failureReason: null, blockNumber: t.blockNumber },
    });
  }

  // ── Settling ─────────────────────────────────────────────────────────────

  /** Moves PENDING transfers to CONFIRMED or REORGED from chain data. */
  async settle(network: BlockchainNetwork) {
    const pending = await this.prisma.chainTransfer.findMany({ where: { networkId: network.id, status: "PENDING" }, orderBy: { blockNumber: "asc" }, take: 200 });
    if (!pending.length) return;
    const adapter = this.chains.adapter(network.family);
    const net = toNetworkRef(network);
    const head = adapter.latestBlockNumber ? await adapter.latestBlockNumber(net) : null;
    const hashAt = new Map<bigint, string | null>();
    for (const t of pending) {
      let verdict: "final" | "pending" | "orphaned";
      if (adapter.transferFinality) verdict = await adapter.transferFinality(net, t);
      else if (adapter.canonicalBlockHash && head !== null) {
        if (!hashAt.has(t.blockNumber)) {
          try {
            hashAt.set(t.blockNumber, await adapter.canonicalBlockHash(net, t.blockNumber));
          } catch (err) {
            // Providers disagree about this block: decide nothing until they agree.
            if (err instanceof InconsistentRpcError) continue;
            throw err;
          }
        }
        const canonical = hashAt.get(t.blockNumber);
        const depth = head - t.blockNumber + 1n;
        verdict = canonical !== null && canonical !== t.blockHash ? "orphaned" : canonical === null ? "pending" : depth >= BigInt(network.requiredConfirmations) ? "final" : "pending";
      } else continue;

      if (verdict === "final") await this.confirm(network, t, head);
      else if (verdict === "orphaned") await this.orphan(network, t);
      else if (head !== null) {
        await this.prisma.transaction.updateMany({
          where: { networkId: network.id, hash: t.txHash, direction: "IN", status: "PENDING" },
          data: { confirmations: Math.max(Number(head - t.blockNumber + 1n), 0) },
        });
      }
    }
  }

  private async confirm(network: BlockchainNetwork, t: ChainTransfer, head: bigint | null) {
    const done = await this.prisma.chainTransfer.updateMany({ where: { id: t.id, status: "PENDING" }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
    if (!done.count) return;
    const confirmations = head !== null ? Number(head - t.blockNumber + 1n) : network.requiredConfirmations;
    const txs = await this.prisma.transaction.findMany({ where: { networkId: network.id, hash: t.txHash, direction: "IN", status: "PENDING", toAddress: t.toAddress } });
    const asset = await this.prisma.supportedAsset.findUnique({ where: { id: t.assetId } });
    for (const tx of txs) {
      await this.prisma.transaction.update({
        where: { id: tx.id },
        data: { status: "CONFIRMED", confirmations, blockNumber: t.blockNumber, confirmedAt: new Date(), events: { create: { type: "CONFIRMED", data: { confirmations, source: "indexer" } } } },
      });
      await this.notifications.notify(tx.userId, {
        kind: "PAYMENT",
        title: "Payment received",
        body: `${asset ? `${fromBaseUnits(BigInt(t.amountBase.toFixed()), asset.decimals)} ${asset.symbol}` : "A transfer"} arrived on ${network.name} and is confirmed.`,
        data: { transactionId: tx.id },
      });
    }
  }

  private async orphan(network: BlockchainNetwork, t: ChainTransfer) {
    await this.prisma.chainTransfer.update({ where: { id: t.id }, data: { status: "REORGED" } });
    await this.prisma.transaction.updateMany({
      where: { networkId: network.id, hash: t.txHash, direction: "IN", status: "PENDING" },
      data: { status: "DROPPED", failureCode: "REORGED", failureReason: "The block containing this transfer was replaced (chain reorganisation). PAYZEN is checking whether it is included again." },
    });
    // Rescan from the replaced block so a re-included transfer is found again.
    await this.prisma.indexerCursor.updateMany({ where: { networkId: network.id, stream: BLOCK_STREAM, nextBlock: { gt: t.blockNumber } }, data: { nextBlock: t.blockNumber } });
    this.log.warn(`${network.id}: block ${t.blockNumber} reorganised; transfer ${t.txHash} back to scanning`);
  }

  /** Cursor state for health/admin views. */
  status() {
    return this.prisma.indexerCursor.findMany({ orderBy: [{ networkId: "asc" }, { stream: "asc" }] });
  }
}

/** Short error text for the cursor row. URLs are cut to their host: provider URLs often carry API keys. */
export function errorName(err: unknown) {
  const e = err as { name?: string; message?: string };
  const msg = (e?.message ?? "").split("\n")[0]!.replace(/\b(?:https?|wss?):\/\/([^/\s?#]+)\S*/gi, "$1").slice(0, 160);
  return `${e?.name ?? "Error"}${msg ? `: ${msg}` : ""}`;
}
