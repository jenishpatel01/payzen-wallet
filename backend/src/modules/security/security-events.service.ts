import { Injectable, Logger } from "@nestjs/common";
import { MetricsService } from "../../infra/metrics.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { ClientInfo } from "../../common/http.js";
import { redact } from "../../common/redact.js";
import type { Severity } from "../../generated/prisma/enums.js";
import type { Prisma } from "../../generated/prisma/client.js";

export type SecurityEventType =
  | "REGISTERED"
  | "EMAIL_VERIFIED"
  | "EMAIL_CHANGE_REQUESTED"
  | "EMAIL_CHANGED"
  | "PHONE_VERIFIED"
  | "PHONE_REMOVED"
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "LOGIN_NEW_DEVICE"
  | "LOGIN_OTP_FAILED"
  | "ACCOUNT_LOCKED"
  | "LOGOUT"
  | "PASSWORD_CHANGED"
  | "PASSWORD_RESET_REQUESTED"
  | "PASSWORD_RESET"
  | "MFA_ENABLED"
  | "MFA_DISABLED"
  | "MFA_FAILED"
  | "MFA_LOCKED"
  | "MFA_BACKUP_CODE_USED"
  | "MFA_BACKUP_CODES_REGENERATED"
  | "REAUTHENTICATED"
  | "REAUTHENTICATION_FAILED"
  | "CHALLENGE_LIMIT_REACHED"
  | "SESSION_REVOKED"
  | "SESSION_TOKEN_REUSED"
  | "SESSION_LIMIT_REACHED"
  | "LOGIN_NEW_NETWORK"
  | "ALL_SESSIONS_REVOKED"
  | "DEVICE_TRUSTED"
  | "DEVICE_REMOVED"
  | "WALLET_ADDED"
  | "WALLET_REMOVED"
  | "ADDRESS_OWNERSHIP_VERIFIED"
  | "APP_CONNECTED"
  | "APP_DISCONNECTED"
  | "APPROVAL_REVOKE_PREPARED"
  | "APPROVAL_REVOKED"
  | "HIGH_RISK_TRANSACTION_SUBMITTED"
  | "ACCOUNT_STATUS_CHANGED";

/** User-visible security history (Security Center). Distinct from the admin audit log. */
@Injectable()
export class SecurityEventsService {
  private readonly log = new Logger("SecurityEvents");
  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: MetricsService,
  ) {}

  async record(userId: string, type: SecurityEventType, opts: { severity?: Severity; client?: ClientInfo; metadata?: Record<string, unknown> } = {}) {
    // Counted whether or not the row is stored: the event happened either way.
    this.metrics.securityEvents.inc({ type, severity: opts.severity ?? "INFO" });
    try {
      await this.prisma.securityEvent.create({
        data: {
          userId,
          type,
          severity: opts.severity ?? "INFO",
          ipPrefix: opts.client?.ipPrefix ?? null,
          userAgent: opts.client?.userAgent ?? null,
          metadata: opts.metadata ? (redact(opts.metadata) as Prisma.InputJsonValue) : undefined,
        },
      });
    } catch (err) {
      this.metrics.securityEventWriteFailures.inc();
      this.log.error({ err, type }, "Failed to record security event");
    }
  }
}
