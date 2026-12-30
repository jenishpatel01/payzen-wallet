import { Inject, Injectable, Logger } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { MetricsService } from "../../infra/metrics.service.js";
import { PrismaService } from "../../infra/prisma.service.js";

const DAY = 86_400_000;
export const ERASED_DISPLAY_NAME = "Deleted user";

/**
 * Scrubs a deactivated account's personal data once ACCOUNT_ERASURE_GRACE_DAYS have passed
 * (DP-2, docs/database.md#retention). Runs with the retention job.
 *
 * Removed or blanked: email (replaced by a non-routable placeholder, so the address can register
 * again), password hash, phone number, profile (username, names, nickname, bio, location, avatar and uploaded picture, country), devices,
 * sessions, push tokens, codes, two-step verification, address book, connected apps,
 * notifications, idempotency records, portfolio snapshots, notes on transactions and payment
 * requests, and the names given to wallets, accounts, payment links and recurring payments.
 *
 * Kept, pseudonymous (no email or name points at them any more): wallets and their public
 * addresses, transactions, payment requests, swap orders and approvals, which are on public chains
 * anyway and may be needed for legal retention. Security events and audit logs are kept too:
 * their retention period is a legal decision (DP-8, L-10).
 *
 * One transaction per account; the row is locked with SKIP LOCKED, so several API instances
 * can run this together. Running it again changes nothing.
 */
@Injectable()
export class AccountErasureService {
  private readonly log = new Logger("AccountErasure");

  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: MetricsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Erases every account past the grace period, up to one batch per run. Returns how many. */
  async run(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - this.env.ACCOUNT_ERASURE_GRACE_DAYS * DAY);
    const due = await this.prisma.user.findMany({
      where: { status: "DEACTIVATED", erasedAt: null, deletedAt: { lt: cutoff } },
      select: { id: true },
      orderBy: { deletedAt: "asc" },
      take: this.env.RETENTION_BATCH_SIZE,
    });
    let erased = 0;
    for (const { id } of due) if (await this.erase(id, cutoff, now)) erased++;
    if (erased) {
      this.metrics.accountsErased.inc(erased);
      this.log.log({ erased }, `Erased personal data of ${erased} deactivated account(s)`);
    }
    return erased;
  }

  private erase(userId: string, cutoff: Date, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM users
        WHERE id = ${userId}::uuid AND status = 'DEACTIVATED' AND erased_at IS NULL AND deleted_at < ${cutoff}
        FOR UPDATE SKIP LOCKED`;
      if (!claimed.length) return false;

      await tx.user.update({
        where: { id: userId },
        data: { email: `erased+${userId}@invalid`, passwordHash: "!erased", emailVerifiedAt: null, phoneE164: null, phoneVerifiedAt: null, failedLoginCount: 0, lockedUntil: null, erasedAt: now },
      });
      await tx.userProfile.updateMany({ where: { userId }, data: { username: null, displayName: ERASED_DISPLAY_NAME, firstName: null, lastName: null, nickname: null, bio: null, location: null, avatarUrl: null, avatarPreset: null, country: null } });
      await tx.userAvatar.deleteMany({ where: { userId } });

      // Sessions and push tokens reference devices, so they go first.
      await tx.userSession.deleteMany({ where: { userId } });
      await tx.pushToken.deleteMany({ where: { userId } });
      await tx.device.deleteMany({ where: { userId } });
      await tx.authChallenge.deleteMany({ where: { userId } });
      await tx.mfaBackupCode.deleteMany({ where: { userId } });
      await tx.userMfa.deleteMany({ where: { userId } });
      await tx.paymentRecipient.deleteMany({ where: { userId } }); // names and addresses of other people
      await tx.connectedApplication.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.idempotencyKey.deleteMany({ where: { userId } });
      await tx.portfolioSnapshot.deleteMany({ where: { userId } });
      await tx.aiConversation.deleteMany({ where: { userId } }); // messages go with them
      await tx.portfolioValuePoint.deleteMany({ where: { userId } });
      await tx.manualHolding.deleteMany({ where: { userId } }); // entries go with their holding

      await tx.transaction.updateMany({ where: { userId }, data: { note: null } });
      await tx.paymentRequest.updateMany({ where: { requesterId: userId }, data: { note: null } });
      await tx.paymentLink.updateMany({ where: { userId }, data: { label: "Closed link", active: false } });
      await tx.recurringPaymentRule.updateMany({ where: { userId }, data: { label: "Closed rule", recipientName: null, active: false } });
      await tx.wallet.updateMany({ where: { userId }, data: { name: "Wallet" } });
      await tx.walletAccount.updateMany({ where: { wallet: { userId } }, data: { label: null } });
      return true;
    });
  }
}
