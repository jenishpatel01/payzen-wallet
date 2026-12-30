import { Controller, Delete, Get, HttpCode, Injectable, Module, Patch, Put, Res, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import { CURRENCIES } from "../../common/currencies.js";
import { conflict, ErrorCode, unprocessable } from "../../common/errors.js";
import { Client, CurrentUser, type AuthUser, type ClientInfo } from "../../common/http.js";
import { ApiZBody, ZBody } from "../../common/zod.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { AuthModule } from "../auth/auth.module.js";
import { AuthService } from "../auth/auth.service.js";
import { RecentAuthGuard } from "../auth/guards.js";
import { SessionService } from "../auth/session.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import { AccountExportService } from "./account-export.service.js";

export const USERNAME = /^[a-z0-9_]{3,20}$/;
const RESERVED = new Set(["admin", "support", "payzen", "help", "security", "root", "system", "official", "team", "staff"]);

const ProfilePatch = z.strictObject({
  displayName: z.string().trim().min(1).max(80).optional(),
  bio: z.string().trim().max(280).nullable().optional(),
  location: z.string().trim().max(80).nullable().optional(),
  country: z.string().trim().max(56).nullable().optional(),
  avatarUrl: z.url({ protocol: /^https$/ }).max(500).nullable().optional(),
});
const UsernameBody = z.strictObject({ username: z.string().trim().transform((s) => s.replace(/^@/, "").toLowerCase()) });
const SettingsPatch = z.strictObject({
  currency: z.enum(CURRENCIES).optional(),
  privacyMode: z.boolean().optional(),
  hideDust: z.boolean().optional(),
  safeMode: z.boolean().optional(),
  copilotAutoExplain: z.boolean().optional(),
  defaultNetworkId: z.string().max(40).nullable().optional(),
  showTestnets: z.boolean().optional(),
  discoverable: z.boolean().optional(),
  notifications: z
    .strictObject({
      transactions: z.boolean().optional(),
      security: z.boolean().optional(),
      payments: z.boolean().optional(),
      market: z.boolean().optional(),
      productNews: z.boolean().optional(),
    })
    .optional(),
});
const DeactivateBody = z.strictObject({ password: z.string().min(1).max(128), confirm: z.literal("DEACTIVATE") });

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly securityEvents: SecurityEventsService,
  ) {}

  async me(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true, settings: true } });
    return {
      id: u.id,
      email: u.email,
      emailVerified: u.emailVerifiedAt !== null,
      status: u.status.toLowerCase(),
      role: u.role.toLowerCase(),
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      profile: {
        username: u.profile?.username ?? null,
        displayName: u.profile?.displayName ?? "",
        bio: u.profile?.bio ?? null,
        location: u.profile?.location ?? null,
        country: u.profile?.country ?? null,
        avatarUrl: u.profile?.avatarUrl ?? null,
      },
      settings: u.settings ? presentSettings(u.settings) : null,
    };
  }

  async updateProfile(userId: string, patch: z.infer<typeof ProfilePatch>, client: ClientInfo) {
    await this.prisma.userProfile.update({ where: { userId }, data: patch });
    await this.audit.record({ actorUserId: userId, action: "user.profile.update", targetType: "user", targetId: userId, metadata: { fields: Object.keys(patch) }, client });
    return this.me(userId);
  }

  async claimUsername(userId: string, username: string, client: ClientInfo) {
    if (!USERNAME.test(username)) throw unprocessable(ErrorCode.VALIDATION_FAILED, "Usernames are 3–20 characters: a–z, 0–9 and _");
    if (RESERVED.has(username)) throw conflict(ErrorCode.CONFLICT, "That username isn't available");
    try {
      await this.prisma.userProfile.update({ where: { userId }, data: { username } });
    } catch (err) {
      if ((err as { code?: string }).code === "P2002") throw conflict(ErrorCode.CONFLICT, "That username isn't available");
      throw err;
    }
    await this.audit.record({ actorUserId: userId, action: "user.username.claim", targetType: "user", targetId: userId, metadata: { username }, client });
    return { username };
  }

  async settings(userId: string) {
    return presentSettings(await this.prisma.userSettings.findUniqueOrThrow({ where: { userId } }));
  }

  async updateSettings(userId: string, patch: z.infer<typeof SettingsPatch>) {
    if (patch.defaultNetworkId) {
      const n = await this.prisma.blockchainNetwork.findUnique({ where: { id: patch.defaultNetworkId } });
      if (!n) throw unprocessable(ErrorCode.UNSUPPORTED_NETWORK, "Unknown network");
    }
    const { notifications, ...rest } = patch;
    const row = await this.prisma.userSettings.update({
      where: { userId },
      data: {
        ...rest,
        ...(notifications
          ? {
              notifyTransactions: notifications.transactions,
              notifyPayments: notifications.payments,
              notifyMarket: notifications.market,
              notifyProductNews: notifications.productNews,
              // Security notifications can be muted in-app but are always created (see NotificationsService).
              notifySecurity: notifications.security,
            }
          : {}),
      },
    });
    return presentSettings(row);
  }

  async deactivate(user: AuthUser, body: z.infer<typeof DeactivateBody>, res: Response, client: ClientInfo) {
    // Shares the sign-in lockout (P7-01). 422 rather than 401, which would end the client's session.
    await this.auth.confirmPassword(user.id, body.password, client, { onWrong: () => unprocessable(ErrorCode.INVALID_CREDENTIALS, "Your password is incorrect") });
    await this.prisma.user.update({ where: { id: user.id }, data: { status: "DEACTIVATED", deletedAt: new Date() } });
    await this.prisma.userProfile.update({ where: { userId: user.id }, data: { username: null } });
    await this.sessions.revokeAll(user.id, "account_deactivated");
    this.sessions.clearCookies(res);
    await this.securityEvents.record(user.id, "ACCOUNT_STATUS_CHANGED", { severity: "MEDIUM", client, metadata: { status: "DEACTIVATED" } });
    await this.audit.record({ actorUserId: user.id, action: "user.deactivate", targetType: "user", targetId: user.id, client });
    return { deactivated: true };
  }
}

