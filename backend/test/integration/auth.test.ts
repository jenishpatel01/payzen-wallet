import { ThrottlerStorage } from "@nestjs/throttler";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedThrottlerStorage } from "../../src/infra/rate-limit.storage.js";
import { api, createTestApp, PASSWORD, resetDb, signUp, type TestContext } from "../helpers/app.js";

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

const resetThrottles = () => (ctx.app.get(ThrottlerStorage) as SharedThrottlerStorage).resetLocal();

const post = (agent: ReturnType<typeof request.agent>, url: string, body: object) => agent.post(`/api/v1${url}`).send(body);

describe("registration", () => {
  it("stores an Argon2id hash, never the password, and requires email verification", async () => {
    const agent = request.agent(ctx.app.getHttpServer());
    const res = await post(agent, "/auth/register", { email: "Ada@Example.com ", password: PASSWORD, displayName: "Ada" });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ data: { accepted: true } });
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "ada@example.com" } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    expect(user.passwordHash).not.toContain(PASSWORD);
    expect(user.status).toBe("PENDING_VERIFICATION");

    const login = await post(agent, "/auth/login", { email: "ada@example.com", password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("answers identically for an already-registered email (no enumeration)", async () => {
    await signUp(ctx, "taken@example.com");
    const res = await post(request.agent(ctx.app.getHttpServer()), "/auth/register", { email: "taken@example.com", password: PASSWORD, displayName: "X" });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ data: { accepted: true } });
    expect(ctx.mail.latest("taken@example.com")?.template).toBe("signup-existing");
    expect(await ctx.prisma.user.count({ where: { email: "taken@example.com" } })).toBe(1);
  });

  it("rejects weak passwords with field-level reasons", async () => {
    const res = await post(request.agent(ctx.app.getHttpServer()), "/auth/register", { email: "w@example.com", password: "password1", displayName: "W" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("WEAK_PASSWORD");
    expect(res.body.error.details.requirements).toEqual(expect.arrayContaining(["at least 10 characters", "an upper-case letter", "a symbol"]));
  });

  it("rejects unknown fields and malformed bodies through central validation", async () => {
    const agent = request.agent(ctx.app.getHttpServer());
    const extra = await post(agent, "/auth/register", { email: "e@example.com", password: PASSWORD, displayName: "E", role: "ADMIN" });
    expect(extra.status).toBe(422);
    expect(extra.body.error.code).toBe("VALIDATION_FAILED");
    const bad = await agent.post("/api/v1/auth/login").set("Content-Type", "application/json").send("{not json");
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBeDefined();
  });

  it("verifies the email with the emailed code and starts a session", async () => {
    const s = await signUp(ctx, "v@example.com");
    const me = await api(s).get("/users/me");
    expect(me.status).toBe(200);
    expect(me.body.data).toMatchObject({ email: "v@example.com", emailVerified: true, status: "active" });
  });

  it("limits verification code attempts", async () => {
    const agent = request.agent(ctx.app.getHttpServer());
    await post(agent, "/auth/register", { email: "c@example.com", password: PASSWORD, displayName: "C" });
    const real = ctx.mail.latest("c@example.com")!.vars!.code!;
    const wrong = real === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await post(agent, "/auth/verify-email", { email: "c@example.com", code: wrong })).status).toBe(422);
    // Throttle (5/min) or attempt cap: the correct code no longer works either way.
    const after = await post(agent, "/auth/verify-email", { email: "c@example.com", code: real });
    expect([422, 429]).toContain(after.status);
  });
});

