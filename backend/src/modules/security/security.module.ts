import { Controller, Delete, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { z } from "zod";
import { ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import { Client, CurrentUser, type AuthUser, type ClientInfo } from "../../common/http.js";
import { afterCursor, decodeCursor, toPage, zPageQuery } from "../../common/pagination.js";
import { ApiZBody, ApiZQuery, ZBody, ZQuery } from "../../common/zod.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { RecentAuthGuard } from "../auth/guards.js";
import { SessionService } from "../auth/session.service.js";
import { CopilotModule } from "../copilot/copilot.module.js";
import { WalletsModule } from "../wallets/wallets.module.js";
import { ApprovalsService } from "./approvals.service.js";
import { SecurityEventsService } from "./security-events.service.js";

const ScanBody = z.strictObject({ accountId: z.uuid(), networkId: z.string().max(40), blocks: z.number().int().min(100).max(50_000).optional() });
const RevokeBody = z.strictObject({ feeSpeed: z.enum(["slow", "standard", "fast"]).default("standard") });
const ConnectApp = z.strictObject({
  name: z.string().trim().min(1).max(80),
  url: z.url({ protocol: /^https?$/ }).max(300),
  networkId: z.string().max(40).optional(),
  accountId: z.uuid().optional(),
  permissions: z.array(z.string().max(60)).max(20).default([]),
  connector: z.enum(["walletconnect", "injected"]).default("walletconnect"),
});

const uuid = new ParseUUIDPipe({ version: "4" });

@Injectable()
export class SecurityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly securityEvents: SecurityEventsService,
    private readonly audit: AuditService,
  ) {}

  /** Facts only. No composite "security score": each item says what was checked and how. */
  async overview(user: AuthUser) {
    const [u, sessions, devices, apps, approvals, unlimited, accounts, wallets, alerts] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
      this.prisma.userSession.count({ where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } } }),
      this.prisma.device.findMany({ where: { userId: user.id, removedAt: null } }),
      this.prisma.connectedApplication.count({ where: { userId: user.id, disconnectedAt: null } }),
      this.prisma.tokenApproval.count({ where: { status: "ACTIVE", account: { wallet: { userId: user.id, deletedAt: null } } } }),
      this.prisma.tokenApproval.count({ where: { status: "ACTIVE", isUnlimited: true, account: { wallet: { userId: user.id, deletedAt: null } } } }),
      this.prisma.walletAccount.findMany({ where: { wallet: { userId: user.id, deletedAt: null } }, select: { ownershipVerifiedAt: true } }),
      this.prisma.wallet.findMany({ where: { userId: user.id, deletedAt: null }, select: { backupConfirmedAt: true, kind: true } }),
      this.prisma.securityEvent.findMany({ where: { userId: user.id, severity: { in: ["MEDIUM", "HIGH"] }, resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 10 }),
    ]);
    const selfCustody = wallets.filter((w) => w.kind === "SELF_CUSTODY_CREATED" || w.kind === "SELF_CUSTODY_IMPORTED");
    return {
      checklist: [
        { id: "email_verified", ok: u.emailVerifiedAt !== null, basis: "verified", detail: "Email address confirmed with a one-time code." },
        { id: "new_device_check", ok: true, basis: "verified", detail: "Sign-ins from unrecognised devices need an emailed code." },
        {
          id: "backup_confirmed",
          ok: selfCustody.every((w) => w.backupConfirmedAt !== null),
          basis: "self_reported",
          detail: "You confirmed your recovery phrase backup. PAYZEN can't verify backups because it never sees the phrase.",
        },
        { id: "unlimited_approvals", ok: unlimited === 0, basis: "verified_onchain", detail: `${unlimited} unlimited allowance(s) or NFT operator approval(s) found by the last on-chain check.` },
        {
          id: "addresses_verified",
          ok: accounts.length > 0 && accounts.every((a) => a.ownershipVerifiedAt !== null),
          basis: "verified",
          detail: "Each address was proven with a signed message.",
        },
      ],
      counts: {
        activeSessions: sessions,
        devices: devices.length,
        trustedDevices: devices.filter((d) => d.trustedAt).length,
        connectedApps: apps,
        activeApprovals: approvals,
        unlimitedApprovals: unlimited,
      },
      openAlerts: alerts.map(presentEvent),
      note: "This overview lists checks PAYZEN performed. It is not a guarantee that your wallet is safe.",
    };
  }

  async events(userId: string, q: { limit: number; cursor?: string }) {
    const rows = await this.prisma.securityEvent.findMany({
      where: { userId, ...afterCursor("createdAt", decodeCursor(q.cursor)) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
    });
    return toPage(rows, q.limit, (r) => r.createdAt, presentEvent);
  }

  async resolveEvent(userId: string, id: string) {
    const r = await this.prisma.securityEvent.updateMany({ where: { id, userId, resolvedAt: null }, data: { resolvedAt: new Date() } });
    if (!r.count) throw notFound("Security event");
    return { resolved: true };
  }

  async listSessions(user: AuthUser) {
    const rows = await this.prisma.userSession.findMany({
      where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() }, idleExpiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: "desc" },
      include: { device: true },
    });
    return rows.map((s) => ({
      id: s.id,
      current: s.id === user.sessionId,
      device: s.device ? { id: s.device.id, name: s.device.name, platform: s.device.platform.toLowerCase() } : null,
      ipPrefix: s.ipPrefix,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      expiresAt: s.expiresAt,
    }));
  }

  async revokeSession(user: AuthUser, id: string, client: ClientInfo) {
    const s = await this.prisma.userSession.findFirst({ where: { id, userId: user.id, revokedAt: null } });
    if (!s) throw notFound("Session");
    await this.sessions.revoke(id, "user_revoked");
    await this.securityEvents.record(user.id, "SESSION_REVOKED", { client, metadata: { sessionId: id } });
    return { revoked: true, current: id === user.sessionId };
  }

  async revokeOtherSessions(user: AuthUser, client: ClientInfo) {
    const count = await this.sessions.revokeAll(user.id, "user_revoked_others", user.sessionId);
    await this.securityEvents.record(user.id, "ALL_SESSIONS_REVOKED", { client, metadata: { count, keptCurrent: true } });
    return { revoked: count };
  }

  async listDevices(user: AuthUser) {
    const rows = await this.prisma.device.findMany({ where: { userId: user.id, removedAt: null }, orderBy: { lastSeenAt: "desc" } });
    return rows.map((d) => ({
      id: d.id,
      name: d.name,
      platform: d.platform.toLowerCase(),
      trusted: d.trustedAt !== null,
      current: d.id === user.deviceId,
      lastIpPrefix: d.lastIpPrefix,
      location: null,
      locationNote: "Location lookup isn't configured; only a truncated IP is stored.",
      firstSeenAt: d.firstSeenAt,
      lastActiveAt: d.lastSeenAt,
    }));
  }

  async trustDevice(user: AuthUser, id: string, client: ClientInfo) {
    const r = await this.prisma.device.updateMany({ where: { id, userId: user.id, removedAt: null }, data: { trustedAt: new Date() } });
    if (!r.count) throw notFound("Device");
    await this.securityEvents.record(user.id, "DEVICE_TRUSTED", { client, metadata: { deviceId: id } });
    return { trusted: true };
  }

  /** Removing a device signs it out and forces the new-device check on its next sign-in. */
  async removeDevice(user: AuthUser, id: string, client: ClientInfo) {
    if (id === user.deviceId) throw unprocessable(ErrorCode.VALIDATION_FAILED, "You can't remove the device you're using. Sign out instead.");
    const d = await this.prisma.device.findFirst({ where: { id, userId: user.id, removedAt: null } });
    if (!d) throw notFound("Device");
    await this.prisma.$transaction([
      this.prisma.device.update({ where: { id }, data: { removedAt: new Date(), trustedAt: null } }),
      this.prisma.userSession.updateMany({ where: { deviceId: id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: "device_removed" } }),
      // A removed phone stops receiving push notifications.
      this.prisma.pushToken.deleteMany({ where: { deviceId: id } }),
    ]);
    await this.securityEvents.record(user.id, "DEVICE_REMOVED", { severity: "LOW", client, metadata: { deviceId: id } });
    await this.audit.record({ actorUserId: user.id, action: "device.remove", targetType: "device", targetId: id, client });
    return { removed: true };
  }

  async listApps(userId: string) {
    const rows = await this.prisma.connectedApplication.findMany({ where: { userId, disconnectedAt: null }, orderBy: { lastActiveAt: "desc" } });
    return rows.map((a) => ({
      id: a.id,
      name: a.name,
      url: a.url,
      domain: safeHost(a.url),
      networkId: a.networkId,
      accountId: a.accountId,
      permissions: a.permissions,
      connector: a.connector,
      connectedAt: a.connectedAt,
      lastActiveAt: a.lastActiveAt,
    }));
  }

  async connectApp(userId: string, input: z.infer<typeof ConnectApp>, client: ClientInfo) {
    if (input.accountId) {
      const acc = await this.prisma.walletAccount.findFirst({ where: { id: input.accountId, wallet: { userId, deletedAt: null } } });
      if (!acc) throw notFound("Wallet account");
    }
    const app = await this.prisma.connectedApplication.create({
      data: { userId, name: input.name, url: input.url, networkId: input.networkId, accountId: input.accountId, permissions: input.permissions as Prisma.InputJsonValue, connector: input.connector },
    });
    await this.securityEvents.record(userId, "APP_CONNECTED", { client, metadata: { appId: app.id, domain: safeHost(input.url) } });
    return (await this.listApps(userId)).find((a) => a.id === app.id);
  }

  async disconnectApp(userId: string, id: string, client: ClientInfo) {
    const r = await this.prisma.connectedApplication.updateMany({ where: { id, userId, disconnectedAt: null }, data: { disconnectedAt: new Date() } });
    if (!r.count) throw notFound("Connected app");
    await this.securityEvents.record(userId, "APP_DISCONNECTED", { client, metadata: { appId: id } });
    return { disconnected: true, note: "Also end the session in your wallet (WalletConnect): PAYZEN records the disconnect but can't close a session it doesn't hold." };
  }
}

