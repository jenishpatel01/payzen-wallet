import { createHmac } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { AppError, ErrorCode, conflict, unavailable, unprocessable } from "../../common/errors.js";
import type { ClientInfo } from "../../common/http.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { SecurityEventsService } from "../security/security-events.service.js";
import {
  BACKUP_CODE_COUNT,
  decodeMfaKey,
  decryptSecret,
  encryptSecret,
  newBackupCode,
  newTotpSecret,
  normaliseBackupCode,
  otpauthUri,
  verifyTotp,
} from "./totp.js";

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

export type SecondFactor = "totp" | "backup_code";

/**
 * Optional second factor: an authenticator app (TOTP) plus single-use backup codes.
 *
 * - The TOTP secret is stored encrypted (AES-256-GCM, MFA_ENCRYPTION_KEY, user id as AAD).
 * - Key rotation: with MFA_ENCRYPTION_KEY_PREVIOUS set, secrets under the old key are still read
 *   and re-encrypted under the new key on use (or all at once by `rewrapSecrets`); backup codes
 *   hashed under the old key keep working.
 * - A TOTP code is accepted once: its time step must be newer than the last one used.
 * - Backup codes are stored as HMAC-SHA256 under MFA_ENCRYPTION_KEY and marked used atomically.
 * - Five wrong codes in a row, in any flow, lock second-factor checks for 15 minutes.
 * - Codes and secrets are never logged or put in audit metadata.
 */
