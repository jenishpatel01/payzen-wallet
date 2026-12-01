import { Inject, Injectable } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { hmac, numericCode, randomToken, safeEqual } from "../../common/crypto.js";
import { ErrorCode, unprocessable } from "../../common/errors.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { ChallengePurpose } from "../../generated/prisma/enums.js";

const TTL_MINUTES: Record<ChallengePurpose, number> = {
  EMAIL_VERIFICATION: 30,
  PASSWORD_RESET: 30,
  LOGIN_OTP: 10,
};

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

  async issue(userId: string, purpose: ChallengePurpose, opts: { kind: "code" | "token"; deviceKeyHash?: string }) {
    const secret = opts.kind === "code" ? numericCode(6) : randomToken(32);
    const now = new Date();
    const [, challenge] = await this.prisma.$transaction([
      this.prisma.authChallenge.updateMany({ where: { userId, purpose, consumedAt: null }, data: { consumedAt: now } }),
      this.prisma.authChallenge.create({
        data: {
          userId,
          purpose,
          secretHash: this.digest(purpose, secret),
          deviceKeyHash: opts.deviceKeyHash,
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