export function presentSettings(s: {
  currency: string;
  privacyMode: boolean;
  hideDust: boolean;
  safeMode: boolean;
  copilotAutoExplain: boolean;
  defaultNetworkId: string | null;
  showTestnets: boolean;
  discoverable: boolean;
  notifyTransactions: boolean;
  notifySecurity: boolean;
  notifyPayments: boolean;
  notifyMarket: boolean;
  notifyProductNews: boolean;
}) {
  return {
    currency: s.currency,
    privacyMode: s.privacyMode,
    hideDust: s.hideDust,
    safeMode: s.safeMode,
    copilotAutoExplain: s.copilotAutoExplain,
    defaultNetworkId: s.defaultNetworkId,
    showTestnets: s.showTestnets,
    discoverable: s.discoverable,
    notifications: {
      transactions: s.notifyTransactions,
      security: s.notifySecurity,
      payments: s.notifyPayments,
      market: s.notifyMarket,
      productNews: s.notifyProductNews,
    },
  };
}

@ApiTags("users")
@ApiCookieAuth()
@Controller("users/me")
class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly exports: AccountExportService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Current user, profile and settings" })
  me(@CurrentUser() user: AuthUser) {
    return this.users.me(user.id);
  }

  @Patch()
  @ApiZBody(ProfilePatch)
  update(@CurrentUser() user: AuthUser, @ZBody(ProfilePatch) body: z.infer<typeof ProfilePatch>, @Client() client: ClientInfo) {
    return this.users.updateProfile(user.id, body, client);
  }

  @Put("username")
  @ApiOperation({ summary: "Claim or change the @username payment identity" })
  @ApiZBody(UsernameBody)
  username(@CurrentUser() user: AuthUser, @ZBody(UsernameBody) body: z.infer<typeof UsernameBody>, @Client() client: ClientInfo) {
    return this.users.claimUsername(user.id, body.username, client);
  }

  @Get("settings")
  settings(@CurrentUser() user: AuthUser) {
    return this.users.settings(user.id);
  }

  @Patch("settings")
  @ApiZBody(SettingsPatch)
  updateSettings(@CurrentUser() user: AuthUser, @ZBody(SettingsPatch) body: z.infer<typeof SettingsPatch>) {
    return this.users.updateSettings(user.id, body);
  }

  @Get("export")
  @UseGuards(RecentAuthGuard) // the whole account in one response: confirm it's the owner first
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @ApiOperation({ summary: "Everything PAYZEN stores about the account, as JSON (data access request). Needs a recent sign-in." })
  async export(@CurrentUser() user: AuthUser, @Client() client: ClientInfo, @Res({ passthrough: true }) res: Response) {
    const data = await this.exports.export(user.id);
    await this.audit.record({ actorUserId: user.id, action: "user.export", targetType: "user", targetId: user.id, client });
    res.setHeader("Content-Disposition", `attachment; filename="payzen-account-${new Date().toISOString().slice(0, 10)}.json"`);
    res.setHeader("Cache-Control", "no-store");
    return data;
  }

  @Delete()
  @HttpCode(200)
  @ApiOperation({ summary: "Deactivate the account (password required). Wallet keys are unaffected: PAYZEN never held them." })
  @ApiZBody(DeactivateBody)
  deactivate(@CurrentUser() user: AuthUser, @ZBody(DeactivateBody) body: z.infer<typeof DeactivateBody>, @Res({ passthrough: true }) res: Response, @Client() client: ClientInfo) {
    return this.users.deactivate(user, body, res, client);
  }
}

@Module({ imports: [AuthModule], controllers: [UsersController], providers: [UsersService, AccountExportService], exports: [UsersService] })
export class UsersModule {}
