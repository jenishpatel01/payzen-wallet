import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, PASSWORD, resetDb, type TestContext } from "../helpers/app.js";

/**
 * Session lifecycle under attack: expired (absolute and idle), revoked, stolen and replayed
 * tokens, refresh-token reuse detection, and the per-account session cap.
 * Uses the native-app bearer flow, where the token is visible to the client (and to a thief).
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ envOverrides: { MAX_SESSIONS_PER_USER: 3 } });
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  ctx.mail.outbox.length = 0;
});

const DEVICE = "d".repeat(32);
const native = (device = DEVICE) => ({ "X-PAYZEN-Client": "mobile", "X-Device-Key": device, "User-Agent": "PAYZEN/0.1.0 (iOS 19.1; iPhone)" });
const http = () => request(ctx.app.getHttpServer());
const me = (token: string) => http().get("/api/v1/users/me").set("Authorization", `Bearer ${token}`);
const refresh = (token: string) => http().post("/api/v1/auth/refresh").set({ ...native(), Authorization: `Bearer ${token}` }).send({});

async function nativeSignIn(email: string) {
  await http().post("/api/v1/auth/register").set(native()).send({ email, password: PASSWORD, displayName: "Mo" });
  const code = ctx.mail.latest(email, "verify-email")!.vars!.code!;
  const res = await http().post("/api/v1/auth/verify-email").set(native()).send({ email, code });
  const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email } });
  return { token: res.body.data.session.token as string, userId: user.id };
}

/** Pretends the rotation happened `ms` ago (past or within the grace period). */
const rotatedAgo = (userId: string, ms: number) =>
  ctx.prisma.userSession.updateMany({ where: { userId, revokeReason: "rotated" }, data: { revokedAt: new Date(Date.now() - ms) } });

