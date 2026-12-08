import { readdirSync } from "node:fs";
import { join } from "node:path";
import { Inject, Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { ENV, type Env } from "../config/env.js";

export interface MigrationStatus {
  /** ok: every bundled migration is applied · pending: some aren't (deploy migrations first) · failed: one failed or is mid-flight · unknown: no migration folder shipped */
  state: "ok" | "pending" | "failed" | "unknown";
  pending: string[];
  failed: string[];
}

/** Single Prisma client per process (pg pool via the official driver adapter). */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  private readonly log = new Logger("Prisma");
  private readonly expectedMigrations: string[] | null;
  private migrationsOkUntil = 0;
  /** The connection pool, held here so its size and waiters can be reported (payzen_db_pool_connections). */
  private readonly pool: pg.Pool;

  constructor(@Inject(ENV) env: Env) {
    const log = new Logger("Prisma");
    const pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: env.DATABASE_POOL_MAX,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 15_000,
      // Recycle idle connections before typical managed-Postgres/pooler idle cuts.
      idleTimeoutMillis: 30_000,
    });
    super({
      adapter: new PrismaPg(pool, {
        // $disconnect() ends the pool, as it did when the adapter created it.
        disposeExternalPool: true,
        // An idle connection dropped by the server (failover, restart, pooler timeout) is
        // replaced on next use; log it so connection churn is visible. Message only: no URL.
        onPoolError: (err: Error) => log.warn(`Idle database connection error: ${err.message}`),
      }),
    });
    this.pool = pool;
    this.expectedMigrations = PrismaService.bundledMigrations();
  }

  /** Connections open, idle, and requests waiting for one. Waiters mean the pool is the bottleneck. */
  poolStats() {
    return { total: this.pool.totalCount, idle: this.pool.idleCount, waiting: this.pool.waitingCount };
  }

  /** Migration folder names shipped with this build (prisma/migrations relative to the working directory). */
  private static bundledMigrations(): string[] | null {
    try {
      return readdirSync(join(process.cwd(), "prisma", "migrations"), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
    } catch {
      return null;
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch (err) {
      this.log.warn({ err }, "Database health check failed");
      return false;
    }
  }

  /**
   * Compares the migrations this build ships with what the database has applied.
   * A build whose migrations are not all applied must not take traffic. A database
   * that is AHEAD of the build (rollback of the app after a forward migration) is fine:
   * migrations are additive (expand → migrate → contract), so older code keeps working.
   * A successful result is cached for 30 s; failures are re-checked every call.
   */
  async migrationStatus(): Promise<MigrationStatus> {
    if (!this.expectedMigrations) return { state: "unknown", pending: [], failed: [] };
    if (Date.now() < this.migrationsOkUntil) return { state: "ok", pending: [], failed: [] };
    let rows: { migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[];
    try {
      rows = await this.$queryRaw`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations`;
    } catch (err) {
      // 42P01: the migrations table doesn't exist yet (fresh database).
      if (String((err as { message?: string }).message ?? "").includes("_prisma_migrations")) return { state: "pending", pending: [...this.expectedMigrations], failed: [] };
      throw err;
    }
    const applied = new Set(rows.filter((r) => r.finished_at !== null && r.rolled_back_at === null).map((r) => r.migration_name));
    const failed = rows.filter((r) => r.finished_at === null && r.rolled_back_at === null).map((r) => r.migration_name);
    const pending = this.expectedMigrations.filter((m) => !applied.has(m));
    const state = failed.length ? "failed" : pending.length ? "pending" : "ok";
    if (state === "ok") this.migrationsOkUntil = Date.now() + 30_000;
    return { state, pending, failed };
  }

  /**
   * Last step of shutdown. Nest runs onModuleDestroy BEFORE it closes the HTTP server, so
   * disconnecting there cut the database out from under in-flight requests and job runs.
   * onApplicationShutdown runs after the server has drained.
   */
  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
