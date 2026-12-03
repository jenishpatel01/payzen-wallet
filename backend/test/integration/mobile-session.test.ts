import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, PASSWORD, resetDb, signUp, type TestContext } from "../helpers/app.js";

/**
 * Native app sessions: the token comes back in the body (kept in Keychain /
 * Keystore by the app), is sent as `Authorization: Bearer`, and no cookies
 * are ever set. The app identifies its device with its own `X-Device-Key`.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  ctx.mail.outbox.length = 0;
});

const DEVICE_A = "a".repeat(32);
const DEVICE_B = "B1_-".repeat(8);
const UA = "PAYZEN/0.1.0 (iOS 19.1; iPhone)";
const native = (device = DEVICE_A) => ({ "X-PAYZEN-Client": "mobile", "X-Device-Key": device, "User-Agent": UA });
const http = () => request(ctx.app.getHttpServer());

async function registerNative(email: string) {
  await http().post("/api/v1/auth/register").set(native()).send({ email, password: PASSWORD, displayName: "Mo" });
  const code = ctx.mail.latest(email, "verify-email")!.vars!.code!;
  return http().post("/api/v1/auth/verify-email").set(native()).send({ email, code });
}

describe("native app sessions", () => {
  it("returns the token in the body and sets no cookies", async () => {
    const res = await registerNative("mo@example.com");
    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(res.body.data.status).toBe("AUTHENTICATED");
    expect(res.body.data.session.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Only the hash is stored.
    const row = await ctx.prisma.userSession.findFirstOrThrow();
    expect(row.tokenHash).not.toBe(res.body.data.session.token);
  });

  it("authenticates with the bearer token and needs no CSRF token for unsafe requests", async () => {
    const token = (await registerNative("mo@example.com")).body.data.session.token as string;
    const me = await http().get("/api/v1/users/me").set("Authorization", `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe("mo@example.com");
    const patch = await http().patch("/api/v1/users/me/settings").set("Authorization", `Bearer ${token}`).send({ hideDust: true });
    expect(patch.status).toBe(200);
  });

  it("names the device from the app's User-Agent and trusts it after email verification", async () => {
    await registerNative("mo@example.com");
    const d = await ctx.prisma.device.findFirstOrThrow();
    expect(d).toMatchObject({ name: "PAYZEN app on iOS", platform: "IOS" });
    expect(d.trustedAt).not.toBeNull();
    // Same device key: no new-device code at the next sign-in.
    const login = await http().post("/api/v1/auth/login").set(native()).send({ email: "mo@example.com", password: PASSWORD });
    expect(login.body.data.status).toBe("AUTHENTICATED");
    expect(login.body.data.session.token).toBeDefined();
  });

  it("asks for an emailed code on a different device key, bound to that key", async () => {
    await registerNative("mo@example.com");
    const login = await http().post("/api/v1/auth/login").set(native(DEVICE_B)).send({ email: "mo@example.com", password: PASSWORD });
    expect(login.body.data.status).toBe("OTP_REQUIRED");
    const code = ctx.mail.latest("mo@example.com", "login-otp")!.vars!.code!;
    // Finishing from another device fails.
    const wrong = await http().post("/api/v1/auth/login/verify").set(native()).send({ challengeId: login.body.data.challengeId, code });
    expect(wrong.status).toBe(422);
    const login2 = await http().post("/api/v1/auth/login").set(native(DEVICE_B)).send({ email: "mo@example.com", password: PASSWORD });
    const code2 = ctx.mail.latest("mo@example.com", "login-otp")!.vars!.code!;
    const ok = await http().post("/api/v1/auth/login/verify").set(native(DEVICE_B)).send({ challengeId: login2.body.data.challengeId, code: code2 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.session.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("requires a well-formed device key from the app", async () => {
    await registerNative("mo@example.com");
    for (const key of [undefined, "short", "x".repeat(31) + "!"]) {
      const h: Record<string, string> = { "X-PAYZEN-Client": "mobile" };
      if (key) h["X-Device-Key"] = key;
      const res = await http().post("/api/v1/auth/login").set(h).send({ email: "mo@example.com", password: PASSWORD });
      expect(res.status).toBe(422);
    }
  });

  it("rotates the token on refresh and revokes the old one", async () => {
    const token = (await registerNative("mo@example.com")).body.data.session.token as string;
    const r = await http().post("/api/v1/auth/refresh").set({ ...native(), Authorization: `Bearer ${token}` }).send({});
    expect(r.status).toBe(200);
    const next = r.body.data.session.token as string;
    expect(next).not.toBe(token);
    expect((await http().get("/api/v1/users/me").set("Authorization", `Bearer ${token}`)).body.error.code).toBe("SESSION_EXPIRED");
    expect((await http().get("/api/v1/users/me").set("Authorization", `Bearer ${next}`)).status).toBe(200);
  });

  it("logout revokes the bearer session", async () => {
    const token = (await registerNative("mo@example.com")).body.data.session.token as string;
    expect((await http().post("/api/v1/auth/logout").set("Authorization", `Bearer ${token}`).send({})).status).toBe(200);
    const after = await http().get("/api/v1/users/me").set("Authorization", `Bearer ${token}`);
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe("SESSION_EXPIRED");
  });

  it("rejects malformed or empty bearer tokens instead of falling back to a cookie", async () => {
    const s = await signUp(ctx, "web@example.com");
    for (const h of ["Bearer ", "Bearer not-a-token", "Basic abc"]) {
      const res = await s.agent.get("/api/v1/users/me").set("Authorization", h);
      expect(res.status).toBe(401);
    }
  });

  it("keeps CSRF protection for browser cookie sessions", async () => {
    const s = await signUp(ctx, "web@example.com");
    const noCsrf = await s.agent.patch("/api/v1/users/me/settings").send({ hideDust: true });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe("CSRF_FAILED");
  });

  it("browser sign-ins still use cookies and never return the token", async () => {
    await signUp(ctx, "web@example.com");
    const res = await http().post("/api/v1/auth/login").send({ email: "web@example.com", password: PASSWORD });
    // New browser (no device cookie): OTP step, and no token in the body either way.
    expect(JSON.stringify(res.body)).not.toMatch(/"token"/);
  });
});