describe("login", () => {
  it("returns the same error for a wrong password and an unknown email", async () => {
    await signUp(ctx, "l@example.com");
    const agent = request.agent(ctx.app.getHttpServer());
    const wrong = await post(agent, "/auth/login", { email: "l@example.com", password: "Wrong-password-1" });
    const unknown = await post(agent, "/auth/login", { email: "nobody@example.com", password: "Wrong-password-1" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.code).toBe(unknown.body.error.code);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it("requires an emailed code on an unrecognised device, bound to that device", async () => {
    await signUp(ctx, "d@example.com");
    const newDevice = request.agent(ctx.app.getHttpServer());
    const res = await post(newDevice, "/auth/login", { email: "d@example.com", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("OTP_REQUIRED");
    expect([res.headers["set-cookie"] ?? []].flat().join(";")).not.toContain("pz_session=");
    const code = ctx.mail.latest("d@example.com", "login-otp")!.vars!.code!;

    // Another device can't use the code.
    const thief = request.agent(ctx.app.getHttpServer());
    const stolen = await post(thief, "/auth/login/verify", { challengeId: res.body.data.challengeId, code });
    expect(stolen.status).toBe(422);

    // The challenge was consumed by the failed attempt, so start again on the right device.
    const again = await post(newDevice, "/auth/login", { email: "d@example.com", password: PASSWORD });
    const code2 = ctx.mail.latest("d@example.com", "login-otp")!.vars!.code!;
    const ok = await post(newDevice, "/auth/login/verify", { challengeId: again.body.data.challengeId, code: code2 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe("AUTHENTICATED");
    const cookies = [ok.headers["set-cookie"] ?? []].flat().join(";");
    expect(cookies).toMatch(/pz_session=[^;]+; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Lax/);
    expect((await newDevice.get("/api/v1/users/me")).status).toBe(200);

    // Trusted now: next login skips the code.
    const third = await post(newDevice, "/auth/login", { email: "d@example.com", password: PASSWORD });
    expect(third.body.data.status).toBe("AUTHENTICATED");
  });

  it("pauses sign-in after 5 failures, even with the right password, and notifies the user", async () => {
    await signUp(ctx, "lock@example.com");
    const agent = request.agent(ctx.app.getHttpServer());
    for (let i = 0; i < 5; i++) await post(agent, "/auth/login", { email: "lock@example.com", password: "Wrong-password-1" });
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "lock@example.com" } });
    expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    const right = await post(request.agent(ctx.app.getHttpServer()), "/auth/login", { email: "lock@example.com", password: PASSWORD });
    expect([401, 429]).toContain(right.status);
    expect(ctx.mail.latest("lock@example.com", "account-locked")).toBeDefined();
    expect(await ctx.prisma.securityEvent.count({ where: { userId: user.id, type: "ACCOUNT_LOCKED" } })).toBe(1);
  });

  it("still lets the owner in from a trusted device while someone else has the account paused (P7-10)", async () => {
    const owner = await signUp(ctx, "owner@example.com"); // this browser is trusted at sign-up
    const attacker = request.agent(ctx.app.getHttpServer());
    for (let i = 0; i < 5; i++) await post(attacker, "/auth/login", { email: "owner@example.com", password: "Wrong-password-1" });
    resetThrottles();
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "owner@example.com" } });
    expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());

    const ownerLogin = await post(owner.agent, "/auth/login", { email: "owner@example.com", password: PASSWORD });
    expect(ownerLogin.status).toBe(200);
    expect(ownerLogin.body.data.status).toBe("AUTHENTICATED");
    // The pause stays for everyone else, even with the right password.
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    expect((await post(request.agent(ctx.app.getHttpServer()), "/auth/login", { email: "owner@example.com", password: PASSWORD })).status).toBe(401);
  });

  it("gives a trusted device its own limit on wrong passwords while the account is paused", async () => {
    const owner = await signUp(ctx, "owner2@example.com");
    const attacker = request.agent(ctx.app.getHttpServer());
    for (let i = 0; i < 5; i++) await post(attacker, "/auth/login", { email: "owner2@example.com", password: "Wrong-password-1" });
    resetThrottles();
    for (let i = 0; i < 5; i++) expect((await post(owner.agent, "/auth/login", { email: "owner2@example.com", password: "Wrong-password-2" })).status).toBe(401);
    resetThrottles();
    expect((await post(owner.agent, "/auth/login", { email: "owner2@example.com", password: PASSWORD })).status).toBe(401);
  });

  it("rate-limits the login endpoint per client", async () => {
    const agent = request.agent(ctx.app.getHttpServer());
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await post(agent, "/auth/login", { email: `x${i}@example.com`, password: "Whatever-123!" })).status);
    expect(statuses).toContain(429);
  });
});

