import { Global, Module } from "@nestjs/common";
import { ENV, loadEnv } from "../config/env.js";
import { PrismaService } from "./prisma.service.js";
import { AuditService } from "./audit.service.js";
import { IdempotencyService } from "./idempotency.service.js";
import { MetricsService } from "./metrics.service.js";
import { JobsService } from "./jobs.service.js";
import { ErrorReportingService } from "./error-reporting.service.js";
import { SharedThrottlerStorage } from "./rate-limit.storage.js";
import { BackgroundTasks } from "./background-tasks.service.js";

/** Process-wide singletons: validated config, database, audit log, idempotency store, metrics, background-job runner, error reporting, rate-limit storage, background tasks. */
@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv() }, PrismaService, AuditService, IdempotencyService, MetricsService, JobsService, ErrorReportingService, SharedThrottlerStorage, BackgroundTasks],
  exports: [ENV, PrismaService, AuditService, IdempotencyService, MetricsService, JobsService, ErrorReportingService, SharedThrottlerStorage, BackgroundTasks],
})
export class InfraModule {}
