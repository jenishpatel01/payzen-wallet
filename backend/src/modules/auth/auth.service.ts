import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { Request, Response } from "express";
import { ENV, type Env } from "../../config/env.js";
import { AppError, ErrorCode, unauthenticated } from "../../common/errors.js";
import type { AuthUser, ClientInfo } from "../../common/http.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { AuditService } from "../../infra/audit.service.js";
import { BackgroundTasks } from "../../infra/background-tasks.service.js";
import { MailService } from "../mail/mail.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import { ChallengeLimitError, ChallengeService } from "./challenge.service.js";
import { MfaService } from "./mfa.service.js";
import { PasswordService } from "./password.service.js";
import { SessionService } from "./session.service.js";

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

/** Same response for wrong email, wrong password and a temporarily locked account. */
const invalidCredentials = () =>
  new AppError(
    HttpStatus.UNAUTHORIZED,
    ErrorCode.INVALID_CREDENTIALS,
    "Those details didn't match. After several failed attempts, sign-in pauses for 15 minutes.",
  );

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

export type LoginResult =
  | { status: "AUTHENTICATED"; user: { id: string; email: string }; session?: { token: string; expiresAt: Date } }
  | { status: "OTP_REQUIRED"; challengeId: string; expiresAt: Date }
  /** Password accepted; the account's authenticator code or a backup code is still needed (POST /auth/login/mfa). */
  | { status: "MFA_REQUIRED"; challengeId: string; expiresAt: Date; methods: ["totp", "backup_code"] };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly challenges: ChallengeService,
    private readonly mfa: MfaService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly securityEvents: SecurityEventsService,
    private readonly audit: AuditService,
    private readonly background: BackgroundTasks,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ── Registration & email verification ────────────────────────────────────

  /**
   * Always answers the same way whether or not the email is registered.
   * A new address gets a verification code; an existing one gets a
   * "someone tried to sign up with your email" notice instead.
   */
  async register(input: { email: string; password: string; displayName: string }, client: ClientInfo) {
    const email = normaliseEmail(input.email);
    this.passwords.assertStrong(input.password, { email });
    const existing = await this.prisma.user.findUnique({ where: { email } });

    if (existing) {
      // Spend the same Argon2id hash as a new registration, so response time doesn't reveal that
      // the email is registered (P7-03). The result is discarded.
      await this.passwords.hash(input.password);
      await this.mail.send({
        to: email,
        template: "signup-existing",
        subject: "Sign-up attempt on PAYZEN",
        text: `Someone tried to create a PAYZEN account with this email. If it was you, sign in or reset your password at ${this.env.APP_BASE_URL}/forgot-password. If not, you can ignore this message.`,
      });
      return { accepted: true };
    }

    const passwordHash = await this.passwords.hash(input.password);
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        passwordChangedAt: new Date(),
        profile: { create: { displayName: input.displayName.trim() } },
        settings: { create: {} },
      },
    });
    await this.sendVerification(user.id, email);
    await this.securityEvents.record(user.id, "REGISTERED", { client });
    await this.audit.record({ actorUserId: user.id, action: "auth.register", targetType: "user", targetId: user.id, client });
    return { accepted: true };
  }

  private async sendVerification(userId: string, email: string) {
    const { secret } = await this.challenges.issue(userId, "EMAIL_VERIFICATION", { kind: "code" });
    await this.mail.send({
      to: email,
      template: "verify-email",
      subject: "Your PAYZEN verification code",
      text: `Your PAYZEN verification code is ${secret}. It expires in 30 minutes. PAYZEN will never ask for your recovery phrase.`,
      vars: { code: secret },
    });
  }

  async resendVerification(emailInput: string) {
    const email = normaliseEmail(emailInput);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.emailVerifiedAt && !user.deletedAt) {
      // After the response, so a registered email answers as fast as an unknown one (P7-03).
      // Same answer when the per-account cap is reached, so it can't reveal registration either.
      const userId = user.id;
      this.background.run(
        "resend-verification",
        async () => {
          try {
            await this.sendVerification(userId, email);
          } catch (err) {
            if (!(err instanceof ChallengeLimitError)) throw err;
            await this.securityEvents.record(userId, "CHALLENGE_LIMIT_REACHED", { severity: "MEDIUM", metadata: { purpose: "EMAIL_VERIFICATION" } });
          }
        },
        `verify:${userId}`,
      );
    }
    return { accepted: true };
  }

  async verifyEmail(input: { email: string; code: string }, req: Request, res: Response, client: ClientInfo) {
    const email = normaliseEmail(input.email);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.INVALID_CODE, "That code is incorrect or has expired");
    await this.challenges.consumeCode({ userId: user.id, purpose: "EMAIL_VERIFICATION" }, input.code);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: user.emailVerifiedAt ?? new Date(), status: user.status === "PENDING_VERIFICATION" ? "ACTIVE" : user.status },
    });
    await this.securityEvents.record(user.id, "EMAIL_VERIFIED", { client });
    // Proving the inbox on this device also counts as the new-device check.
    const { device } = await this.sessions.resolveDevice(user.id, this.sessions.deviceKey(req, res), client);
    await this.prisma.device.update({ where: { id: device.id }, data: { trustedAt: device.trustedAt ?? new Date() } });
    return this.startSession(user.id, user.email, device.id, req, res, client);
  }

  // ── Login ────────────────────────────────────────────────────────────────

  async login(input: { email: string; password: string }, req: Request, res: Response, client: ClientInfo): Promise<LoginResult> {
    const email = normaliseEmail(input.email);
    const user = await this.prisma.user.findUnique({ where: { email } });

    // Unknown email: spend the same time on a dummy hash, then fail identically.
    if (!user || user.deletedAt) {
      await this.passwords.verify(null, input.password);
      throw invalidCredentials();
    }
    // The pause after repeated wrong passwords is per account, so anyone who knows the email could
    // keep the owner out. A device the owner has already trusted still gets in (P7-10), with its
    // own limit on wrong passwords so it can't be used to keep guessing either.
    const trustedDeviceId = await this.sessions.trustedDeviceId(req, user.id);
    const locked = !!user.lockedUntil && user.lockedUntil > new Date();
    const bypassLock = locked && !!trustedDeviceId && !(await this.deviceLocked(user.id, trustedDeviceId));
    if (locked && !bypassLock) {
      await this.passwords.verify(null, input.password);
      await this.securityEvents.record(user.id, "LOGIN_FAILED", { severity: "MEDIUM", client, metadata: { reason: "locked" } });
      throw invalidCredentials();
    }

    const ok = await this.passwords.verify(user.passwordHash, input.password);
    if (!ok) {
      await this.recordFailedLogin(user.id, user.email, user.failedLoginCount + 1, client, trustedDeviceId);
      throw invalidCredentials();
    }

    // Correct password from here on, so account-state errors don't leak registration.
    if (user.status === "SUSPENDED" || user.status === "DEACTIVATED")
      throw new AppError(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_SUSPENDED, "This account is not active. Contact support.");
    if (!user.emailVerifiedAt) {
      await this.sendVerification(user.id, user.email);
      throw new AppError(HttpStatus.FORBIDDEN, ErrorCode.EMAIL_NOT_VERIFIED, "Verify your email first. We've sent you a new code.");
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        // Signing in past the lock leaves it in place for everyone else.
        ...(bypassLock ? {} : { failedLoginCount: 0, lockedUntil: null }),
        ...(this.passwords.needsRehash(user.passwordHash) ? { passwordHash: await this.passwords.hash(input.password) } : {}),
      },
    });

    const { device, isNew, deviceKeyHash } = await this.sessions.resolveDevice(user.id, this.sessions.deviceKey(req, res), client);
    // With two-step verification on, the authenticator code is required on every sign-in and
    // replaces the emailed new-device code (a stronger factor than the mailbox).
    if (await this.mfa.isEnabled(user.id)) {
      const challenge = await this.challenges.issue(user.id, "MFA_LOGIN", { kind: "token", deviceKeyHash });
      if (isNew) await this.securityEvents.record(user.id, "LOGIN_NEW_DEVICE", { severity: "LOW", client, metadata: { device: device.name } });
      return { status: "MFA_REQUIRED", challengeId: challenge.id, expiresAt: challenge.expiresAt, methods: ["totp", "backup_code"] };
    }
    if (this.env.LOGIN_OTP_NEW_DEVICE && !device.trustedAt) {
      const challenge = await this.challenges.issue(user.id, "LOGIN_OTP", { kind: "code", deviceKeyHash });
      await this.mail.send({
        to: user.email,
        template: "login-otp",
        subject: "Your PAYZEN sign-in code",
        text: `Use ${challenge.secret} to finish signing in on ${device.name}. It expires in 10 minutes. If this wasn't you, change your password now.`,
        vars: { code: challenge.secret },
      });
      if (isNew) await this.securityEvents.record(user.id, "LOGIN_NEW_DEVICE", { severity: "LOW", client, metadata: { device: device.name } });
      return { status: "OTP_REQUIRED", challengeId: challenge.id, expiresAt: challenge.expiresAt };
    }

    return this.startSession(user.id, user.email, device.id, req, res, client);
  }

  async verifyLoginOtp(input: { challengeId: string; code: string }, req: Request, res: Response, client: ClientInfo) {
    const pending = await this.prisma.authChallenge.findUnique({ where: { id: input.challengeId }, include: { user: true } });
    if (!pending || pending.purpose !== "LOGIN_OTP")
      throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.INVALID_CODE, "That code is incorrect or has expired");
    try {
      await this.challenges.consumeCode({ userId: pending.userId, purpose: "LOGIN_OTP", challengeId: pending.id }, input.code);
    } catch (err) {
      await this.securityEvents.record(pending.userId, "LOGIN_OTP_FAILED", { severity: "LOW", client });
      throw err;
    }
    // The code is bound to the device that started the login.
    const deviceKey = this.sessions.deviceKey(req, res);
    const { device, deviceKeyHash } = await this.sessions.resolveDevice(pending.userId, deviceKey, client);
    if (pending.deviceKeyHash && pending.deviceKeyHash !== deviceKeyHash)
      throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.INVALID_CODE, "Finish signing in on the device where you started");
    await this.prisma.device.update({ where: { id: device.id }, data: { trustedAt: new Date() } });
    await this.notifications.notify(pending.userId, {
      kind: "SECURITY",
      force: true,
      title: "New sign-in",
      body: `Your account was signed in on ${device.name}. If this wasn't you, change your password and remove the device.`,
    });
    return this.startSession(pending.userId, pending.user.email, device.id, req, res, client);
  }

  /** Second step of a sign-in for accounts with two-step verification. */
  async verifyLoginMfa(input: { challengeId: string; code: string }, req: Request, res: Response, client: ClientInfo) {
    const pending = await this.challenges.attempt(input.challengeId, "MFA_LOGIN");
    // The challenge is bound to the device that entered the password.
    const { device, deviceKeyHash } = await this.sessions.resolveDevice(pending.userId, this.sessions.deviceKey(req, res), client);
    if (pending.deviceKeyHash && pending.deviceKeyHash !== deviceKeyHash)
      throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.INVALID_CODE, "Finish signing in on the device where you started");
    const method = await this.mfa.verify(pending.userId, input.code, client);
    if (!(await this.challenges.markConsumed(pending.id)))
      throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.INVALID_CODE, "That code is incorrect or has expired");
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: pending.userId } });
    if (user.deletedAt || user.status === "SUSPENDED" || user.status === "DEACTIVATED")
      throw new AppError(HttpStatus.FORBIDDEN, ErrorCode.ACCOUNT_SUSPENDED, "This account is not active. Contact support.");
    const wasTrusted = !!device.trustedAt;
    await this.prisma.device.update({ where: { id: device.id }, data: { trustedAt: device.trustedAt ?? new Date() } });
    if (method === "backup_code") await this.backupCodeUsed(user.id, client);
    if (!wasTrusted)
      await this.notifications.notify(user.id, {
        kind: "SECURITY",
        force: true,
        title: "New sign-in",
        body: `Your account was signed in on ${device.name}. If this wasn't you, change your password and remove the device.`,
      });
    return this.startSession(user.id, user.email, device.id, req, res, client);
  }

  /** A backup code is a recovery path: always worth telling the user, with how many are left. */
  async backupCodeUsed(userId: string, client: ClientInfo) {
    const left = await this.mfa.remainingBackupCodes(userId);
    await this.securityEvents.record(userId, "MFA_BACKUP_CODE_USED", { severity: "MEDIUM", client, metadata: { remaining: left } });
    await this.notifications.notify(userId, {
      kind: "SECURITY",
      force: true,
      title: "Backup code used",
      body: `A backup code was used for your account. ${left} left. If this wasn't you, change your password and turn two-step verification off and on again.`,
    });
  }

  /**
   * Confirms the signed-in user again (password, plus the second factor when on) before a
   * sensitive action. Wrong passwords count toward the sign-in lockout.
   */
  async reauthenticate(user: AuthUser, input: { password: string; code?: string }, client: ClientInfo) {
    await this.confirmPassword(user.id, input.password, client, {
      onWrong: async () => {
        await this.securityEvents.record(user.id, "REAUTHENTICATION_FAILED", { severity: "LOW", client });
        return invalidCredentials();
      },
    });
    if (await this.mfa.isEnabled(user.id)) {
      if (!input.code) throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.MFA_REQUIRED, "Enter the code from your authenticator app or a backup code.");
      const method = await this.mfa.verify(user.id, input.code, client);
      if (method === "backup_code") await this.backupCodeUsed(user.id, client);
    }
    const r = await this.sessions.markReauthenticated(user.sessionId);
    await this.securityEvents.record(user.id, "REAUTHENTICATED", { client });
    return { reauthenticated: true, ...r };
  }

  /**
   * Checks the password of a signed-in user before an account action (reauthentication, password
   * change, deactivation). It shares the sign-in lockout: a locked account is refused even with the
   * right password, and every wrong password counts toward the lock, so these endpoints can't be used
   * to keep guessing once sign-in has paused (Phase 7 finding P7-01). `onWrong` gives each caller its
   * own error (sign-in style 401, or 422 where a 401 would end the client's session).
   */
  async confirmPassword(userId: string, password: string, client: ClientInfo, opts: { onWrong?: () => AppError | Promise<AppError> } = {}) {
    const wrong = async () => (opts.onWrong ? await opts.onWrong() : invalidCredentials());
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (row.lockedUntil && row.lockedUntil > new Date()) {
      // Same work and the same answer as a wrong password, so the lock isn't an oracle either.
      await this.passwords.verify(null, password);
      throw await wrong();
    }
    if (!(await this.passwords.verify(row.passwordHash, password))) {
      await this.recordFailedLogin(userId, row.email, row.failedLoginCount + 1, client);
      throw await wrong();
    }
    if (row.failedLoginCount) await this.prisma.user.update({ where: { id: userId }, data: { failedLoginCount: 0 } });
    return row;
  }

  /** A trusted device that has itself given MAX_FAILED_LOGINS wrong passwords within LOCK_MINUTES. */
  private async deviceLocked(userId: string, deviceId: string) {
    const failures = await this.prisma.securityEvent.count({
      where: {
        userId,
        type: { in: ["LOGIN_FAILED", "ACCOUNT_LOCKED"] },
        createdAt: { gt: new Date(Date.now() - LOCK_MINUTES * 60_000) },
        metadata: { path: ["deviceId"], equals: deviceId },
      },
    });
    return failures >= MAX_FAILED_LOGINS;
  }

  private async recordFailedLogin(userId: string, email: string, count: number, client: ClientInfo, deviceId?: string | null) {
    const lock = count >= MAX_FAILED_LOGINS;
    await this.prisma.user.update({
      where: { id: userId },
      data: lock ? { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLoginCount: count },
    });
    await this.securityEvents.record(userId, lock ? "ACCOUNT_LOCKED" : "LOGIN_FAILED", { severity: lock ? "HIGH" : "LOW", client, ...(deviceId ? { metadata: { deviceId } } : {}) });
    if (lock) {
      await this.notifications.notify(userId, {
        kind: "SECURITY",
        force: true,
        title: "Sign-in paused",
        body: `We paused sign-in for ${LOCK_MINUTES} minutes after several wrong passwords.`,
      });
      await this.mail.send({
        to: email,
        template: "account-locked",
        subject: "PAYZEN sign-in paused",
        text: `We paused sign-in to your PAYZEN account for ${LOCK_MINUTES} minutes after ${MAX_FAILED_LOGINS} wrong passwords. If this wasn't you, reset your password at ${this.env.APP_BASE_URL}/forgot-password.`,
      });
    }
  }

  private async startSession(userId: string, email: string, deviceId: string, req: Request, res: Response, client: ClientInfo) {
    const newNetwork = await this.isNewNetwork(userId, client);
    const { token, session } = await this.sessions.create(userId, deviceId, client);
    const issued = this.sessions.issue(req, res, token, session.id, session.expiresAt);
    await this.prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    await this.securityEvents.record(userId, "LOGIN_SUCCESS", { client });
    if (newNetwork)
      await this.securityEvents.record(userId, "LOGIN_NEW_NETWORK", { severity: "LOW", client, metadata: { network: client.ipPrefix, basis: "heuristic" } });
    const evicted = await this.sessions.enforceLimit(userId, session.id);
    if (evicted) await this.securityEvents.record(userId, "SESSION_LIMIT_REACHED", { client, metadata: { sessionsSignedOut: evicted, limit: this.env.MAX_SESSIONS_PER_USER } });
    await this.audit.record({ actorUserId: userId, action: "auth.session.create", targetType: "session", targetId: session.id, client });
    return { status: "AUTHENTICATED" as const, user: { id: userId, email }, ...(issued ? { session: issued } : {}) };
  }

  /**
   * A sign-in from a network (truncated IP: /24 or /48) this account hasn't used in 90 days. A signal
   * for the user's security history, never a reason to block: networks change for ordinary reasons.
   */
  private async isNewNetwork(userId: string, client: ClientInfo) {
    if (!client.ipPrefix) return false;
    const since = new Date(Date.now() - 90 * 86_400_000);
    const [any, same] = await Promise.all([
      this.prisma.userSession.count({ where: { userId, createdAt: { gt: since } } }),
      this.prisma.userSession.count({ where: { userId, createdAt: { gt: since }, ipPrefix: client.ipPrefix } }),
    ]);
    return any > 0 && same === 0;
  }

  // ── Session lifecycle ────────────────────────────────────────────────────

  async logout(user: AuthUser, res: Response, client: ClientInfo, everywhere = false) {
    if (everywhere) {
      const count = await this.sessions.revokeAll(user.id, "logout_all");
      await this.securityEvents.record(user.id, "ALL_SESSIONS_REVOKED", { client, metadata: { count } });
    } else {
      await this.sessions.revoke(user.sessionId, "logout");
      await this.sessions.forgetPushTokens(user.deviceId);
      await this.securityEvents.record(user.id, "LOGOUT", { client });
    }
    this.sessions.clearCookies(res);
    return { signedOut: true };
  }

  /** Rotates the session token (call after privilege changes or periodically). */
  async refresh(user: AuthUser, req: Request, res: Response, client: ClientInfo) {
    const current = await this.prisma.userSession.findUnique({ where: { id: user.sessionId } });
    if (!current) throw unauthenticated();
    // Retire the old token first, atomically: of two refreshes racing with the same token only one
    // wins, so one sign-in can't fork into two live sessions (P7-02). The loser is told its session
    // ended, exactly like a token used just after rotation.
    if (!(await this.sessions.revoke(current.id, "rotated")))
      throw unauthenticated(ErrorCode.SESSION_EXPIRED, "Your session has ended. Sign in again.");
    const { token, session } = await this.sessions.create(user.id, current.deviceId, client, {
      authenticatedAt: current.authenticatedAt,
      rotatedFrom: { id: current.id, familyId: current.familyId },
      // The new session keeps the original absolute expiry: rotation can't extend a session forever.
      expiresAt: current.expiresAt,
    });
    const issued = this.sessions.issue(req, res, token, session.id, current.expiresAt);
    return { rotated: true, expiresAt: current.expiresAt, ...(issued ? { session: issued } : {}) };
  }

  // ── Passwords ────────────────────────────────────────────────────────────

  async forgotPassword(emailInput: string, client: ClientInfo) {
    const email = normaliseEmail(emailInput);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && !user.deletedAt) {
      // Issue and send after the response, so a registered email answers as fast as an unknown
      // one (P7-03). The answer is the same either way, also when the per-account cap is reached.
      const userId = user.id;
      this.background.run("password-reset", () => this.sendPasswordReset(userId, email, client), `reset:${userId}`);
    }
    return { accepted: true };
  }

  private async sendPasswordReset(userId: string, email: string, client: ClientInfo) {
    let secret: string;
    try {
      ({ secret } = await this.challenges.issue(userId, "PASSWORD_RESET", { kind: "token" }));
    } catch (err) {
      if (!(err instanceof ChallengeLimitError)) throw err;
      await this.securityEvents.record(userId, "CHALLENGE_LIMIT_REACHED", { severity: "MEDIUM", client, metadata: { purpose: "PASSWORD_RESET" } });
      return;
    }
    await this.mail.send({
      to: email,
      template: "password-reset",
      subject: "Reset your PAYZEN password",
      text: `Reset your password: ${this.env.APP_BASE_URL}/reset-password?token=${secret}\nThe link expires in 30 minutes. Resetting your password does not affect your wallets: PAYZEN never has your recovery phrase.`,
      vars: { token: secret },
    });
    await this.securityEvents.record(userId, "PASSWORD_RESET_REQUESTED", { client });
  }

  /**
   * The emailed link alone is enough unless two-step verification is on: then the authenticator
   * or a backup code is required too, so a mailbox compromise can't take the account over.
   * The link is checked and the second factor verified before the link is used up.
   */
  async resetPassword(input: { token: string; password: string; code?: string }, client: ClientInfo) {
    const pending = await this.challenges.peekToken("PASSWORD_RESET", input.token);
    if (!pending) throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.INVALID_CODE, "This link is invalid or has expired");
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: pending.userId } });
    this.passwords.assertStrong(input.password, { email: user.email });
    let usedBackupCode = false;
    if (await this.mfa.isEnabled(user.id)) {
      if (!input.code)
        throw new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.MFA_REQUIRED, "This account uses two-step verification. Enter a code from your authenticator app or a backup code.");
      usedBackupCode = (await this.mfa.verify(user.id, input.code, client)) === "backup_code";
    }
    await this.challenges.consumeToken("PASSWORD_RESET", input.token);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await this.passwords.hash(input.password),
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
        // Reaching the inbox proves the email, so an unverified account becomes verified.
        emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        status: user.status === "PENDING_VERIFICATION" ? "ACTIVE" : user.status,
      },
    });
    const revoked = await this.sessions.revokeAll(user.id, "password_reset");
    if (usedBackupCode) await this.backupCodeUsed(user.id, client);
    await this.securityEvents.record(user.id, "PASSWORD_RESET", { severity: "MEDIUM", client, metadata: { sessionsRevoked: revoked } });
    await this.notifications.notify(user.id, { kind: "SECURITY", force: true, title: "Password reset", body: "Your password was reset and every session was signed out." });
    await this.audit.record({ actorUserId: user.id, action: "auth.password.reset", targetType: "user", targetId: user.id, client });
    return { reset: true };
  }

  async changePassword(user: AuthUser, input: { currentPassword: string; newPassword: string }, client: ClientInfo) {
    // 422, not 401: the user is signed in, and a 401 would make the clients end the session.
    const row = await this.confirmPassword(user.id, input.currentPassword, client, {
      onWrong: () => new AppError(HttpStatus.UNPROCESSABLE_ENTITY, ErrorCode.INVALID_CREDENTIALS, "Your current password is incorrect"),
    });
    this.passwords.assertStrong(input.newPassword, { email: row.email });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await this.passwords.hash(input.newPassword), passwordChangedAt: new Date() },
    });
    const revoked = await this.sessions.revokeAll(user.id, "password_changed", user.sessionId);
    await this.securityEvents.record(user.id, "PASSWORD_CHANGED", { severity: "MEDIUM", client, metadata: { otherSessionsRevoked: revoked } });
    await this.notifications.notify(user.id, { kind: "SECURITY", force: true, title: "Password changed", body: "Your password was changed. Other sessions were signed out." });
    await this.audit.record({ actorUserId: user.id, action: "auth.password.change", targetType: "user", targetId: user.id, client });
    return { changed: true, otherSessionsRevoked: revoked };
  }
}
