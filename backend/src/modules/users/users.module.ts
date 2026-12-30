import { Controller, Delete, Get, HttpCode, Injectable, Module, Param, Patch, Post, Put, Res, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ApiCookieAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";
import { CURRENCIES } from "../../common/currencies.js";
import { conflict, ErrorCode, unprocessable } from "../../common/errors.js";
import { Client, CurrentUser, Public, type AuthUser, type ClientInfo } from "../../common/http.js";
import { ApiZBody, ZBody, ZQuery } from "../../common/zod.js";
import { AuditService } from "../../infra/audit.service.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { AuthModule } from "../auth/auth.module.js";
import { AuthService } from "../auth/auth.service.js";
import { RecentAuthGuard } from "../auth/guards.js";
import { SessionService } from "../auth/session.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import { AccountExportService } from "./account-export.service.js";
import { AccountIdentityService } from "./account-identity.service.js";
import { AVATAR_PRESETS, AVATAR_TYPES, AvatarService } from "./avatars.js";
import { normaliseUsername, usernameRefusal } from "./usernames.js";

export { USERNAME } from "./usernames.js";

/** Single-line text: no control characters (they hide text or break layouts). */
// eslint-disable-next-line no-control-regex
const line = (max: number) => z.string().trim().max(max).regex(/^[^\u0000-\u001f\u007f]*$/, "Must be plain text on one line");

const ProfilePatch = z.strictObject({
  displayName: line(80).min(1).optional(),
  firstName: line(50).nullable().optional(),
  lastName: line(50).nullable().optional(),
  nickname: line(40).nullable().optional(),
  bio: z.string().trim().max(280).nullable().optional(),
  location: z.string().trim().max(80).nullable().optional(),
  country: z.string().trim().max(56).nullable().optional(),
  // Pictures are uploaded (PUT /users/me/avatar), never linked: a third-party URL would let its
  // owner see the IP address of everyone who views the profile.
});
// Base64 of at most 1 MB of image (the route accepts a larger JSON body than the 64 KB default).
const AvatarBody = z.strictObject({ image: z.string().min(16).max(1_400_000), contentType: z.enum(AVATAR_TYPES) });
const PresetBody = z.strictObject({ preset: z.enum(AVATAR_PRESETS) });
const UsernameBody = z.strictObject({ username: z.string().max(40).transform(normaliseUsername) });
const UsernameQuery = z.strictObject({ username: z.string().max(40).transform(normaliseUsername) });
const EmailChangeBody = z.strictObject({ newEmail: z.string().trim().toLowerCase().pipe(z.email().max(254)) });
const CodeBody = z.strictObject({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });
const PhoneBody = z.strictObject({ country: z.string().regex(/^[A-Za-z]{2}$/, "Choose a country"), number: z.string().trim().min(3).max(30) });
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
    private readonly identity: AccountIdentityService,
  ) {}

  async me(userId: string) {
    const [u, pending] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true, settings: true } }),
      this.identity.pending(userId),
    ]);
    return {
      id: u.id,
      email: u.email,
      emailVerified: u.emailVerifiedAt !== null,
      /** New address waiting for its code, if any */
      pendingEmail: pending.email,
      phone: {
        number: u.phoneVerifiedAt ? u.phoneE164 : null,
        verified: u.phoneVerifiedAt !== null,
        pending: pending.phone,
      },
      status: u.status.toLowerCase(),
      role: u.role.toLowerCase(),
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      profile: {
        username: u.profile?.username ?? null,
        displayName: u.profile?.displayName ?? "",
        firstName: u.profile?.firstName ?? null,
        lastName: u.profile?.lastName ?? null,
        nickname: u.profile?.nickname ?? null,
        bio: u.profile?.bio ?? null,
        location: u.profile?.location ?? null,
        country: u.profile?.country ?? null,
        avatarUrl: u.profile?.avatarUrl ?? null,
        avatarPreset: u.profile?.avatarPreset ?? null,
      },
      settings: u.settings ? presentSettings(u.settings) : null,
    };
  }

  async updateProfile(userId: string, patch: z.infer<typeof ProfilePatch>, client: ClientInfo) {
    await this.prisma.userProfile.update({ where: { userId }, data: patch });
    await this.audit.record({ actorUserId: userId, action: "user.profile.update", targetType: "user", targetId: userId, metadata: { fields: Object.keys(patch) }, client });
    return this.me(userId);
  }

  /** Whether a username could be claimed right now. Usernames are public payment identities, so this reveals nothing new. */
  async usernameAvailability(userId: string, username: string) {
    const refusal = usernameRefusal(username);
    if (refusal) return { username, available: false, reason: refusal };
    const owner = await this.prisma.userProfile.findUnique({ where: { username }, select: { userId: true } });
    if (!owner) return { username, available: true, reason: null };
    if (owner.userId === userId) return { username, available: true, reason: "current" as const };
    return { username, available: false, reason: "taken" as const };
  }

  async claimUsername(userId: string, username: string, client: ClientInfo) {
    const refusal = usernameRefusal(username);
    if (refusal === "invalid") throw unprocessable(ErrorCode.VALIDATION_FAILED, "Usernames are 3–20 characters: a–z, 0–9 and _");
    if (refusal === "reserved") throw conflict(ErrorCode.CONFLICT, "That username isn't available");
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
    private readonly identity: AccountIdentityService,
    private readonly avatars: AvatarService,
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

  @Get("username-availability")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Whether a @username can be claimed: reason is invalid, reserved, taken, current (already yours) or null" })
  usernameAvailability(@CurrentUser() user: AuthUser, @ZQuery(UsernameQuery) q: z.infer<typeof UsernameQuery>) {
    return this.users.usernameAvailability(user.id, q.username);
  }

  // ── Email change: code to the new address, notice to the old one ──────────

  @Post("email")
  @HttpCode(200)
  @UseGuards(RecentAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @ApiOperation({ summary: "Start an email change: sends a code to the new address. Needs a recent sign-in." })
  @ApiZBody(EmailChangeBody)
  requestEmailChange(@CurrentUser() user: AuthUser, @ZBody(EmailChangeBody) body: z.infer<typeof EmailChangeBody>, @Client() client: ClientInfo) {
    return this.identity.requestEmailChange(user, body, client);
  }

  @Post("email/verify")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @ApiOperation({ summary: "Confirm the new email with its code. Other sessions are signed out." })
  @ApiZBody(CodeBody)
  confirmEmailChange(@CurrentUser() user: AuthUser, @ZBody(CodeBody) body: z.infer<typeof CodeBody>, @Client() client: ClientInfo) {
    return this.identity.confirmEmailChange(user, body.code, client);
  }

  @Delete("email/pending")
  @HttpCode(200)
  @ApiOperation({ summary: "Cancel a pending email change" })
  cancelEmailChange(@CurrentUser() user: AuthUser) {
    return this.identity.cancelEmailChange(user.id);
  }

  // ── Phone: E.164 with a country, confirmed by SMS code ────────────────────

  @Get("phone/countries")
  @ApiOperation({ summary: "Countries and calling codes for the phone number field" })
  phoneCountries() {
    return this.identity.countries();
  }

  @Post("phone")
  @HttpCode(200)
  @UseGuards(RecentAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @ApiOperation({ summary: "Send a verification code to a phone number. 503 SMS_UNAVAILABLE when no SMS provider is configured. Needs a recent sign-in." })
  @ApiZBody(PhoneBody)
  requestPhone(@CurrentUser() user: AuthUser, @ZBody(PhoneBody) body: z.infer<typeof PhoneBody>, @Client() client: ClientInfo) {
    return this.identity.requestPhoneVerification(user, body, client);
  }

  @Post("phone/verify")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @ApiOperation({ summary: "Confirm the phone number with its code" })
  @ApiZBody(CodeBody)
  confirmPhone(@CurrentUser() user: AuthUser, @ZBody(CodeBody) body: z.infer<typeof CodeBody>, @Client() client: ClientInfo) {
    return this.identity.confirmPhone(user, body.code, client);
  }

  @Delete("phone")
  @HttpCode(200)
  @UseGuards(RecentAuthGuard)
  @ApiOperation({ summary: "Remove the phone number. Needs a recent sign-in." })
  removePhone(@CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    return this.identity.removePhone(user, client);
  }

  // ── Avatar: upload (validated and re-encoded), built-in, or none ─────────

  @Put("avatar")
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @ApiOperation({ summary: "Upload a profile picture: base64 JPEG, PNG or WebP up to 1 MB. Stored as a 512×512 WebP without metadata." })
  @ApiZBody(AvatarBody)
  uploadAvatar(@CurrentUser() user: AuthUser, @ZBody(AvatarBody) body: z.infer<typeof AvatarBody>, @Client() client: ClientInfo) {
    return this.avatars.upload(user.id, body, client);
  }

  @Put("avatar/preset")
  @ApiOperation({ summary: "Use a built-in avatar (removes an uploaded picture)" })
  @ApiZBody(PresetBody)
  avatarPreset(@CurrentUser() user: AuthUser, @ZBody(PresetBody) body: z.infer<typeof PresetBody>, @Client() client: ClientInfo) {
    return this.avatars.choosePreset(user.id, body.preset, client);
  }

  @Delete("avatar")
  @HttpCode(200)
  @ApiOperation({ summary: "Remove the profile picture or built-in avatar" })
  removeAvatar(@CurrentUser() user: AuthUser, @Client() client: ClientInfo) {
    return this.avatars.remove(user.id, client);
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

/** Profile pictures are public by unguessable id, like any avatar on a payment page; they hold only re-encoded pixels. */
@ApiTags("users")
@Controller("avatars")
class AvatarsController {
  constructor(private readonly avatars: AvatarService) {}

  @Get(":id")
  @Public()
  @ApiOperation({ summary: "A profile picture (image/webp). The URL changes whenever the picture does." })
  async get(@Param("id") id: string, @Res() res: Response) {
    const row = await this.avatars.get(id);
    res.setHeader("Content-Type", row.contentType);
    res.setHeader("Content-Length", String(row.bytes.length));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("ETag", `"${row.sha256}"`);
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Content-Disposition", "inline");
    res.status(200).end(Buffer.from(row.bytes));
  }
}

@Module({ imports: [AuthModule], controllers: [UsersController, AvatarsController], providers: [UsersService, AccountExportService, AccountIdentityService, AvatarService], exports: [UsersService] })
export class UsersModule {}
