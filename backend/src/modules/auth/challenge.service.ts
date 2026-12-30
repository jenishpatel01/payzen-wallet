import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { hmac, numericCode, randomToken, safeEqual } from "../../common/crypto.js";
import { AppError, ErrorCode, unprocessable } from "../../common/errors.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { ChallengePurpose } from "../../generated/prisma/enums.js";

const TTL_MINUTES: Record<ChallengePurpose, number> = {
  EMAIL_VERIFICATION: 30,
  PASSWORD_RESET: 30,
  LOGIN_OTP: 10,
  MFA_LOGIN: 5,
  EMAIL_CHANGE: 30,
  PHONE_VERIFICATION: 10,
};

/**
 * Most challenges one account may be issued per purpose in an hour, whichever IP asks.
 * Per-IP throttles alone let someone with many addresses flood one inbox.
 */
const HOURLY_LIMIT: Record<ChallengePurpose, number> = {
  EMAIL_VERIFICATION: 6,
  PASSWORD_RESET: 6,
  LOGIN_OTP: 10,
  MFA_LOGIN: 20,
  // Each one sends a message to an address or number the account doesn't own yet.
  EMAIL_CHANGE: 5,
  PHONE_VERIFICATION: 5,
};

export class ChallengeLimitError extends AppError {
  constructor() {
    super(HttpStatus.TOO_MANY_REQUESTS, ErrorCode.RATE_LIMITED, "Too many codes were requested for this account. Try again in an hour.");
  }
}

/**
 * One-time codes and tokens. Only a keyed hash (HMAC-SHA256 with
 * SESSION_SECRET) is stored, so a database leak doesn't reveal live codes.
 * Issuing a new challenge invalidates the previous one for that purpose.
 * Codes allow 5 attempts, counted atomically.
 */
@Injectable()
export class ChallengeService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private digest(purpose: ChallengePurpose, secret: string) {
    return hmac(this.env.SESSION_SECRET, `${purpose}:${secret}`);
  }

  async issue(userId: string, purpose: ChallengePurpose, opts: { kind: "code" | "token"; deviceKeyHash?: string; target?: string }) {
    const secret = opts.kind === "code" ? numericCode(6) : randomToken(32);
    const now = new Date();
    const recent = await this.prisma.authChallenge.count({ where: { userId, purpose, createdAt: { gt: new Date(now.getTime() - 3_600_000) } } });
    if (recent >= HOURLY_LIMIT[purpose]) throw new ChallengeLimitError();
    const [, challenge] = await this.prisma.$transaction([
      this.prisma.authChallenge.updateMany({ where: { userId, purpose, consumedAt: null }, data: { consumedAt: now } }),
      this.prisma.authChallenge.create({
        data: {
          userId,
          purpose,
          secretHash: this.digest(purpose, secret),
          deviceKeyHash: opts.deviceKeyHash,
          target: opts.target,
          expiresAt: new Date(now.getTime() + TTL_MINUTES[purpose] * 60_000),
        },
      }),
    ]);
    return { id: challenge.id, secret, expiresAt: challenge.expiresAt };
  }

  /** Verifies a 6-digit code for the user's active challenge. Throws INVALID_CODE on any failure. */
  async consumeCode(where: { userId: string; purpose: ChallengePurpose; challengeId?: string }, code: string) {
    const invalid = () => unprocessable(ErrorCode.INVALID_CODE, "That code is incorrect or has expired");
    const challenge = await this.prisma.authChallenge.findFirst({
      where: { userId: where.userId, purpose: where.purpose, consumedAt: null, ...(where.challengeId ? { id: where.challengeId } : {}) },
      orderBy: { createdAt: "desc" },
    });
    if (!challenge || challenge.expiresAt <= new Date() || challenge.attempts >= challenge.maxAttempts) throw invalid();

    // Count the attempt before comparing, so parallel guesses can't exceed the limit.
    const bumped = await this.prisma.authChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, attempts: { lt: challenge.maxAttempts } },
      data: { attempts: { increment: 1 } },
    });
    if (bumped.count === 0) throw invalid();
    if (!/^\d{6}$/.test(code) || !safeEqual(this.digest(where.purpose, code), challenge.secretHash)) throw invalid();

    const consumed = await this.prisma.authChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count === 0) throw invalid();
    return challenge;
  }

  /**
   * Counts one attempt against a pending challenge, found by id, and returns it. The caller then
   * checks its factor and calls `markConsumed`. Throws INVALID_CODE when the challenge is unknown,
   * of another purpose, expired, consumed or out of attempts.
   */
  async attempt(challengeId: string, purpose: ChallengePurpose) {
    const invalid = () => unprocessable(ErrorCode.INVALID_CODE, "That code is incorrect or has expired");
    const challenge = await this.prisma.authChallenge.findUnique({ where: { id: challengeId } });
    if (!challenge || challenge.purpose !== purpose || challenge.consumedAt || challenge.expiresAt <= new Date() || challenge.attempts >= challenge.maxAttempts)
      throw invalid();
    const bumped = await this.prisma.authChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, attempts: { lt: challenge.maxAttempts } },
      data: { attempts: { increment: 1 } },
    });
    if (bumped.count === 0) throw invalid();
    return challenge;
  }

  /** Marks a challenge used; false if another request used it first. */
  async markConsumed(challengeId: string) {
    const r = await this.prisma.authChallenge.updateMany({ where: { id: challengeId, consumedAt: null }, data: { consumedAt: new Date() } });
    return r.count === 1;
  }

  /** Finds a valid, unconsumed link token without using it (so a second check can run first). */
  async peekToken(purpose: ChallengePurpose, token: string) {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
    const challenge = await this.prisma.authChallenge.findFirst({ where: { purpose, secretHash: this.digest(purpose, token), consumedAt: null } });
    return challenge && challenge.expiresAt > new Date() ? challenge : null;
  }

  /** Verifies a link token (password reset). */
  async consumeToken(purpose: ChallengePurpose, token: string) {
    const invalid = () => unprocessable(ErrorCode.INVALID_CODE, "This link is invalid or has expired");
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw invalid();
    const challenge = await this.prisma.authChallenge.findFirst({
      where: { purpose, secretHash: this.digest(purpose, token), consumedAt: null },
    });
    if (!challenge || challenge.expiresAt <= new Date()) throw invalid();
    const consumed = await this.prisma.authChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count === 0) throw invalid();
    return challenge;
  }
}
