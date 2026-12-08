import { createHash, timingSafeEqual } from "node:crypto";
import { Controller, Get, Headers, Inject, Injectable, Module, NotFoundException, type OnModuleInit, Res, UnauthorizedException } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Response } from "express";
import { Gauge } from "prom-client";
import { Public } from "../../common/http.js";
import { ENV, type Env } from "../../config/env.js";
import { MetricsService } from "../../infra/metrics.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { CHAIN_ADAPTERS, type ChainAdapters } from "../chains/chains.service.js";

const RPC_STATES = ["healthy", "degraded", "open", "misconfigured"] as const;

/**
 * Scrape-time gauges: read when Prometheus scrapes, never on a timer, so a disabled
 * endpoint costs nothing. Each collector swallows its own failure (a down database
 * must not make the whole scrape fail; `payzen_db_up` reports it instead).
 */
@Injectable()
export class DomainMetrics implements OnModuleInit {
  constructor(
    private readonly metrics: MetricsService,
    private readonly prisma: PrismaService,
    @Inject(CHAIN_ADAPTERS) private readonly adapters: ChainAdapters,
  ) {}

  onModuleInit() {
    if (!this.metrics.enabled) return;
    const registers = [this.metrics.registry];
    const prisma = this.prisma;
    const adapters = this.adapters;

    new Gauge({
      name: "payzen_db_up",
      help: "1 when the database answers SELECT 1",
      registers,
      async collect() {
        this.set((await prisma.isHealthy()) ? 1 : 0);
      },
    });

    new Gauge({
      name: "payzen_db_migrations_pending",
      help: "Migrations shipped with this build that the database has not applied (failed ones included)",
      registers,
      async collect() {
        const m = await prisma.migrationStatus().catch(() => null);
        if (m) this.set(m.pending.length + m.failed.length);
      },
    });

    new Gauge({
      name: "payzen_db_pool_connections",
      help: "Database connections of this instance by state: total and idle in the pool, and requests waiting for one",
      labelNames: ["state"] as const,
      registers,
      collect() {
        const p = prisma.poolStats();
        this.set({ state: "total" }, p.total);
        this.set({ state: "idle" }, p.idle);
        this.set({ state: "waiting" }, p.waiting);
      },
    });

    new Gauge({
      name: "payzen_transactions_in_flight",
      help: "Outgoing transactions awaiting broadcast (SUBMITTED) or confirmation (PENDING)",
      labelNames: ["status"] as const,
      registers,
      async collect() {
        const rows = await prisma.transaction.groupBy({ by: ["status"], where: { status: { in: ["SUBMITTED", "PENDING"] }, direction: { not: "IN" } }, _count: { _all: true } }).catch(() => null);
        if (!rows) return;
        this.reset();
        for (const s of ["SUBMITTED", "PENDING"] as const) this.set({ status: s }, rows.find((r) => r.status === s)?._count._all ?? 0);
      },
    });

    new Gauge({
      name: "payzen_tx_monitor_lag_seconds",
      help: "Age of the least recently checked in-flight outgoing transaction (0 when none). Alert when it grows: the monitor is stuck or RPC is down.",
      registers,
      async collect() {
        const rows = await prisma.$queryRaw<{ lag: number | null }[]>`
          SELECT EXTRACT(EPOCH FROM (now() - MIN(COALESCE(last_checked_at, submitted_at))))::float8 AS lag
          FROM transactions WHERE status::text IN ('SUBMITTED', 'PENDING') AND direction::text <> 'IN'`.catch(() => null);
        if (rows) this.set(Math.max(0, rows[0]?.lag ?? 0));
      },
    });

    new Gauge({
      name: "payzen_indexer_pending_transfers",
      help: "Incoming transfers seen but not yet at confirmation depth",
      registers,
      async collect() {
        const n = await prisma.chainTransfer.count({ where: { status: "PENDING" } }).catch(() => null);
        if (n !== null) this.set(n);
      },
    });

    new Gauge({
      name: "payzen_indexer_cursor_failures",
      help: "Consecutive failures of each indexer block stream (address streams summed per network)",
      labelNames: ["network"] as const,
      registers,
      async collect() {
        const rows = await prisma.indexerCursor.groupBy({ by: ["networkId"], _sum: { failures: true } }).catch(() => null);
        if (!rows) return;
        this.reset();
        for (const r of rows) this.set({ network: r.networkId }, r._sum.failures ?? 0);
      },
    });

    new Gauge({
      name: "payzen_indexer_last_run_age_seconds",
      help: "Seconds since any indexer stream of the network last completed a run",
      labelNames: ["network"] as const,
      registers,
      async collect() {
        const rows = await prisma.indexerCursor.groupBy({ by: ["networkId"], _max: { lastRunAt: true } }).catch(() => null);
        if (!rows) return;
        this.reset();
        const now = Date.now();
        for (const r of rows) if (r._max.lastRunAt) this.set({ network: r.networkId }, (now - r._max.lastRunAt.getTime()) / 1000);
      },
    });

    const reports = () => Object.values(adapters).flatMap((a) => a.poolStats?.() ?? []);
    new Gauge({
      name: "payzen_rpc_endpoint_state",
      help: "1 for the current circuit state of each RPC endpoint (host only)",
      labelNames: ["network", "endpoint", "state"] as const,
      registers,
      collect() {
        this.reset();
        for (const r of reports())
          for (const p of r.providers) for (const s of RPC_STATES) this.set({ network: r.networkId, endpoint: p.endpoint, state: s }, p.state === s ? 1 : 0);
      },
    });
    new Gauge({
      name: "payzen_rpc_endpoint_latency_ms",
      help: "Smoothed (EWMA) latency of each RPC endpoint",
      labelNames: ["network", "endpoint"] as const,
      registers,
      collect() {
        this.reset();
        for (const r of reports()) for (const p of r.providers) if (p.latencyMs !== null) this.set({ network: r.networkId, endpoint: p.endpoint }, p.latencyMs);
      },
    });
    new Gauge({
      name: "payzen_rpc_endpoint_failures",
      help: "Failed attempts per RPC endpoint since process start (use rate()/increase() on it like a counter)",
      labelNames: ["network", "endpoint"] as const,
      registers,
      collect() {
        this.reset();
        for (const r of reports()) for (const p of r.providers) this.set({ network: r.networkId, endpoint: p.endpoint }, p.failures);
      },
    });
    new Gauge({
      name: "payzen_rpc_disagreements",
      help: "Quorum reads (receipts, block hashes) where RPC endpoints returned different answers, since process start (use increase())",
      labelNames: ["network"] as const,
      registers,
      collect() {
        this.reset();
        for (const r of reports()) this.set({ network: r.networkId }, r.disagreements);
      },
    });
    new Gauge({
      name: "payzen_rpc_quorum_capable",
      help: "1 when a network has 2+ usable RPC providers, so confirmations can be cross-checked",
      labelNames: ["network"] as const,
      registers,
      collect() {
        this.reset();
        for (const r of reports()) this.set({ network: r.networkId }, r.quorumCapable ? 1 : 0);
      },
    });
  }
}

