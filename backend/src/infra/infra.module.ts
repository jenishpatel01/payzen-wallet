import { Global, Module } from "@nestjs/common";
import { ENV, loadEnv } from "../config/env.js";
import { PrismaService } from "./prisma.service.js";
import { AuditService } from "./audit.service.js";
import { IdempotencyService } from "./idempotency.service.js";

/** Process-wide singletons: validated config, database, audit log, idempotency store. */
@Global()
@Module({
  providers: [{ provide: ENV, useFactory: () => loadEnv() }, PrismaService, AuditService, IdempotencyService],
  exports: [ENV, PrismaService, AuditService, IdempotencyService],
})
export class InfraModule {}
