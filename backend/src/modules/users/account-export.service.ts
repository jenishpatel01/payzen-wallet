import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../infra/prisma.service.js";

export const EXPORT_FORMAT = "payzen-account-export/1";

/**
 * Everything PAYZEN stores about one account, as JSON, so an access request can be answered by
 * the user themselves (DP-7). Left out on purpose: password, token, code and device-key hashes,
 * the encrypted authenticator secret, signed transaction payloads (public on chain once broadcast)
 * and idempotency records. PAYZEN has no keys or recovery phrases to export: it never held them.
 */
@Injectable()
export class AccountExportService {
  constructor(private readonly prisma: PrismaService) {}

  async export(userId: string) {
    const p = this.prisma;
    const where = { userId };
    const [avatar, user, mfa, backupCodesRemaining, devices, sessions, wallets, transactions, requestsMade, requestsReceived, links, recipients, recurring, swaps, connectedApps, notifications, securityEvents, snapshots, actions, aiConversations, manualHoldings, valuePoints] =
      await Promise.all([
        p.userAvatar.findUnique({ where: { userId } }),
        p.user.findUniqueOrThrow({ where: { id: userId }, omit: { passwordHash: true }, include: { profile: true, settings: true } }),
        p.userMfa.findUnique({ where, select: { enabledAt: true, createdAt: true } }),
        p.mfaBackupCode.count({ where: { userId, usedAt: null } }),
        p.device.findMany({ where, omit: { deviceKeyHash: true }, orderBy: { firstSeenAt: "asc" } }),
        p.userSession.findMany({ where, omit: { tokenHash: true }, orderBy: { createdAt: "asc" } }),
        p.wallet.findMany({ where, include: { accounts: { include: { assets: true } } }, orderBy: { createdAt: "asc" } }),
        p.transaction.findMany({ where, omit: { signedPayload: true }, include: { events: true }, orderBy: { submittedAt: "asc" } }),
        p.paymentRequest.findMany({ where: { requesterId: userId }, orderBy: { createdAt: "asc" } }),
        p.paymentRequest.findMany({ where: { payerId: userId }, orderBy: { createdAt: "asc" } }),
        p.paymentLink.findMany({ where, orderBy: { createdAt: "asc" } }),
        p.paymentRecipient.findMany({ where, orderBy: { createdAt: "asc" } }),
        p.recurringPaymentRule.findMany({ where, include: { executions: true }, orderBy: { createdAt: "asc" } }),
        p.swapOrder.findMany({ where, include: { quote: true }, orderBy: { createdAt: "asc" } }),
        p.connectedApplication.findMany({ where, orderBy: { connectedAt: "asc" } }),
        p.notification.findMany({ where, orderBy: { createdAt: "asc" } }),
        p.securityEvent.findMany({ where, orderBy: { createdAt: "asc" } }),
        p.portfolioSnapshot.findMany({ where, orderBy: { takenAt: "asc" } }),
        p.auditLog.findMany({ where: { actorUserId: userId }, orderBy: { createdAt: "asc" } }),
        p.aiConversation.findMany({ where, include: { messages: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "asc" } }),
        p.manualHolding.findMany({ where, include: { entries: { orderBy: [{ occurredAt: "asc" }, { createdAt: "asc" }] } }, orderBy: { createdAt: "asc" } }),
        p.portfolioValuePoint.findMany({ where, orderBy: { takenAt: "asc" } }),
      ]);
    const accountIds = wallets.flatMap((w) => w.accounts.map((a) => a.id));
    const approvals = await p.tokenApproval.findMany({ where: { accountId: { in: accountIds } }, orderBy: { createdAt: "asc" } });

    const { profile, settings, ...account } = user;
    return plain({
      format: EXPORT_FORMAT,
      exportedAt: new Date(),
      note: "Everything PAYZEN stores about your account. PAYZEN never had your recovery phrase or private keys, so they are not here.",
      account,
      profile,
      profilePicture: avatar
        ? { contentType: avatar.contentType, width: avatar.width, height: avatar.height, sha256: avatar.sha256, uploadedAt: avatar.createdAt, dataBase64: Buffer.from(avatar.bytes).toString("base64") }
        : null,
      settings,
      twoStepVerification: { enabled: !!mfa?.enabledAt, enabledAt: mfa?.enabledAt ?? null, backupCodesRemaining: mfa?.enabledAt ? backupCodesRemaining : 0 },
      devices,
      sessions,
      wallets,
      tokenApprovals: approvals,
      transactions,
      paymentRequests: { made: requestsMade, received: requestsReceived },
      paymentLinks: links,
      addressBook: recipients,
      recurringPayments: recurring,
      swaps,
      connectedApps,
      notifications,
      securityEvents,
      portfolioSnapshots: snapshots,
      assistantConversations: aiConversations,
      myPortfolio: { manualHoldings, valuePoints },
      yourActions: actions,
    });
  }
}

/** JSON-safe copy: bigint → string, Decimal and Date through their toJSON. */
function plain<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v)));
}
