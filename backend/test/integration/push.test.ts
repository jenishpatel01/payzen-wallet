import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { NotificationsService } from "../../src/modules/notifications/notifications.service.js";
import { PUSH_TRANSPORT, type PushMessage } from "../../src/modules/notifications/push.service.js";
import { createTestApp, PASSWORD, resetDb, type TestContext } from "../helpers/app.js";

/** Push fan-out: preference-aware, lock-screen-safe text, tokens tied to signed-in devices. */
const sent: PushMessage[][] = [];
let failNext: string | null = null;
const transport = async (messages: PushMessage[]) => {
  sent.push(messages);
  const err = failNext;
  failNext = null;
  return messages.map(() => (err ? { status: "error" as const, message: "x", details: { error: err } } : { status: "ok" as const, id: "ticket" }));
};

let ctx: TestContext;
let notifications: NotificationsService;
beforeAll(async () => {
  ctx = await createTestApp({ envOverrides: { PUSH_PROVIDER: "expo" }, overrides: [[PUSH_TRANSPORT, transport]] });
  notifications = ctx.app.get(NotificationsService);
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  ctx.mail.outbox.length = 0;
  sent.length = 0;
  failNext = null;
});

const TOKEN = "ExponentPushToken[abcdefghijklmnop12345]";
const http = () => request(ctx.app.getHttpServer());
const headers = (device: string) => ({ "X-PAYZEN-Client": "mobile", "X-Device-Key": device.repeat(32 / device.length), "User-Agent": "PAYZEN/0.1.0 (Android 16; Pixel)" });

async function mobileUser(email: string, device = "d") {
  await http().post("/api/v1/auth/register").set(headers(device)).send({ email, password: PASSWORD, displayName: "P" });
  const code = ctx.mail.latest(email, "verify-email")!.vars!.code!;
  const v = await http().post("/api/v1/auth/verify-email").set(headers(device)).send({ email, code });
  const token = v.body.data.session.token as string;
  const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email } });
  return { userId: user.id, auth: { ...headers(device), Authorization: `Bearer ${token}` } };
}