/**
 * Prometheus scrape endpoint. Exists only when METRICS_TOKEN is set; requires
 * `Authorization: Bearer <METRICS_TOKEN>`. Not in the public API docs. Metrics carry
 * no user data, but they do describe infrastructure, so they are never anonymous.
 */
@ApiExcludeController()
@SkipThrottle()
@Controller("metrics")
class MetricsController {
  private readonly tokenDigest: Buffer | null;

  constructor(
    private readonly metrics: MetricsService,
    @Inject(ENV) env: Env,
  ) {
    this.tokenDigest = env.METRICS_TOKEN ? createHash("sha256").update(env.METRICS_TOKEN).digest() : null;
  }

  @Public()
  @Get()
  async scrape(@Headers("authorization") auth: string | undefined, @Res() res: Response) {
    if (!this.tokenDigest) throw new NotFoundException();
    const presented = /^Bearer (.+)$/.exec(auth ?? "")?.[1] ?? "";
    // Compare fixed-length digests: constant time, and no length oracle.
    if (!timingSafeEqual(createHash("sha256").update(presented).digest(), this.tokenDigest)) throw new UnauthorizedException();
    res.setHeader("Content-Type", this.metrics.registry.contentType);
    res.setHeader("Cache-Control", "no-store");
    res.send(await this.metrics.registry.metrics());
  }
}

@Module({ controllers: [MetricsController], providers: [DomainMetrics] })
export class ObservabilityModule {}
