import { Controller, Get, Inject, Module, Param, ParseUUIDPipe, Patch, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { ENV, type Env } from "../../config/env.js";
import { ErrorCode, notFound, unprocessable } from "../../common/errors.js";
import { Client, CurrentUser, Roles, type AuthUser, type ClientInfo } from "../../common/http.js";
import { afterCursor, decodeCursor, toPage, zPageQuery } from "../../common/pagination.js";
import { ApiZBody, ApiZQuery, ZBody, ZQuery } from "../../common/zod.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { JobsService } from "../../infra/jobs.service.js";
import { RecentAuthGuard } from "../auth/guards.js";
import { SessionService } from "../auth/session.service.js";
import { ChainsService, toNetworkRef } from "../chains/chains.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";

const UsersQuery = zPageQuery.extend({ q: z.string().trim().max(254).optional(), status: z.enum(["PENDING_VERIFICATION", "ACTIVE", "SUSPENDED", "DEACTIVATED"]).optional() });
const StatusBody = z.strictObject({ status: z.enum(["ACTIVE", "SUSPENDED"]), reason: z.string().trim().min(3).max(280) });
const AuditQuery = zPageQuery.extend({ action: z.string().max(80).optional(), actorUserId: z.uuid().optional() });

/** Masks an email for the SUPPORT role: a***@example.com */
const mask = (email: string) => email.replace(/^(.)[^@]*(@.*)$/, "$1***$2");

@ApiTags("admin")
@ApiCookieAuth()
@Controller("admin")
class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly chains: ChainsService,
    private readonly audit: AuditService,
    private readonly securityEvents: SecurityEventsService,
    private readonly notifications: NotificationsService,
    private readonly jobs: JobsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get("users")
  @Roles("ADMIN", "SUPPORT")
  @ApiZQuery(UsersQuery)
  async users(@CurrentUser() actor: AuthUser, @ZQuery(UsersQuery) q: z.infer<typeof UsersQuery>, @Client() client: ClientInfo) {
    const rows = await this.prisma.user.findMany({
      where: {
        ...(q.status ? { status: q.status } : {}),
        ...(q.q ? { OR: [{ email: { contains: q.q.toLowerCase() } }, { profile: { username: q.q.replace(/^@/, "").toLowerCase() } }] } : {}),
        ...afterCursor("createdAt", decodeCursor(q.cursor)),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
      include: { profile: { select: { username: true, displayName: true } }, _count: { select: { wallets: true, transactions: true } } },
    });
    await this.audit.record({ actorUserId: actor.id, actorType: "ADMIN", action: "admin.users.list", metadata: { q: q.q ?? null }, client });
    return toPage(rows, q.limit, (r) => r.createdAt, (u) => ({
      id: u.id,
      email: actor.role === "ADMIN" ? u.email : mask(u.email),
      username: u.profile?.username ?? null,
      displayName: u.profile?.displayName ?? null,
      status: u.status.toLowerCase(),
      role: u.role.toLowerCase(),
      emailVerified: u.emailVerifiedAt !== null,
      wallets: u._count.wallets,
      transactions: u._count.transactions,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
    }));
  }

  @Patch("users/:id/status")
  @Roles("ADMIN")
  @UseGuards(RecentAuthGuard) // a hijacked admin session can't suspend accounts without the password (P7-06)
  @ApiOperation({ summary: "Suspend or reactivate an account (revokes sessions on suspend). Audited." })
  @ApiZBody(StatusBody)
  async setStatus(@CurrentUser() actor: AuthUser, @Param("id", new ParseUUIDPipe({ version: "4" })) id: string, @ZBody(StatusBody) body: z.infer<typeof StatusBody>, @Client() client: ClientInfo) {
    if (id === actor.id) throw unprocessable(ErrorCode.FORBIDDEN, "You can't change your own account status");
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.status === "DEACTIVATED") throw notFound("User");
    await this.prisma.user.update({ where: { id }, data: { status: body.status } });
    let revoked = 0;
    if (body.status === "SUSPENDED") revoked = await this.sessions.revokeAll(id, "admin_suspended");
    await this.securityEvents.record(id, "ACCOUNT_STATUS_CHANGED", { severity: "HIGH", metadata: { status: body.status } });
    await this.notifications.notify(id, { kind: "SECURITY", force: true, title: "Account status changed", body: `Your account is now ${body.status.toLowerCase()}. Contact support if this is unexpected.` });
    await this.audit.record({ actorUserId: actor.id, actorType: "ADMIN", action: "admin.user.status", targetType: "user", targetId: id, metadata: { from: user.status, to: body.status, reason: body.reason }, client });
    return { id, status: body.status.toLowerCase(), sessionsRevoked: revoked };
  }

  @Get("audit-logs")
  @Roles("ADMIN")
  @ApiZQuery(AuditQuery)
  async auditLogs(@ZQuery(AuditQuery) q: z.infer<typeof AuditQuery>) {
    const rows = await this.prisma.auditLog.findMany({
      where: { ...(q.action ? { action: { startsWith: q.action } } : {}), ...(q.actorUserId ? { actorUserId: q.actorUserId } : {}), ...afterCursor("createdAt", decodeCursor(q.cursor)) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
    });
    return toPage(rows, q.limit, (r) => r.createdAt, (r) => r);
  }

  @Get("system")
  @Roles("ADMIN", "SUPPORT")
  @ApiOperation({ summary: "Database, migrations, background jobs, network RPC health and provider configuration (no secrets)" })
  async system() {
    const database = await this.prisma.isHealthy();
    const migrations = database ? await this.prisma.migrationStatus().catch(() => null) : null;
    const networks = await this.chains.listNetworks();
    const health = await Promise.all(
      networks
        .filter((n) => n.readable)
        .map(async (n) => {
          const row = await this.chains.getNetwork(n.id);
          return { networkId: n.id, ...(await this.chains.adapter(row.family).health(toNetworkRef(row))) };
        }),
    );
    const [pending, submitted] = await Promise.all([
      this.prisma.transaction.count({ where: { status: "PENDING" } }),
      this.prisma.transaction.count({ where: { status: "SUBMITTED" } }),
    ]);
    return {
      database: database ? "ok" : "down",
      migrations,
      // Per-process: each API instance reports the job runs it performed.
      jobs: this.jobs.snapshot(),
      networks: networks.map((n) => ({ id: n.id, integrationStatus: n.integrationStatus, enabled: n.enabled, rpcConfigured: n.rpcConfigured, transactable: n.transactable, health: health.find((h) => h.networkId === n.id) ?? null })),
      queues: { pendingTransactions: pending, awaitingBroadcast: submitted },
      indexer: {
        enabled: this.env.INDEXER_ENABLED && this.env.JOBS_ENABLED,
        cursors: (await this.prisma.indexerCursor.findMany({ orderBy: [{ networkId: "asc" }, { stream: "asc" }] })).map((c) => ({
          networkId: c.networkId,
          stream: c.stream.startsWith("address:") ? "address" : c.stream,
          nextBlock: c.nextBlock?.toString() ?? null,
          failures: c.failures,
          lastError: c.lastError,
          retryAfter: c.retryAfter,
          lastRunAt: c.lastRunAt,
        })),
        pendingTransfers: await this.prisma.chainTransfer.count({ where: { status: "PENDING" } }),
      },
      providers: {
        marketData: this.env.MARKET_DATA_PROVIDER,
        swaps: this.env.SWAP_PROVIDER,
        email: this.env.EMAIL_PROVIDER,
        mainnetEnabled: this.env.ALLOW_MAINNET,
        transactionsPaused: this.env.TRANSACTIONS_PAUSED,
        jobsEnabled: this.env.JOBS_ENABLED,
      },
    };
  }
}

@Module({ controllers: [AdminController] })
export class AdminModule {}
