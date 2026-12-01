import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "./prisma.service.js";
import { redact } from "../common/redact.js";
import type { ClientInfo } from "../common/http.js";
import type { Prisma } from "../generated/prisma/client.js";

export interface AuditEntry {
  actorUserId?: string | null;
  actorType?: "USER" | "ADMIN" | "SYSTEM";
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  client?: ClientInfo;
}

/**
 * Append-only audit trail. Metadata passes through `redact` so credentials,
 * codes and signed payloads never reach the table. Failures are logged but
 * never break the user's request.
 */
@Injectable()
export class AuditService {
  private readonly log = new Logger("Audit");
  constructor(private readonly prisma: PrismaService) {}

  async record(e: AuditEntry, tx?: Prisma.TransactionClient) {
    const db = tx ?? this.prisma;
    try {
      await db.auditLog.create({
        data: {
          actorUserId: e.actorUserId ?? null,
          actorType: e.actorType ?? (e.actorUserId ? "USER" : "SYSTEM"),
          action: e.action,
          targetType: e.targetType ?? null,
          targetId: e.targetId ?? null,
          metadata: e.metadata ? (redact(e.metadata) as Prisma.InputJsonValue) : undefined,
          ipPrefix: e.client?.ipPrefix ?? null,
          requestId: e.client?.requestId ?? null,
        },
      });
    } catch (err) {
      if (tx) throw err;
      this.log.error({ err, action: e.action }, "Failed to write audit log");
    }
  }
}
