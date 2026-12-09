import { randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { Request, Response, CookieOptions } from "express";
import { ENV, type Env } from "../../config/env.js";
import { hmac, randomToken, sha256 } from "../../common/crypto.js";
import { AppError, ErrorCode, unauthenticated } from "../../common/errors.js";
import { clientInfo, type AppRequest, type AuthUser, type ClientInfo } from "../../common/http.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import type { DevicePlatform } from "../../generated/prisma/enums.js";

/** Cookie names. `__Host-` (Secure, Path=/, no Domain) whenever cookies are Secure. */
export function cookieNames(env: Env) {
  const p = env.COOKIE_SECURE ? "__Host-" : "";
  return { session: `${p}pz_session`, csrf: `${p}pz_csrf`, device: `${p}pz_device` };
}

const LAST_SEEN_WRITE_INTERVAL_MS = 60_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const DEVICE_KEY_RE = /^[A-Za-z0-9_-]{32}$/;
/**
 * A rotated-out token presented within this window is a race (two requests from the same client
 * around a refresh), not theft: it is refused without revoking anything.
 */
export const ROTATION_GRACE_MS = 30_000;

/**
 * The native app opts in with `X-PAYZEN-Client: mobile`. It then receives the
 * session token in the response body (kept in iOS Keychain / Android Keystore)
 * and sends it as `Authorization: Bearer`, plus its own random device key in
 * `X-Device-Key`. No cookies are set for it: OS cookie jars are plain files the
 * app can't reliably wipe.
 */
export function isNativeClient(req: Request) {
  const v = req.headers["x-payzen-client"];
  return typeof v === "string" && v.toLowerCase() === "mobile";
}

function bearerToken(req: Request): string | null {
  const h = req.headers.authorization;
  if (typeof h !== "string") return null;
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m ? m[1]! : "";
}

/**
 * Opaque, server-side sessions.
 * - The browser holds a 256-bit random token in an HttpOnly, SameSite=Lax cookie.
 * - The database stores only SHA-256(token), so a DB read can't hijack sessions.
 * - Absolute expiry (SESSION_TTL_HOURS) + sliding idle expiry (SESSION_IDLE_MINUTES).
 * - Revocation is immediate: the row is checked on every request.
 * - CSRF token = HMAC(secret, "csrf:" + sessionId), exposed in a readable cookie and
 *   required back in the X-CSRF-Token header on unsafe requests (double submit, session-bound).
 */
@Injectable()
export class SessionService {
  readonly cookies: ReturnType<typeof cookieNames>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly securityEvents: SecurityEventsService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.cookies = cookieNames(env);
  }

  csrfFor(sessionId: string) {
    return hmac(this.env.SESSION_SECRET, `csrf:${sessionId}`);
  }

  private baseCookie(): CookieOptions {
    return { secure: this.env.COOKIE_SECURE, sameSite: "lax", path: "/" };
  }

  /**
   * New session. `authenticatedAt` is when the user last proved who they are: now for a sign-in,
   * the previous session's value for a rotation (rotating must not make a session "recently authenticated").
   */
  async create(userId: string, deviceId: string | null, client: ClientInfo, opts: { authenticatedAt?: Date | null; rotatedFrom?: { id: string; familyId: string | null }; expiresAt?: Date } = {}) {
    const token = randomToken(32);
    const now = Date.now();
    const id = randomUUID();
    const session = await this.prisma.userSession.create({
      data: {
        id,
        // A sign-in starts a family; rotations stay in it (sessions from before families existed start one).
        familyId: opts.rotatedFrom ? (opts.rotatedFrom.familyId ?? opts.rotatedFrom.id) : id,
        rotatedFromId: opts.rotatedFrom?.id ?? null,
        userId,
        deviceId,
        tokenHash: sha256(token),
        ipPrefix: client.ipPrefix,
        userAgent: client.userAgent,
        expiresAt: opts.expiresAt ?? new Date(now + this.env.SESSION_TTL_HOURS * 3_600_000),
        idleExpiresAt: new Date(now + this.env.SESSION_IDLE_MINUTES * 60_000),
        authenticatedAt: opts.authenticatedAt === undefined ? new Date(now) : opts.authenticatedAt,
      },
    });
    return { token, session };
  }

  /**
   * Hands a new session to the client: cookies for browsers, the token in the
   * response body for the native app (returned here, never logged).
   */
  issue(req: Request, res: Response, token: string, sessionId: string, expiresAt: Date): { token: string; expiresAt: Date } | null {
    if (isNativeClient(req)) return { token, expiresAt };
    this.writeCookies(res, token, sessionId, expiresAt);
    return null;
  }

  writeCookies(res: Response, token: string, sessionId: string, expiresAt: Date) {
    res.cookie(this.cookies.session, token, { ...this.baseCookie(), httpOnly: true, expires: expiresAt });
    res.cookie(this.cookies.csrf, this.csrfFor(sessionId), { ...this.baseCookie(), httpOnly: false, expires: expiresAt });
  }

  clearCookies(res: Response) {
    res.clearCookie(this.cookies.session, { ...this.baseCookie(), httpOnly: true });
    res.clearCookie(this.cookies.csrf, { ...this.baseCookie(), httpOnly: false });
  }

  /** Resolves the session cookie to an authenticated principal, or null. Throws on expired/revoked. */
  async authenticate(req: Request): Promise<AuthUser | null> {
    // A bearer token wins over any cookie: it can't be sent ambiently, so CSRF doesn't apply to it.
    const bearer = bearerToken(req);
    const authMethod = bearer !== null ? ("bearer" as const) : ("cookie" as const);
    const token = bearer ?? (req.cookies as Record<string, string> | undefined)?.[this.cookies.session];
    if (!token) {
      if (bearer === "") throw unauthenticated();
      return null;
    }
    if (!TOKEN_RE.test(token)) throw unauthenticated();
    const session = await this.prisma.userSession.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { select: { id: true, email: true, role: true, status: true } } },
    });
    if (session?.revokedAt && session.revokeReason === "rotated") await this.detectReuse(session, clientInfo(req as AppRequest));
    if (!session || session.revokedAt) throw unauthenticated(ErrorCode.SESSION_EXPIRED, "Your session has ended. Sign in again.");
    const now = new Date();
    if (session.expiresAt <= now || session.idleExpiresAt <= now)
      throw unauthenticated(ErrorCode.SESSION_EXPIRED, "Your session has expired. Sign in again.");
    if (session.user.status === "SUSPENDED" || session.user.status === "DEACTIVATED") {
      await this.revoke(session.id, "account_inactive");
      throw unauthenticated(ErrorCode.ACCOUNT_SUSPENDED, "This account is not active");
    }
    if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_WRITE_INTERVAL_MS) {
      const idle = new Date(Math.min(now.getTime() + this.env.SESSION_IDLE_MINUTES * 60_000, session.expiresAt.getTime()));
      await this.prisma.userSession.update({ where: { id: session.id }, data: { lastSeenAt: now, idleExpiresAt: idle } });
      if (session.deviceId) await this.prisma.device.update({ where: { id: session.deviceId }, data: { lastSeenAt: now } }).catch(() => undefined);
    }
    return { id: session.user.id, email: session.user.email, role: session.user.role, sessionId: session.id, deviceId: session.deviceId, authMethod };
  }

  /**
   * Refresh-token reuse detection. A token that was rotated out must never be used again: if it is,
   * after the grace period, either the old token was copied or the new one was taken by whoever
   * refreshed first. The legitimate client and the thief can't be told apart, so every live
   * session of that sign-in (the family) is revoked; both have to sign in again, and only the
   * real user can. Other sign-ins (other devices) are left alone.
   */
  private async detectReuse(session: { id: string; userId: string; familyId: string | null; revokedAt: Date | null }, client: ClientInfo) {
    if (!session.revokedAt || Date.now() - session.revokedAt.getTime() <= ROTATION_GRACE_MS) return;
    const familyId = session.familyId ?? session.id;
    const revoked = await this.prisma.userSession.updateMany({
      where: { userId: session.userId, OR: [{ familyId }, { id: familyId }], revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: "token_reuse" },
    });
    // Repeated replays of an already-handled token don't raise new alarms.
    if (revoked.count === 0) return;
    await this.securityEvents.record(session.userId, "SESSION_TOKEN_REUSED", { severity: "HIGH", client, metadata: { sessionsRevoked: revoked.count } });
    await this.notifications.notify(session.userId, {
      kind: "SECURITY",
      force: true,
      title: "Session signed out for your safety",
      body: "An old sign-in token for your account was used again, which can mean it was copied. We signed that session out. Sign in again, and change your password if you don't recognise this.",
    });
  }

  /**
   * Keeps at most MAX_SESSIONS_PER_USER live sessions after a new sign-in: the least recently
   * used ones beyond the limit are signed out. Rotations don't call this (they replace a session).
   */
  async enforceLimit(userId: string, keepSessionId: string) {
    const live = await this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() }, id: { not: keepSessionId } },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true },
    });
    const excess = live.slice(Math.max(0, this.env.MAX_SESSIONS_PER_USER - 1)).map((s) => s.id);
    if (!excess.length) return 0;
    const r = await this.prisma.userSession.updateMany({ where: { id: { in: excess }, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: "session_limit" } });
    return r.count;
  }

  /** True when the session's last sign-in or reauthentication is within REAUTH_WINDOW_MINUTES. */
  async isRecentlyAuthenticated(sessionId: string) {
    const s = await this.prisma.userSession.findUnique({ where: { id: sessionId }, select: { authenticatedAt: true } });
    return !!s?.authenticatedAt && Date.now() - s.authenticatedAt.getTime() <= this.env.REAUTH_WINDOW_MINUTES * 60_000;
  }

  async markReauthenticated(sessionId: string) {
    const at = new Date();
    await this.prisma.userSession.update({ where: { id: sessionId }, data: { authenticatedAt: at } });
    return { authenticatedAt: at, validUntil: new Date(at.getTime() + this.env.REAUTH_WINDOW_MINUTES * 60_000) };
  }

  /** Signing out on a phone also stops its push notifications. */
  async forgetPushTokens(deviceId: string | null) {
    if (deviceId) await this.prisma.pushToken.deleteMany({ where: { deviceId } });
  }

  /** Revokes a live session; false if it was already revoked (another request got there first). */
  async revoke(sessionId: string, reason: string) {
    const r = await this.prisma.userSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason } });
    return r.count === 1;
  }

  async revokeAll(userId: string, reason: string, exceptSessionId?: string) {
    const where = { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) };
    const signedOut = await this.prisma.userSession.findMany({ where, select: { deviceId: true } });
    const r = await this.prisma.userSession.updateMany({ where, data: { revokedAt: new Date(), revokeReason: reason } });
    // Phones that were signed out stop receiving push notifications (the current one keeps them).
    const keep = exceptSessionId ? (await this.prisma.userSession.findUnique({ where: { id: exceptSessionId }, select: { deviceId: true } }))?.deviceId : null;
    const devices = [...new Set(signedOut.map((s) => s.deviceId).filter((d): d is string => !!d && d !== keep))];
    if (devices.length) await this.prisma.pushToken.deleteMany({ where: { userId, deviceId: { in: devices } } });
    return r.count;
  }

  // ── Devices ──────────────────────────────────────────────────────────────

  /**
   * Reads (or mints) the long-lived random device cookie. Only its hash is stored.
   * The native app generates its own key, keeps it in secure storage and sends it in `X-Device-Key`.
   */
  deviceKey(req: Request, res: Response): string {
    if (isNativeClient(req)) {
      const key = req.headers["x-device-key"];
      if (typeof key !== "string" || !DEVICE_KEY_RE.test(key))
        throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.VALIDATION_FAILED, "The app must send a 32-character X-Device-Key");
      return key;
    }
    const existing = (req.cookies as Record<string, string> | undefined)?.[this.cookies.device];
    if (existing && /^[A-Za-z0-9_-]{32}$/.test(existing)) return existing;
    const key = randomToken(24);
    res.cookie(this.cookies.device, key, { ...this.baseCookie(), httpOnly: true, maxAge: 400 * 86_400_000 });
    return key;
  }

  /**
   * The id of this user's trusted device that made the request, if any. Reads the device key
   * without minting one, so it never sets a cookie or fails on a missing header.
   */
  async trustedDeviceId(req: Request, userId: string): Promise<string | null> {
    const key = isNativeClient(req) ? req.headers["x-device-key"] : (req.cookies as Record<string, string> | undefined)?.[this.cookies.device];
    if (typeof key !== "string" || !DEVICE_KEY_RE.test(key)) return null;
    const device = await this.prisma.device.findUnique({ where: { userId_deviceKeyHash: { userId, deviceKeyHash: sha256(key) } }, select: { id: true, trustedAt: true, removedAt: true } });
    return device?.trustedAt && !device.removedAt ? device.id : null;
  }

  async resolveDevice(userId: string, deviceKey: string, client: ClientInfo) {
    const deviceKeyHash = sha256(deviceKey);
    const existing = await this.prisma.device.findUnique({ where: { userId_deviceKeyHash: { userId, deviceKeyHash } } });
    if (existing && !existing.removedAt) {
      const device = await this.prisma.device.update({
        where: { id: existing.id },
        data: { lastSeenAt: new Date(), lastIpPrefix: client.ipPrefix, userAgent: client.userAgent },
      });
      return { device, isNew: false, deviceKeyHash };
    }
    const { name, platform } = describeUserAgent(client.userAgent);
    const device = existing
      ? await this.prisma.device.update({
          where: { id: existing.id },
          data: { removedAt: null, trustedAt: null, firstSeenAt: new Date(), lastSeenAt: new Date(), name, platform, userAgent: client.userAgent, lastIpPrefix: client.ipPrefix },
        })
      : await this.prisma.device.create({
          data: { userId, deviceKeyHash, name, platform, userAgent: client.userAgent, lastIpPrefix: client.ipPrefix },
        });
    return { device, isNew: true, deviceKeyHash };
  }
}