function presentEvent(e: { id: string; type: string; severity: string; ipPrefix: string | null; userAgent: string | null; metadata: unknown; resolvedAt: Date | null; createdAt: Date }) {
  return { id: e.id, type: e.type, severity: e.severity.toLowerCase(), ipPrefix: e.ipPrefix, userAgent: e.userAgent, metadata: e.metadata, resolved: e.resolvedAt !== null, createdAt: e.createdAt };
}

function safeHost(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

@ApiTags("security")
@ApiCookieAuth()
@Controller("security")
class SecurityController {
  constructor(
    private readonly security: SecurityService,
    private readonly approvals: ApprovalsService,
  ) {}

  @Get("overview")
  @ApiOperation({ summary: "Security Center facts (no invented score)" })
  overview(@CurrentUser() user: AuthUser) {
    return this.security.overview(user);
  }

  @Get("events")
  @ApiZQuery(zPageQuery)
  events(@CurrentUser() user: AuthUser, @ZQuery(zPageQuery) q: z.infer<typeof zPageQuery>) {
    return this.security.events(user.id, q);
  }

  @Post("events/:id/resolve")
  @HttpCode(200)
  resolve(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.security.resolveEvent(user.id, id);
  }

  @Get("sessions")
  sessions(@CurrentUser() user: AuthUser) {
    return this.security.listSessions(user);
  }

  @Delete("sessions/:id")
  revokeSession(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @Client() client: ClientInfo) {
    return this.security.revokeSession(user, id, client);
  }

  @UseGuards(RecentAuthGuard)
  @Post("sessions/revoke-others")
  @HttpCode(200)
  revokeOthers(@CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    return this.security.revokeOtherSessions(user, client);
  }

  @Get("devices")
  devices(@CurrentUser() user: AuthUser) {
    return this.security.listDevices(user);
  }

  @UseGuards(RecentAuthGuard)
  @Post("devices/:id/trust")
  @HttpCode(200)
  trust(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @Client() client: ClientInfo) {
    return this.security.trustDevice(user, id, client);
  }

  @Delete("devices/:id")
  removeDevice(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @Client() client: ClientInfo) {
    return this.security.removeDevice(user, id, client);
  }

  @Get("approvals")
  @ApiOperation({ summary: "Token approvals with the allowance last read from chain" })
  approvalsList(@CurrentUser() user: AuthUser) {
    return this.approvals.list(user.id);
  }

  @Post("approvals/scan")
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @ApiOperation({ summary: "Discover approvals from recent Approval logs and read live allowances" })
  @ApiZBody(ScanBody)
  scan(@CurrentUser() user: AuthUser, @ZBody(ScanBody) body: z.infer<typeof ScanBody>) {
    return this.approvals.scan(user.id, body);
  }

  @Post("approvals/:id/refresh")
  @HttpCode(200)
  refreshApproval(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string) {
    return this.approvals.refresh(user.id, id);
  }

  @Post("approvals/:id/revoke")
  @HttpCode(200)
  @ApiOperation({ summary: "Prepare an approve(spender, 0) transaction to sign. Submit via POST /transactions/submit." })
  @ApiZBody(RevokeBody)
  revoke(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @ZBody(RevokeBody) body: z.infer<typeof RevokeBody>, @Client() client: ClientInfo) {
    return this.approvals.prepareRevoke(user.id, id, body.feeSpeed, client);
  }

  @Get("apps")
  apps(@CurrentUser() user: AuthUser) {
    return this.security.listApps(user.id);
  }

  @Post("apps")
  @ApiOperation({ summary: "Record a dApp connection reported by the client's WalletConnect/injected session" })
  @ApiZBody(ConnectApp)
  connect(@CurrentUser() user: AuthUser, @ZBody(ConnectApp) body: z.infer<typeof ConnectApp>, @Client() client: ClientInfo) {
    return this.security.connectApp(user.id, body, client);
  }

  @Delete("apps/:id")
  disconnect(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string, @Client() client: ClientInfo) {
    return this.security.disconnectApp(user.id, id, client);
  }
}

@Module({ imports: [WalletsModule, CopilotModule], controllers: [SecurityController], providers: [SecurityService, ApprovalsService] })
export class SecurityModule {}