describe("expired and revoked sessions", () => {
  it("refuses a session past its absolute expiry", async () => {
    const { token, userId } = await nativeSignIn("mo@example.com");
    await ctx.prisma.userSession.updateMany({ where: { userId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await me(token);
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("SESSION_EXPIRED");
  });

  it("refuses a session idle for too long", async () => {
    const { token, userId } = await nativeSignIn("mo@example.com");
    await ctx.prisma.userSession.updateMany({ where: { userId }, data: { idleExpiresAt: new Date(Date.now() - 1000) } });
    expect((await me(token)).body.error.code).toBe("SESSION_EXPIRED");
  });

  it("refuses a token after logout, and a cookie copied before logout", async () => {
    const { token } = await nativeSignIn("mo@example.com");
    expect((await http().post("/api/v1/auth/logout").set("Authorization", `Bearer ${token}`).send({})).status).toBe(200);
    expect((await me(token)).status).toBe(401);

    // Browser: capture the cookies exactly as issued, prove they work, log out, replay them.
    await http().post("/api/v1/auth/register").send({ email: "web@example.com", password: PASSWORD, displayName: "Web" });
    const code = ctx.mail.latest("web@example.com", "verify-email")!.vars!.code!;
    const verified = await http().post("/api/v1/auth/verify-email").send({ email: "web@example.com", code });
    const cookies = (verified.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
    expect(cookies).toMatch(/pz_session=/);
    expect((await http().get("/api/v1/users/me").set("Cookie", cookies)).status).toBe(200);
    const csrf = (await http().get("/api/v1/auth/session").set("Cookie", cookies)).body.data.csrfToken as string;
    expect((await http().post("/api/v1/auth/logout").set({ Cookie: cookies, "X-CSRF-Token": csrf }).send({})).status).toBe(200);
    const replay = await http().get("/api/v1/users/me").set("Cookie", cookies);
    expect(replay.status).toBe(401);
  });

  it("refuses a session revoked from another device", async () => {
    const { token, userId } = await nativeSignIn("mo@example.com");
    const session = await ctx.prisma.userSession.findFirstOrThrow({ where: { userId } });
    const second = await http().post("/api/v1/auth/login").set(native("e".repeat(32))).send({ email: "mo@example.com", password: PASSWORD });
    const otp = ctx.mail.latest("mo@example.com", "login-otp")!.vars!.code!;
    const other = await http().post("/api/v1/auth/login/verify").set(native("e".repeat(32))).send({ challengeId: second.body.data.challengeId, code: otp });
    const otherToken = other.body.data.session.token as string;
    expect((await http().delete(`/api/v1/security/sessions/${session.id}`).set("Authorization", `Bearer ${otherToken}`).send({})).status).toBe(200);
    expect((await me(token)).status).toBe(401);
    expect((await me(otherToken)).status).toBe(200);
  });

  it("refuses malformed and unknown tokens without touching real sessions", async () => {
    const { token } = await nativeSignIn("mo@example.com");
    expect((await me("x".repeat(43))).status).toBe(401);
    expect((await me("not a token")).status).toBe(401);
    expect((await me(`${token.slice(0, 42)}A` === token ? `${token.slice(0, 42)}B` : `${token.slice(0, 42)}A`)).status).toBe(401);
    expect((await me(token)).status).toBe(200);
  });
});

describe("refresh-token rotation and reuse detection", () => {
  it("rotates: the new token works, the old one stops, the family is recorded", async () => {
    const { token, userId } = await nativeSignIn("mo@example.com");
    const r = await refresh(token);
    expect(r.status).toBe(200);
    const next = r.body.data.session.token as string;
    expect(next).not.toBe(token);
    expect((await me(next)).status).toBe(200);
    expect((await me(token)).status).toBe(401);
    const rows = await ctx.prisma.userSession.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(2);
    expect(rows[1]!.familyId).toBe(rows[0]!.familyId);
    expect(rows[1]!.rotatedFromId).toBe(rows[0]!.id);
    expect(rows[1]!.expiresAt.getTime()).toBe(rows[0]!.expiresAt.getTime()); // rotation never extends a session
  });

  it("treats an old token used right after rotation as a race, not theft", async () => {
    const { token } = await nativeSignIn("mo@example.com");
    const next = (await refresh(token)).body.data.session.token as string;
    expect((await me(token)).status).toBe(401);
    expect((await me(next)).status).toBe(200);
  });

  it("revokes the whole family when a rotated token is replayed later (stolen token)", async () => {
    const { token: stolen, userId } = await nativeSignIn("mo@example.com");
    // The thief refreshes first and holds the newest token; the real app still has the old one.
    const thief = (await refresh(stolen)).body.data.session.token as string;
    const thiefNext = (await refresh(thief)).body.data.session.token as string;
    await rotatedAgo(userId, 60_000);

    const replay = await me(stolen);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("SESSION_EXPIRED");
    expect((await me(thiefNext)).status).toBe(401); // the thief is signed out too

    const event = await ctx.prisma.securityEvent.findFirstOrThrow({ where: { userId, type: "SESSION_TOKEN_REUSED" } });
    expect(event.severity).toBe("HIGH");
    expect(event.metadata).toEqual({ sessionsRevoked: 1 });
    expect(await ctx.prisma.notification.count({ where: { userId, title: "Session signed out for your safety" } })).toBe(1);
    const reasons = (await ctx.prisma.userSession.findMany({ where: { userId } })).map((s) => s.revokeReason);
    expect(reasons).toContain("token_reuse");
  });

  it("leaves the account's other sign-ins alone", async () => {
    const { token, userId } = await nativeSignIn("mo@example.com");
    const second = await http().post("/api/v1/auth/login").set(native()).send({ email: "mo@example.com", password: PASSWORD });
    const other = second.body.data.session.token as string; // same trusted device: no code needed
    await refresh(token);
    await rotatedAgo(userId, 60_000);
    await me(token);
    expect((await me(other)).status).toBe(200);
  });

  it("raises the alarm once, not on every replay", async () => {
    const { token, userId } = await nativeSignIn("mo@example.com");
    await refresh(token);
    await rotatedAgo(userId, 60_000);
    for (let i = 0; i < 3; i++) expect((await me(token)).status).toBe(401);
    expect(await ctx.prisma.securityEvent.count({ where: { userId, type: "SESSION_TOKEN_REUSED" } })).toBe(1);
  });

  it("can't refresh with a rotated token", async () => {
    const { token } = await nativeSignIn("mo@example.com");
    await refresh(token);
    expect((await refresh(token)).status).toBe(401);
  });
});

describe("session cap", () => {
  it("signs out the least recently used session beyond the limit", async () => {
    const { token: first, userId } = await nativeSignIn("mo@example.com");
    await ctx.prisma.userSession.updateMany({ where: { userId }, data: { lastSeenAt: new Date(Date.now() - 3_600_000) } });
    const tokens: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await http().post("/api/v1/auth/login").set(native()).send({ email: "mo@example.com", password: PASSWORD });
      tokens.push(r.body.data.session.token as string);
    }
    expect((await me(first)).status).toBe(401);
    for (const t of tokens) expect((await me(t)).status).toBe(200);
    expect(await ctx.prisma.userSession.count({ where: { userId, revokedAt: null } })).toBe(3);
    const evicted = await ctx.prisma.userSession.findFirstOrThrow({ where: { userId, revokeReason: "session_limit" } });
    expect(evicted.revokedAt).not.toBeNull();
    expect(await ctx.prisma.securityEvent.count({ where: { userId, type: "SESSION_LIMIT_REACHED" } })).toBe(1);
  });

  it("doesn't count rotations as new sessions", async () => {
    const { token, userId } = await nativeSignIn("mo@example.com");
    let t = token;
    for (let i = 0; i < 5; i++) t = (await refresh(t)).body.data.session.token as string;
    expect((await me(t)).status).toBe(200);
    expect(await ctx.prisma.userSession.count({ where: { userId, revokeReason: "session_limit" } })).toBe(0);
  });
});

describe("new-network sign-in signal", () => {
  it("records a heuristic event for a network the account hasn't used, without blocking", async () => {
    const { userId } = await nativeSignIn("mo@example.com");
    // Every test request comes from 127.0.0.1, so make the earlier sessions look like another network.
    await ctx.prisma.userSession.updateMany({ where: { userId }, data: { ipPrefix: "203.0.113.0/24" } });
    const r = await http().post("/api/v1/auth/login").set(native()).send({ email: "mo@example.com", password: PASSWORD });
    expect(r.body.data.status).toBe("AUTHENTICATED");
    const event = await ctx.prisma.securityEvent.findFirstOrThrow({ where: { userId, type: "LOGIN_NEW_NETWORK" } });
    expect(event.severity).toBe("LOW");
    expect(event.metadata).toMatchObject({ basis: "heuristic" });

    await http().post("/api/v1/auth/login").set(native()).send({ email: "mo@example.com", password: PASSWORD });
    expect(await ctx.prisma.securityEvent.count({ where: { userId, type: "LOGIN_NEW_NETWORK" } })).toBe(1);
  });

  it("doesn't flag the very first sign-in", async () => {
    const { userId } = await nativeSignIn("mo@example.com");
    expect(await ctx.prisma.securityEvent.count({ where: { userId, type: "LOGIN_NEW_NETWORK" } })).toBe(0);
  });
});
