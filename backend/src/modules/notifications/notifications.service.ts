import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../infra/prisma.service.js";
import { afterCursor, decodeCursor, toPage } from "../../common/pagination.js";
import type { NotificationKind } from "../../generated/prisma/enums.js";
import type { Prisma } from "../../generated/prisma/client.js";

export interface NotifyInput {
  kind: NotificationKind;
  title: string;
  /** Preview-safe text: no full addresses, balances or secrets. */
  body: string;
  data?: Record<string, unknown>;
  /** Security notifications ignore the user's opt-out (they protect the account). */
  force?: boolean;
}

const PREF: Record<NotificationKind, keyof Prisma.UserSettingsSelect | null> = {
  TRANSACTION: "notifyTransactions",
  PAYMENT: "notifyPayments",
  MARKET: "notifyMarket",
  SECURITY: null,
  SYSTEM: null,
};

/** In-app notifications. Email/push fan-out can subscribe here later (see docs/notifications.md). */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger("Notifications");
  constructor(private readonly prisma: PrismaService) {}

  async notify(userId: string, n: NotifyInput) {
    try {
      const pref = PREF[n.kind];
      if (pref && !n.force) {
        const settings = await this.prisma.userSettings.findUnique({ where: { userId }, select: { [pref]: true } });
        if (settings && (settings as Record<string, unknown>)[pref] === false) return null;
      }
      return await this.prisma.notification.create({
        data: { userId, kind: n.kind, title: n.title.slice(0, 140), body: n.body.slice(0, 500), data: n.data as Prisma.InputJsonValue },
      });
    } catch (err) {
      this.log.error({ err }, "Failed to create notification");
      return null;
    }
  }

  async list(userId: string, q: { limit: number; cursor?: string; unread?: boolean }) {
    const rows = await this.prisma.notification.findMany({
      where: { userId, ...(q.unread ? { readAt: null } : {}), ...afterCursor("createdAt", decodeCursor(q.cursor)) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
    });
    return toPage(rows, q.limit, (r) => r.createdAt, present);
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, id: string) {
    const r = await this.prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: r.count };
  }

  async markAllRead(userId: string) {
    const r = await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: r.count };
  }
}

export function present(n: { id: string; kind: NotificationKind; title: string; body: string; data: unknown; readAt: Date | null; createdAt: Date }) {
  return {
    id: n.id,
    kind: n.kind.toLowerCase(),
    title: n.title,
    body: n.body,
    data: n.data ?? null,
    read: n.readAt !== null,
    readAt: n.readAt,
    createdAt: n.createdAt,
  };
}
