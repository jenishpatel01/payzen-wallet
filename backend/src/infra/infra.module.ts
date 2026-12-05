import { Global, Module } from "@nestjs/common";
import { ENV, loadEnv } from "../config/env.js";
import { PrismaService } from "./prisma.service.js";
import { AuditService } from "./audit.service.js";
import { IdempotencyService } from "./idempotency.service.js";
import { MetricsService } from "./metrics.service.js";
import { JobsService } from "./jobs.service.js";

/** Process-wide singletons: validated config, database, audit log, idempotency store, metrics, background-job runner. */
@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv() }, PrismaService, AuditService, IdempotencyService, MetricsService, JobsService],
  exports: [ENV, PrismaService, AuditService, IdempotencyService, MetricsService, JobsService],
})
export class InfraModule {}