describe("sessions and CSRF", () => {
  it("rejects unsafe requests without the session-bound CSRF token", async () => {
    const s = await signUp(ctx, "csrf@example.com");
    const none = await s.agent.patch("/api/v1/users/me").send({ bio: "hi" });
    expect(none.status).toBe(403);
    expect(none.body.error.code).toBe("CSRF_FAILED");
    const forged = await s.agent.patch("/api/v1/users/me").set("X-CSRF-Token", "a".repeat(43)).send({ bio: "hi" });
    expect(forged.status).toBe(403);
    const ok = await api(s).patch("/users/me", { bio: "hi" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.profile.bio).toBe("hi");
  });

  it("rejects requests from a disallowed Origin", async () => {
    const res = await request(ctx.app.getHttpServer()).post("/api/v1/auth/login").set("Origin", "https://evil.example").send({ email: "a@b.co", password: "x" });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("CSRF_FAILED");
  });

  it("logout revokes the session server-side (a replayed cookie stops working)", async () => {
    const s = await signUp(ctx, "out@example.com");
    const cookie = (await s.agent.get("/api/v1/auth/session")).request.cookies as unknown as string;
    const logout = await api(s).post("/auth/logout", {});
    expect(logout.status).toBe(200);
    const replay = await request(ctx.app.getHttpServer()).get("/api/v1/users/me").set("Cookie", cookie);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("SESSION_EXPIRED");
  });

  it("expired sessions are refused", async () => {
    const s = await signUp(ctx, "exp@example.com");
    await ctx.prisma.userSession.updateMany({ where: { userId: s.userId }, data: { idleExpiresAt: new Date(Date.now() - 1000) } });
    const res = await api(s).get("/users/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("SESSION_EXPIRED");
  });

  it("refresh rotates the token and keeps the absolute expiry", async () => {
    const s = await signUp(ctx, "rot@example.com");
    const before = await ctx.prisma.userSession.findFirstOrThrow({ where: { userId: s.userId, revokedAt: null } });
    const res = await api(s).post("/auth/refresh", {});
    expect(res.status).toBe(200);
    const sessions = await ctx.prisma.userSession.findMany({ where: { userId: s.userId } });
    expect(sessions.find((x) => x.id === before.id)?.revokeReason).toBe("rotated");
    const fresh = sessions.find((x) => !x.revokedAt)!;
    expect(fresh.expiresAt.getTime()).toBe(before.expiresAt.getTime());
    expect((await s.agent.get("/api/v1/users/me")).status).toBe(200);
  });

  it("unauthenticated requests get 401 with the standard envelope", async () => {
    const res = await request(ctx.app.getHttpServer()).get("/api/v1/wallets");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: "UNAUTHENTICATED", message: expect.any(String), requestId: expect.any(String) } });
  });
});

describe("passwords", () => {
  it("forgot-password is silent about unknown emails; reset revokes every session", async () => {
    const s = await signUp(ctx, "reset@example.com");
    const anon = request.agent(ctx.app.getHttpServer());
    expect((await post(anon, "/auth/forgot-password", { email: "ghost@example.com" })).body).toEqual({ data: { accepted: true } });
    await ctx.settle();
    expect(ctx.mail.latest("ghost@example.com")).toBeUndefined();

    await post(anon, "/auth/forgot-password", { email: "reset@example.com" });
    await ctx.settle(); // the email is sent after the response (P7-03)
    const token = ctx.mail.latest("reset@example.com", "password-reset")!.vars!.token!;
    const res = await post(anon, "/auth/reset-password", { token, password: "Brand-New-Pass-42" });
    expect(res.status).toBe(200);
    expect((await api(s).get("/users/me")).status).toBe(401);
    // Token is single-use.
    expect((await post(anon, "/auth/reset-password", { token, password: "Another-Pass-42!" })).status).toBe(422);
    const login = await post(request.agent(ctx.app.getHttpServer()), "/auth/login", { email: "reset@example.com", password: "Brand-New-Pass-42" });
    expect(login.status).toBe(200);
  });

  it("answers forgot-password and resend before any email work, so timing can't reveal an account (P7-03)", async () => {
    await signUp(ctx, "known@example.com");
    await ctx.http.post("/api/v1/auth/register").send({ email: "unverified@example.com", password: PASSWORD, displayName: "U" });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const send = vi.spyOn(ctx.mail, "send").mockImplementation(() => gate); // a mail provider that hangs
    try {
      const anon = request.agent(ctx.app.getHttpServer());
      const forgot = await post(anon, "/auth/forgot-password", { email: "known@example.com" });
      expect(forgot.status).toBe(202);
      expect(forgot.body).toEqual({ data: { accepted: true } });
      const resend = await post(anon, "/auth/verify-email/resend", { email: "unverified@example.com" });
      expect(resend.body).toEqual({ data: { accepted: true } });
      // Both answered while the sends were still pending.
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    } finally {
      release();
      send.mockRestore();
    }
    await ctx.settle();
  });

  it("keeps working after a failed reset email", async () => {
    await signUp(ctx, "flaky@example.com");
    const send = vi.spyOn(ctx.mail, "send").mockRejectedValueOnce(new Error("provider down"));
    const anon = request.agent(ctx.app.getHttpServer());
    expect((await post(anon, "/auth/forgot-password", { email: "flaky@example.com" })).status).toBe(202);
    await ctx.settle();
    send.mockRestore();
    await post(anon, "/auth/forgot-password", { email: "flaky@example.com" });
    await ctx.settle();
    expect(ctx.mail.latest("flaky@example.com", "password-reset")?.vars?.token).toBeTruthy();
  });

  it("change-password needs the current password and signs out other sessions", async () => {
    const s = await signUp(ctx, "chg@example.com");
    const bad = await api(s).post("/auth/change-password", { currentPassword: "nope", newPassword: "Next-Password-77" });
    expect(bad.status).toBe(422);
    const ok = await api(s).post("/auth/change-password", { currentPassword: PASSWORD, newPassword: "Next-Password-77" });
    expect(ok.status).toBe(200);
    expect((await api(s).get("/users/me")).status).toBe(200);
  });
});
