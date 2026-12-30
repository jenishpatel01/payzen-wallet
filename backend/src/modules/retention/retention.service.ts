import { Inject, Injectable, Logger, Module, type OnModuleInit } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { ENV, type Env } from "../../config/env.js";
import { JobsService } from "../../infra/jobs.service.js";
import { MetricsService } from "../../infra/metrics.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { AccountErasureService } from "./account-erasure.service.js";

const DAY = 86_400_000;

/**
 * Data that expires. Only short-lived operational records are deleted here; every rule names
 * its table, the age past which a row is useless, and the condition that keeps anything still
 * referenced. Kept on purpose (never deleted by this job):
 *  - transactions, transaction_events, payment_requests (expired ones are only marked EXPIRED
 *    by the payments job), recurring executions, swap orders, chain_transfers: financial history;
 *  - audit_logs and security_events: audit trail (archival needs a legal retention decision);
 *  - portfolio_snapshots, portfolio_value_points, manual_holdings and their append-only
 *    portfolio_entries, wallets, accounts: the user's own data, removed with the account.
 *  (ai_conversations is the exception among user content: it expires on purpose, see above.)
 * The `where` clauses are fixed SQL; the only parameter is the cutoff time.
 */
export const RETENTION_RULES = [
  // One-time codes and reset tokens: useless after expiry; kept 7 days for support questions.
  { table: "auth_challenges", maxAgeMs: 7 * DAY, where: "t.expires_at < $1" },
  // Sessions past their absolute expiry (revoked ones expire too); 30 days of sign-in history.
  { table: "user_sessions", maxAgeMs: 30 * DAY, where: "t.expires_at < $1" },
  // Idempotency records live 24 h; a day of slack after that.
  { table: "idempotency_keys", maxAgeMs: 1 * DAY, where: "t.expires_at < $1" },
  // Prepared but never submitted transactions. A submitted intent has consumed_at and a
  // transaction pointing at it; both conditions protect it.
  {
    table: "transaction_intents",
    maxAgeMs: 7 * DAY,
    where: "t.consumed_at IS NULL AND t.expires_at < $1 AND NOT EXISTS (SELECT 1 FROM transactions x WHERE x.intent_id = t.id)",
  },
  // Address-ownership signing challenges.
  { table: "wallet_ownership_challenges", maxAgeMs: 7 * DAY, where: "t.expires_at < $1" },
  // Swap quotes that were never executed (executed ones are referenced by swap_orders).
  { table: "swap_quotes", maxAgeMs: 7 * DAY, where: "t.expires_at < $1 AND NOT EXISTS (SELECT 1 FROM swap_orders o WHERE o.quote_id = t.id)" },
  // In-app notifications (titles and bodies never hold addresses, balances or secrets).
  { table: "notifications", maxAgeMs: 180 * DAY, where: "t.created_at < $1" },
  // Push tokens Expo reported as unregistered.
  { table: "push_tokens", maxAgeMs: 30 * DAY, where: "t.disabled_at IS NOT NULL AND t.disabled_at < $1" },
  // PAYZEN AI conversations, AI_HISTORY_DAYS after the last message (messages go with them).
  { table: "ai_conversations", maxAgeMs: 30 * DAY, maxAgeDaysEnv: "AI_HISTORY_DAYS", where: "t.updated_at < $1" },
] as const;

export type RetentionTable = (typeof RETENTION_RULES)[number]["table"];

/**
 * Scheduled cleanup of expired operational records.
 *  - Batched: at most RETENTION_BATCH_SIZE rows per statement, RETENTION_MAX_BATCHES per table
 *    per run, so a large backlog is worked off over several runs without long locks.
 *  - Safe with several API instances: rows are claimed with FOR UPDATE SKIP LOCKED, so
 *    concurrent runs split the work instead of blocking each other.
 *  - Idempotent: deleting what is already gone deletes nothing.
 *  - Observable: runs go through the job supervisor (payzen_job_runs_total{job="retention-cleanup"}),
 *    deleted rows are counted per table, and each run logs one summary line.
 */
@Injectable()
export class RetentionService {
  private readonly log = new Logger("Retention");

  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: MetricsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async run(now = new Date()): Promise<Record<RetentionTable, number>> {
    const started = Date.now();
    const deleted = {} as Record<RetentionTable, number>;
    for (const rule of RETENTION_RULES) {
      const maxAgeMs = "maxAgeDaysEnv" in rule ? this.env[rule.maxAgeDaysEnv] * DAY : rule.maxAgeMs;
      const cutoff = new Date(now.getTime() - maxAgeMs);
      let total = 0;
      for (let batch = 0; batch < this.env.RETENTION_MAX_BATCHES; batch++) {
        const n = await this.prisma.$executeRawUnsafe(
          `WITH doomed AS (SELECT t.id FROM ${rule.table} t WHERE ${rule.where} LIMIT $2 FOR UPDATE SKIP LOCKED)
           DELETE FROM ${rule.table} d USING doomed WHERE d.id = doomed.id`,
          cutoff,
          this.env.RETENTION_BATCH_SIZE,
        );
        total += n;
        if (n < this.env.RETENTION_BATCH_SIZE) break;
      }
      deleted[rule.table] = total;
      if (total) this.metrics.retentionDeleted.inc({ table: rule.table }, total);
    }
    const sum = Object.values(deleted).reduce((a, b) => a + b, 0);
    this.log.log({ deleted, durationMs: Date.now() - started }, `Retention cleanup removed ${sum} expired row(s)`);
    return deleted;
  }
}

@Injectable()
class RetentionJob implements OnModuleInit {
  constructor(
    private readonly retention: RetentionService,
    private readonly erasure: AccountErasureService,
    private readonly jobs: JobsService,
    private readonly scheduler: SchedulerRegistry,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit() {
    if (!this.env.JOBS_ENABLED || !this.env.RETENTION_ENABLED) return;
    this.jobs.register("retention-cleanup");
    this.jobs.register("account-erasure");
    const run = () => {
      void this.jobs.run("retention-cleanup", () => this.retention.run());
      void this.jobs.run("account-erasure", () => this.erasure.run());
    };
    // First run shortly after start (not during boot), then on the interval.
    this.scheduler.addTimeout("retention-cleanup-first", setTimeout(run, 60_000));
    this.scheduler.addInterval("retention-cleanup", setInterval(run, this.env.RETENTION_INTERVAL_MINUTES * 60_000));
  }
}

@Module({ providers: [RetentionService, AccountErasureService, RetentionJob], exports: [RetentionService, AccountErasureService] })
export class RetentionModule {}
