import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../infra/prisma.service.js";
import { PushService } from "./push.service.js";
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

/** In-app notifications, fanned out to the user's signed-in phones by PushService (lock-screen-safe text only). */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger("Notifications");
  private readonly inflight = new Set<Promise<unknown>>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  /** Waits for pending push deliveries (tests, graceful shutdown). */
  async drain() {
    await Promise.allSettled([...this.inflight]);
  }

  async notify(userId: string, n: NotifyInput) {
    try {
      const pref = PREF[n.kind];
      if (pref && !n.force) {
        const settings = await this.prisma.userSettings.findUnique({ where: { userId }, select: { [pref]: true } });
        if (settings && (settings as Record<string, unknown>)[pref] === false) return null;
      }
      const row = await this.prisma.notification.create({
        data: { userId, kind: n.kind, title: n.title.slice(0, 140), body: n.body.slice(0, 500), data: n.data as Prisma.InputJsonValue },
      });
      // Best effort and off the request path: a slow push service never delays the action.
      if (this.push.enabled) {
        const p = this.push.send(userId, { id: row.id, kind: row.kind, title: row.title, data: n.data ?? null }).catch((err: unknown) => this.log.warn({ err: (err as Error).message }, "Push fan-out failed"));
        this.inflight.add(p);
        void p.finally(() => this.inflight.delete(p));
      }
      return row;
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