/** Coarse device naming from the User-Agent (display only, never used for security decisions). */
export function describeUserAgent(ua: string | null): { name: string; platform: DevicePlatform } {
  const s = ua ?? "";
  const platform: DevicePlatform = /iPhone|iPad|iOS/i.test(s)
    ? "IOS"
    : /Android/i.test(s)
      ? "ANDROID"
      : /Mac OS X|Macintosh/i.test(s)
        ? "MACOS"
        : /Windows/i.test(s)
          ? "WINDOWS"
          : /Linux/i.test(s)
            ? "LINUX"
            : s
              ? "WEB"
              : "UNKNOWN";
  // The native app sends "PAYZEN/<version> (<OS> <version>; <model>)".
  if (/^PAYZEN\//.test(s)) return { name: `PAYZEN app on ${{ IOS: "iOS", ANDROID: "Android" }[platform as "IOS" | "ANDROID"] ?? "mobile"}`, platform };
  const browser = /Edg\//.test(s) ? "Edge" : /Chrome\//.test(s) ? "Chrome" : /Firefox\//.test(s) ? "Firefox" : /Safari\//.test(s) ? "Safari" : "Browser";
  const os = { IOS: "iOS", ANDROID: "Android", MACOS: "macOS", WINDOWS: "Windows", LINUX: "Linux", WEB: "Web", UNKNOWN: "Unknown device" }[platform];
  return { name: platform === "UNKNOWN" ? os : `${browser} on ${os}`, platform };
}
