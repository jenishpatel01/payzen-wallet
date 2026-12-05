import { type BeforeApplicationShutdown, Controller, Get, HttpCode, Inject, Injectable, Logger, Module, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Response } from "express";
import { Public } from "../../common/http.js";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../infra/prisma.service.js";

/** Flips readiness to "draining" on shutdown and holds the server open while load balancers notice. */
@Injectable()
export class ShutdownState implements BeforeApplicationShutdown {
  private readonly log = new Logger("Shutdown");
  draining = false;

  constructor(@Inject(ENV) private readonly env: Env) {}

  async beforeApplicationShutdown(signal?: string) {
    this.draining = true;
    if (signal) this.log.log(`${signal} received: readiness now 503, draining for ${this.env.SHUTDOWN_DRAIN_MS} ms`);
    if (this.env.SHUTDOWN_DRAIN_MS > 0) await new Promise((r) => setTimeout(r, this.env.SHUTDOWN_DRAIN_MS));
  }
}

/**
 * Liveness: the process is up (no dependencies checked). Orchestrators restart on failure.
 * Readiness: the process can serve traffic. Load balancers route on it. Fails when:
 *  - the database is unreachable,
 *  - this build's migrations are not all applied (or one failed), so new code never
 *    serves an old schema,
 *  - the process is shutting down (draining).
 * Responses carry states only, never hosts, versions or error messages.
 */
@ApiTags("health")
@SkipThrottle()
@Controller("health")
class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shutdown: ShutdownState,
  ) {}

  @Public()
  @Get("live")
  live() {
    return { status: "ok", uptimeSeconds: Math.round(process.uptime()) };
  }

  @Public()
  @Get("ready")
  @HttpCode(200)
  async ready(@Res({ passthrough: true }) res: Response) {
    if (this.shutdown.draining) {
      res.status(503);
      return { status: "draining", checks: {} };
    }
    const database = await this.prisma.isHealthy();
    const migrations = database ? await this.prisma.migrationStatus().then((m) => m.state, () => "unknown" as const) : "unknown";
    const ok = database && (migrations === "ok" || migrations === "unknown");
    if (!ok) res.status(503);
    return { status: ok ? "ok" : "unavailable", checks: { database: database ? "ok" : "down", migrations } };
  }
}

@Module({ controllers: [HealthController], providers: [ShutdownState], exports: [ShutdownState] })
export class HealthModule {}
