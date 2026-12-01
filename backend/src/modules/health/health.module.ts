import { Controller, Get, HttpCode, Module, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Response } from "express";
import { Public } from "../../common/http.js";
import { PrismaService } from "../../infra/prisma.service.js";

/**
 * Liveness: the process is up (no dependencies checked).
 * Readiness: the process can serve traffic (database reachable). Load balancers
 * should route on readiness and restart on liveness.
 */
@ApiTags("health")
@SkipThrottle()
@Controller("health")
class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get("live")
  live() {
    return { status: "ok", uptimeSeconds: Math.round(process.uptime()) };
  }

  @Public()
  @Get("ready")
  @HttpCode(200)
  async ready(@Res({ passthrough: true }) res: Response) {
    const database = await this.prisma.isHealthy();
    if (!database) res.status(503);
    return { status: database ? "ok" : "unavailable", checks: { database: database ? "ok" : "down" } };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