describe("push notifications", () => {
  it("registers an Expo token for the signed-in device and rejects anything else", async () => {
    const u = await mobileUser("p@example.com");
    const bad = await http().post("/api/v1/notifications/push-tokens").set(u.auth).send({ token: "fcm:abc", platform: "android" });
    expect(bad.status).toBe(422);
    const ok = await http().post("/api/v1/notifications/push-tokens").set(u.auth).send({ token: TOKEN, platform: "android" });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ registered: true, delivery: "expo" });
    const row = await ctx.prisma.pushToken.findUniqueOrThrow({ where: { token: TOKEN } });
    const device = await ctx.prisma.device.findFirstOrThrow({ where: { userId: u.userId } });
    expect(row).toMatchObject({ userId: u.userId, deviceId: device.id, platform: "ANDROID" });
  });

  it("sends lock-screen-safe text: no amounts, addresses or names, only opaque ids for routing", async () => {
    const u = await mobileUser("p@example.com");
    await http().post("/api/v1/notifications/push-tokens").set(u.auth).send({ token: TOKEN, platform: "android" });
    const txId = "6f1c2b9e-1d2a-4b3c-8d4e-5f6a7b8c9d0e";
    await notifications.notify(u.userId, { kind: "TRANSACTION", title: "Transaction confirmed", body: "You sent 0.25 ETH to 0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", data: { transactionId: txId, address: "0x1c7D" } });
    await notifications.drain();
    expect(sent).toHaveLength(1);
    const m = sent[0]![0]!;
    expect(m).toMatchObject({ to: TOKEN, title: "Transaction update", body: "Open PAYZEN for details.", priority: "high" });
    expect(m.data).toEqual({ notificationId: expect.any(String), kind: "transaction", transactionId: txId });
    expect(JSON.stringify(m)).not.toMatch(/0x1c7D|0\.25|ETH/);
  });

  it("respects notification preferences, but always delivers security alerts", async () => {
    const u = await mobileUser("p@example.com");
    await http().post("/api/v1/notifications/push-tokens").set(u.auth).send({ token: TOKEN, platform: "ios" });
    await http().patch("/api/v1/users/me/settings").set(u.auth).send({ notifications: { transactions: false } });
    await notifications.notify(u.userId, { kind: "TRANSACTION", title: "Transaction confirmed", body: "x" });
    await notifications.notify(u.userId, { kind: "SECURITY", force: true, title: "New sign-in", body: "x" });
    await notifications.drain();
    expect(sent.flat().map((m) => m.title)).toEqual(["Security alert"]);
    expect(sent[0]![0]!.channelId).toBe("security");
  });

  it("sends a security push for a sign-in on a new device", async () => {
    const u = await mobileUser("p@example.com", "a");
    await http().post("/api/v1/notifications/push-tokens").set(u.auth).send({ token: TOKEN, platform: "ios" });
    const login = await http().post("/api/v1/auth/login").set(headers("b")).send({ email: "p@example.com", password: PASSWORD });
    const code = ctx.mail.latest("p@example.com", "login-otp")!.vars!.code!;
    await http().post("/api/v1/auth/login/verify").set(headers("b")).send({ challengeId: login.body.data.challengeId, code });
    await notifications.drain();
    expect(sent.flat()).toEqual([expect.objectContaining({ to: TOKEN, title: "Security alert" })]);
  });

  it("stops sending to a token Expo reports as unregistered", async () => {
    const u = await mobileUser("p@example.com");
    await http().post("/api/v1/notifications/push-tokens").set(u.auth).send({ token: TOKEN, platform: "ios" });
    failNext = "DeviceNotRegistered";
    await notifications.notify(u.userId, { kind: "SECURITY", force: true, title: "t", body: "b" });
    await notifications.drain();
    expect((await ctx.prisma.pushToken.findUniqueOrThrow({ where: { token: TOKEN } })).disabledAt).not.toBeNull();
    await notifications.notify(u.userId, { kind: "SECURITY", force: true, title: "t", body: "b" });
    await notifications.drain();
    expect(sent).toHaveLength(1);
  });

  it("forgets the device's tokens on logout and on explicit unregister", async () => {
    const u = await mobileUser("p@example.com");
    await http().post("/api/v1/notifications/push-tokens").set(u.auth).send({ token: TOKEN, platform: "ios" });
    await http().delete("/api/v1/notifications/push-tokens").set(u.auth).send({ token: TOKEN });
    expect(await ctx.prisma.pushToken.count()).toBe(0);
    await http().post("/api/v1/notifications/push-tokens").set(u.auth).send({ token: TOKEN, platform: "ios" });
    await http().post("/api/v1/auth/logout").set(u.auth).send({});
    expect(await ctx.prisma.pushToken.count()).toBe(0);
  });

  it("forgets a removed device's tokens", async () => {
    const a = await mobileUser("p@example.com", "a");
    await http().post("/api/v1/notifications/push-tokens").set(a.auth).send({ token: TOKEN, platform: "ios" });
    // Second phone signs in, then removes the first one.
    const login = await http().post("/api/v1/auth/login").set(headers("b")).send({ email: "p@example.com", password: PASSWORD });
    const code = ctx.mail.latest("p@example.com", "login-otp")!.vars!.code!;
    const v = await http().post("/api/v1/auth/login/verify").set(headers("b")).send({ challengeId: login.body.data.challengeId, code });
    const b = { ...headers("b"), Authorization: `Bearer ${v.body.data.session.token}` };
    const first = await ctx.prisma.pushToken.findUniqueOrThrow({ where: { token: TOKEN } });
    expect((await http().delete(`/api/v1/security/devices/${first.deviceId}`).set(b).send({})).status).toBe(200);
    expect(await ctx.prisma.pushToken.count()).toBe(0);
  });
});