@Injectable()
export class MfaService {
  private readonly key: Buffer | null;
  private readonly previousKey: Buffer | null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly securityEvents: SecurityEventsService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) env: Env,
  ) {
    this.key = env.MFA_ENCRYPTION_KEY ? decodeMfaKey(env.MFA_ENCRYPTION_KEY) : null;
    this.previousKey = env.MFA_ENCRYPTION_KEY_PREVIOUS ? decodeMfaKey(env.MFA_ENCRYPTION_KEY_PREVIOUS) : null;
  }

  /** Decrypts a stored TOTP secret; one still under the previous key is re-encrypted under the current one. */
  private async openSecret(key: Buffer, userId: string, blob: string): Promise<string> {
    try {
      return decryptSecret(key, blob, userId);
    } catch (err) {
      if (!this.previousKey) throw err;
      const secret = decryptSecret(this.previousKey, blob, userId);
      await this.prisma.userMfa.updateMany({ where: { userId, totpSecretEnc: blob }, data: { totpSecretEnc: encryptSecret(key, secret, userId) } });
      return secret;
    }
  }

  /**
   * Re-encrypts every TOTP secret still under MFA_ENCRYPTION_KEY_PREVIOUS (`npm run mfa:rotate-key`).
   * Idempotent. Backup codes can't be re-hashed (only their hashes are stored), so the previous key
   * stays needed until the codes made before the rotation are used up or replaced.
   */
  async rewrapSecrets(): Promise<{ rewrapped: number; current: number; unreadable: number }> {
    const key = this.requireKey();
    const counts = { rewrapped: 0, current: 0, unreadable: 0 };
    for (const row of await this.prisma.userMfa.findMany({ select: { userId: true, totpSecretEnc: true } })) {
      try {
        decryptSecret(key, row.totpSecretEnc, row.userId);
        counts.current++;
        continue;
      } catch {
        // not under the current key
      }
      try {
        await this.openSecret(key, row.userId, row.totpSecretEnc);
        counts.rewrapped++;
      } catch {
        counts.unreadable++;
      }
    }
    return counts;
  }

  get available() {
    return this.key !== null;
  }

  private requireKey(): Buffer {
    if (!this.key) throw unavailable(ErrorCode.MFA_UNAVAILABLE, "Two-step verification isn't available on this server right now.");
    return this.key;
  }

  private backupHash(key: Buffer, normalised: string) {
    return createHmac("sha256", key).update(`backup-code:${normalised}`).digest("base64url");
  }

  async isEnabled(userId: string) {
    const mfa = await this.prisma.userMfa.findUnique({ where: { userId }, select: { enabledAt: true } });
    return !!mfa?.enabledAt;
  }

  async status(userId: string) {
    const [mfa, remaining] = await Promise.all([
      this.prisma.userMfa.findUnique({ where: { userId } }),
      this.prisma.mfaBackupCode.count({ where: { userId, usedAt: null } }),
    ]);
    return {
      available: this.available,
      enabled: !!mfa?.enabledAt,
      enabledAt: mfa?.enabledAt ?? null,
      backupCodesRemaining: mfa?.enabledAt ? remaining : 0,
    };
  }

  /** Step 1: a new secret for the authenticator app. Replaces any unfinished setup. */
  async beginEnrollment(userId: string, email: string) {
    const key = this.requireKey();
    const existing = await this.prisma.userMfa.findUnique({ where: { userId } });
    if (existing?.enabledAt) throw conflict(ErrorCode.CONFLICT, "Two-step verification is already on. Turn it off first to set up a new authenticator.");
    const secret = newTotpSecret();
    const totpSecretEnc = encryptSecret(key, secret, userId);
    await this.prisma.userMfa.upsert({
      where: { userId },
      create: { userId, totpSecretEnc },
      update: { totpSecretEnc, enabledAt: null, lastUsedStep: null, failedAttempts: 0, lockedUntil: null },
    });
    return { secret, otpauthUri: otpauthUri(secret, email) };
  }

  /** Step 2: the first code from the app proves it was set up. Returns the backup codes (shown once). */
  async confirmEnrollment(userId: string, code: string, client?: ClientInfo) {
    const key = this.requireKey();
    const mfa = await this.prisma.userMfa.findUnique({ where: { userId } });
    if (!mfa || mfa.enabledAt) throw unprocessable(ErrorCode.INVALID_CODE, "Start two-step verification setup again.");
    this.assertNotLocked(mfa.lockedUntil);
    const step = verifyTotp(await this.openSecret(key, userId, mfa.totpSecretEnc), code, Date.now());
    if (step === null) {
      await this.recordFailure(userId, client);
      throw unprocessable(ErrorCode.INVALID_CODE, "That code didn't match. Check the time on your phone and try the newest code.");
    }
    const done = await this.prisma.userMfa.updateMany({
      where: { userId, enabledAt: null },
      data: { enabledAt: new Date(), lastUsedStep: step, failedAttempts: 0, lockedUntil: null },
    });
    if (done.count === 0) throw unprocessable(ErrorCode.INVALID_CODE, "Start two-step verification setup again.");
    return this.replaceBackupCodes(userId);
  }

  /**
   * Checks and consumes a second factor: a 6-digit TOTP code or a backup code.
   * Returns which one matched, or throws INVALID_CODE / MFA_LOCKED. Requires MFA to be enabled.
   */
  async verify(userId: string, code: string, client?: ClientInfo): Promise<SecondFactor> {
    const key = this.requireKey();
    const mfa = await this.prisma.userMfa.findUnique({ where: { userId } });
    if (!mfa?.enabledAt) throw unprocessable(ErrorCode.INVALID_CODE, "Two-step verification isn't on for this account.");
    this.assertNotLocked(mfa.lockedUntil);
    const invalid = () => unprocessable(ErrorCode.INVALID_CODE, "That code is incorrect or was already used");

    const trimmed = code.trim();
    if (/^\d{6}$/.test(trimmed)) {
      const step = verifyTotp(await this.openSecret(key, userId, mfa.totpSecretEnc), trimmed, Date.now());
      // Conditional update: a step at or below the last used one is a replay, also under concurrency.
      const accepted =
        step !== null &&
        (
          await this.prisma.userMfa.updateMany({
            where: { userId, enabledAt: { not: null }, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
            data: { lastUsedStep: step, failedAttempts: 0, lockedUntil: null },
          })
        ).count === 1;
      if (!accepted) {
        await this.recordFailure(userId, client);
        throw invalid();
      }
      return "totp";
    }

    const normalised = normaliseBackupCode(trimmed);
    const used =
      normalised !== null &&
      (
        await this.prisma.mfaBackupCode.updateMany({
          where: { userId, codeHash: { in: [key, this.previousKey].filter((k) => k !== null).map((k) => this.backupHash(k, normalised)) }, usedAt: null },
          data: { usedAt: new Date() },
        })
      ).count === 1;
    if (!used) {
      await this.recordFailure(userId, client);
      throw invalid();
    }
    await this.prisma.userMfa.update({ where: { userId }, data: { failedAttempts: 0, lockedUntil: null } });
    return "backup_code";
  }

  async remainingBackupCodes(userId: string) {
    return this.prisma.mfaBackupCode.count({ where: { userId, usedAt: null } });
  }

  /** New set of backup codes; every previous code stops working. */
  async replaceBackupCodes(userId: string): Promise<string[]> {
    const key = this.requireKey();
    const codes = Array.from({ length: BACKUP_CODE_COUNT }, newBackupCode);
    await this.prisma.$transaction([
      this.prisma.mfaBackupCode.deleteMany({ where: { userId } }),
      this.prisma.mfaBackupCode.createMany({
        data: codes.map((c) => ({ userId, codeHash: this.backupHash(key, normaliseBackupCode(c)!) })),
      }),
    ]);
    return codes;
  }

  async disable(userId: string) {
    await this.prisma.$transaction([
      this.prisma.mfaBackupCode.deleteMany({ where: { userId } }),
      this.prisma.userMfa.deleteMany({ where: { userId } }),
    ]);
  }

  private assertNotLocked(lockedUntil: Date | null) {
    if (lockedUntil && lockedUntil.getTime() > Date.now())
      throw new AppError(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.MFA_LOCKED, `Too many wrong codes. Try again in ${LOCK_MINUTES} minutes.`);
  }

  /** Counts a wrong code; the fifth in a row locks second-factor checks and tells the user. */
  private async recordFailure(userId: string, client?: ClientInfo) {
    const row = await this.prisma.userMfa.update({ where: { userId }, data: { failedAttempts: { increment: 1 } } });
    if (row.failedAttempts < MAX_FAILURES) {
      await this.securityEvents.record(userId, "MFA_FAILED", { severity: "LOW", client });
      return;
    }
    // Only the request that reaches the limit locks (conditional on the count it saw).
    const locked = await this.prisma.userMfa.updateMany({
      where: { userId, failedAttempts: row.failedAttempts },
      data: { failedAttempts: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
    });
    if (locked.count === 0) return;
    await this.securityEvents.record(userId, "MFA_LOCKED", { severity: "HIGH", client });
    await this.notifications.notify(userId, {
      kind: "SECURITY",
      force: true,
      title: "Two-step verification paused",
      body: `Several wrong codes were entered for your account. Code checks are paused for ${LOCK_MINUTES} minutes. If this wasn't you, change your password.`,
    });
  }
}
