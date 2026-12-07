import { Controller, Get, HttpCode, Post, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { ApiZBody, ZBody } from "../../common/zod.js";
import { Client, CurrentUser, type AuthUser, type ClientInfo } from "../../common/http.js";
import { AuditService } from "../../infra/audit.service.js";
import { MailService } from "../mail/mail.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import { AuthService } from "./auth.service.js";
import { RecentAuthGuard } from "./guards.js";
import { MfaService } from "./mfa.service.js";

const totp = z.string().trim().regex(/^\d{6}$/, "must be a 6-digit code");
const factor = z.string().trim().min(6).max(20).regex(/^[0-9A-Za-z\s-]+$/, "must be an authenticator or backup code");
const EnableBody = z.strictObject({ code: totp });
const FactorBody = z.strictObject({ code: factor });
const CODE_LIMIT = { default: { limit: 5, ttl: 60_000 } };

/**
 * Two-step verification management. Every change needs a recent sign-in or reauthentication;
 * turning it off or replacing backup codes also needs a current code. Codes and secrets are
 * returned to the user once and never logged.
 */
@ApiTags("auth")
@ApiCookieAuth()
@Controller("auth/mfa")
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    private readonly auth: AuthService,
    private readonly securityEvents: SecurityEventsService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Two-step verification state (available on this server, enabled, backup codes left)" })
  status(@CurrentUser() user: AuthUser) {
    return this.mfa.status(user.id);
  }

  @UseGuards(RecentAuthGuard)
  @Post("totp/setup")
  @HttpCode(200)
  @ApiOperation({ summary: "Start authenticator setup: returns the secret and otpauth:// URI (shown once)" })
  setup(@CurrentUser() user: AuthUser) {
    return this.mfa.beginEnrollment(user.id, user.email);
  }

  @UseGuards(RecentAuthGuard)
  @Throttle(CODE_LIMIT)
  @Post("totp/enable")
  @HttpCode(200)
  @ApiOperation({ summary: "Finish setup with the first code; returns 10 single-use backup codes (shown once)" })
  @ApiZBody(EnableBody)
  async enable(@ZBody(EnableBody) body: z.infer<typeof EnableBody>, @CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    const backupCodes = await this.mfa.confirmEnrollment(user.id, body.code, client);
    await this.securityEvents.record(user.id, "MFA_ENABLED", { severity: "MEDIUM", client });
    await this.audit.record({ actorUserId: user.id, action: "auth.mfa.enable", targetType: "user", targetId: user.id, client });
    await this.notifications.notify(user.id, { kind: "SECURITY", force: true, title: "Two-step verification on", body: "Signing in now also needs a code from your authenticator app." });
    await this.mail.send({
      to: user.email,
      template: "mfa-enabled",
      subject: "Two-step verification is on",
      text: "Two-step verification was turned on for your PAYZEN account. If this wasn't you, reset your password now and contact support.",
    });
    return { enabled: true, backupCodes };
  }

  @UseGuards(RecentAuthGuard)
  @Throttle(CODE_LIMIT)
  @Post("disable")
  @HttpCode(200)
  @ApiOperation({ summary: "Turn two-step verification off (needs a current authenticator or backup code)" })
  @ApiZBody(FactorBody)
  async disable(@ZBody(FactorBody) body: z.infer<typeof FactorBody>, @CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    const method = await this.mfa.verify(user.id, body.code, client);
    await this.mfa.disable(user.id);
    await this.securityEvents.record(user.id, "MFA_DISABLED", { severity: "HIGH", client, metadata: { method } });
    await this.audit.record({ actorUserId: user.id, action: "auth.mfa.disable", targetType: "user", targetId: user.id, client });
    await this.notifications.notify(user.id, { kind: "SECURITY", force: true, title: "Two-step verification off", body: "Signing in no longer needs an authenticator code." });
    await this.mail.send({
      to: user.email,
      template: "mfa-disabled",
      subject: "Two-step verification was turned off",
      text: "Two-step verification was turned off for your PAYZEN account. If this wasn't you, reset your password now and turn it back on.",
    });
    return { enabled: false };
  }

  @UseGuards(RecentAuthGuard)
  @Throttle(CODE_LIMIT)
  @Post("backup-codes")
  @HttpCode(200)
  @ApiOperation({ summary: "Replace the backup codes (needs a current code); the old ones stop working" })
  @ApiZBody(FactorBody)
  async regenerate(@ZBody(FactorBody) body: z.infer<typeof FactorBody>, @CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    const method = await this.mfa.verify(user.id, body.code, client);
    if (method === "backup_code") await this.auth.backupCodeUsed(user.id, client);
    const backupCodes = await this.mfa.replaceBackupCodes(user.id);
    await this.securityEvents.record(user.id, "MFA_BACKUP_CODES_REGENERATED", { severity: "MEDIUM", client });
    await this.audit.record({ actorUserId: user.id, action: "auth.mfa.backup_codes", targetType: "user", targetId: user.id, client });
    return { backupCodes };
  }
}
