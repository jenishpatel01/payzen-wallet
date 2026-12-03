import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../infra/prisma.service.js";
import type { DevicePlatform, NotificationKind } from "../../generated/prisma/enums.js";

/** Expo push tokens: "ExponentPushToken[...]" (legacy "ExpoPushToken[...]"). */
export const EXPO_PUSH_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,100}\]$/;
export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const MAX_TOKENS_PER_USER = 10;
const BATCH = 100;

/**
 * Lock-screen text per kind. Push previews never carry amounts, addresses,
 * balances, counterparties or names: the full notification is read in the app
 * after it's unlocked. The data payload holds only opaque ids for routing.
 */
const PREVIEW: Record<NotificationKind, string> = {
  TRANSACTION: "Transaction update",
  PAYMENT: "Payment update",
  SECURITY: "Security alert",
  MARKET: "Market update",
  SYSTEM: "PAYZEN update",
};
const ROUTE_KEYS = ["transactionId", "paymentRequestId", "swapOrderId"] as const;

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
  sound: "default";
  priority: "high" | "default";
  channelId: string;
}
interface Ticket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}
/** Sends one batch to Expo; returns one ticket per message, in order. */
export type PushTransport = (messages: PushMessage[]) => Promise<Ticket[]>;
export const PUSH_TRANSPORT = Symbol("PUSH_TRANSPORT");

export function expoTransport(accessToken?: string, timeoutMs = 10_000): PushTransport {
  return async (messages) => {
    const res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Expo push service answered ${res.status}`);
    const json = (await res.json()) as { data?: Ticket[] };
    return json.data ?? [];
  };
}

/**
 * Push fan-out for in-app notifications (Expo push service → APNs / FCM).
 * Off unless PUSH_PROVIDER=expo. Delivery is best effort and never blocks or
 * fails the action that caused the notification.
 */
@Injectable()
export class PushService {
  private readonly log = new Logger("Push");
  private readonly transport: PushTransport | null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
    @Optional() @Inject(PUSH_TRANSPORT) transport?: PushTransport | null,
  ) {
    this.transport = env.PUSH_PROVIDER === "expo" ? (transport ?? expoTransport(env.EXPO_ACCESS_TOKEN)) : null;
  }

  get enabled() {
    return this.transport !== null;
  }

  async register(userId: string, deviceId: string | null, input: { token: string; platform: "ios" | "android" }) {
    if (!deviceId) return { registered: false as const, reason: "no_device" };
    const platform: DevicePlatform = input.platform === "ios" ? "IOS" : "ANDROID";
    // A token belongs to one install: re-registering moves it to the current user and device.
    await this.prisma.pushToken.upsert({
      where: { token: input.token },
      create: { userId, deviceId, token: input.token, platform },
      update: { userId, deviceId, platform, lastSeenAt: new Date(), disabledAt: null, lastError: null },
    });
    // Bound the list per user (oldest first out).
    const extra = await this.prisma.pushToken.findMany({ where: { userId }, orderBy: { lastSeenAt: "desc" }, skip: MAX_TOKENS_PER_USER, select: { id: true } });
    if (extra.length) await this.prisma.pushToken.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
    return { registered: true as const, delivery: this.enabled ? "expo" : "disabled" };
  }

  async unregister(userId: string, token: string) {
    const r = await this.prisma.pushToken.deleteMany({ where: { userId, token } });
    return { removed: r.count };
  }

  /** Signed-out or removed devices stop receiving pushes. */
  async forgetDevice(deviceId: string) {
    await this.prisma.pushToken.deleteMany({ where: { deviceId } });
  }

  async send(userId: string, n: { id: string; kind: NotificationKind; title: string; data?: Record<string, unknown> | null }) {
    if (!this.transport) return { sent: 0 };
    const tokens = await this.prisma.pushToken.findMany({ where: { userId, disabledAt: null }, select: { id: true, token: true } });
    if (!tokens.length) return { sent: 0 };
    const data: Record<string, string> = { notificationId: n.id, kind: n.kind.toLowerCase() };
    for (const k of ROUTE_KEYS) {
      const v = n.data?.[k];
      if (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)) data[k] = v;
    }
    let sent = 0;
    for (let i = 0; i < tokens.length; i += BATCH) {
      const batch = tokens.slice(i, i + BATCH);
      const messages = batch.map<PushMessage>((t) => ({
        to: t.token,
        title: PREVIEW[n.kind],
        body: n.kind === "SECURITY" ? "Open PAYZEN to review it." : "Open PAYZEN for details.",
        data,
        sound: "default",
        priority: n.kind === "SECURITY" || n.kind === "TRANSACTION" ? "high" : "default",
        channelId: n.kind === "SECURITY" ? "security" : "default",
      }));
      try {
        const tickets = await this.transport(messages);
        await Promise.all(
          tickets.map(async (ticket, j) => {
            const t = batch[j];
            if (!t) return;
            if (ticket.status === "ok") return void sent++;
            const err = ticket.details?.error ?? "Error";
            // The install was removed or its token rotated: stop sending to it.
            await this.prisma.pushToken.update({ where: { id: t.id }, data: { lastError: err.slice(0, 60), ...(err === "DeviceNotRegistered" ? { disabledAt: new Date() } : {}) } });
          }),
        );
      } catch (err) {
        this.log.warn({ err: (err as Error).message }, "Push delivery failed");
      }
    }
    return { sent };
  }
}
