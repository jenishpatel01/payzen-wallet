import { randomBytes } from "node:crypto";
import { ThrottlerStorage } from "@nestjs/throttler";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SharedThrottlerStorage } from "../../src/infra/rate-limit.storage.js";
import { base32Decode, hotp, timeStep } from "../../src/modules/auth/totp.js";
import { api, createTestApp, PASSWORD, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";

/**
 * Two-step verification (TOTP + backup codes), reauthentication for sensitive actions, password
 * reset with a second factor, and the per-account cap on emailed codes.
 */

const MFA_KEY = randomBytes(32).toString("base64url");
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ envOverrides: { MFA_ENCRYPTION_KEY: MFA_KEY } });
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  ctx.mail.outbox.length = 0;
});

const resetThrottles = () => (ctx.app.get(ThrottlerStorage) as SharedThrottlerStorage).resetLocal();

/** Code for the current step plus `offset` (the server accepts ±1 step; each step only once). */
const codeAt = (secret: string, offset = 0) => hotp(base32Decode(secret), timeStep(Date.now()) + BigInt(offset));

/** Moves the session's last sign-in back in time so it no longer counts as recent. */
const makeStale = (s: Session) =>
  ctx.prisma.userSession.updateMany({ where: { userId: s.userId, revokedAt: null }, data: { authenticatedAt: new Date(Date.now() - 3_600_000) } });

async function enableMfa(s: Session) {
  const setup = await api(s).post("/auth/mfa/totp/setup");
  expect(setup.status).toBe(200);
  const secret = setup.body.data.secret as string;
  const enable = await api(s).post("/auth/mfa/totp/enable", { code: codeAt(secret) });
  expect(enable.status).toBe(200);
  return { secret, backupCodes: enable.body.data.backupCodes as string[] };
}

/** Password sign-in from a device the server has never seen. */
async function passwordLogin(email: string) {
  const agent = request.agent(ctx.app.getHttpServer());
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  return { agent, res };
}

describe("enrollment", () => {
  it("stores the secret encrypted and backup codes hashed, and shows each once", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const before = await api(s).get("/auth/mfa");
    expect(before.body.data).toMatchObject({ available: true, enabled: false, backupCodesRemaining: 0 });

    const { secret, backupCodes } = await enableMfa(s);
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(backupCodes).toHaveLength(10);
    expect(new Set(backupCodes).size).toBe(10);

    const row = await ctx.prisma.userMfa.findUniqueOrThrow({ where: { userId: s.userId } });
    expect(row.enabledAt).not.toBeNull();
    expect(row.totpSecretEnc).not.toContain(secret);
    const hashes = await ctx.prisma.mfaBackupCode.findMany({ where: { userId: s.userId } });
    expect(hashes).toHaveLength(10);
    for (const h of hashes) for (const c of backupCodes) expect(h.codeHash).not.toContain(c.replace("-", ""));

    const after = await api(s).get("/auth/mfa");
    expect(after.body.data).toMatchObject({ enabled: true, backupCodesRemaining: 10 });
    expect(JSON.stringify(after.body)).not.toContain(secret);
    const events = await ctx.prisma.securityEvent.findMany({ where: { userId: s.userId, type: "MFA_ENABLED" } });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain(secret);
    expect(ctx.mail.latest("ada@example.com", "mfa-enabled")).toBeDefined();
  });

  it("rejects a wrong first code and a second setup while enabled", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const setup = await api(s).post("/auth/mfa/totp/setup");
    const secret = setup.body.data.secret as string;
    const wrong = await api(s).post("/auth/mfa/totp/enable", { code: codeAt(secret, 5) });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error.code).toBe("INVALID_CODE");
    expect(await ctx.prisma.userMfa.findUnique({ where: { userId: s.userId } })).toMatchObject({ enabledAt: null });
    expect((await api(s).post("/auth/mfa/totp/enable", { code: codeAt(secret) })).status).toBe(200);
    const again = await api(s).post("/auth/mfa/totp/setup");
    expect(again.status).toBe(409);
  });

  it("needs a recent sign-in; reauthentication with the password restores it", async () => {
    const s = await signUp(ctx, "ada@example.com");
    await makeStale(s);
    const blocked = await api(s).post("/auth/mfa/totp/setup");
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("REAUTHENTICATION_REQUIRED");

    const wrong = await api(s).post("/auth/reauthenticate", { password: "Wrong-Horse-9-Battery" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe("INVALID_CREDENTIALS");
    const ok = await api(s).post("/auth/reauthenticate", { password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(new Date(ok.body.data.validUntil).getTime()).toBeGreaterThan(Date.now());
    expect((await api(s).post("/auth/mfa/totp/setup")).status).toBe(200);
  });

  it("is unavailable, not silently insecure, when the server has no MFA_ENCRYPTION_KEY", async () => {
    const other = await createTestApp({ envOverrides: { MFA_ENCRYPTION_KEY: undefined } });
    try {
      const s = await signUp(other, "bob@example.com");
      expect((await api(s).get("/auth/mfa")).body.data).toMatchObject({ available: false, enabled: false });
      const r = await api(s).post("/auth/mfa/totp/setup");
      expect(r.status).toBe(503);
      expect(r.body.error.code).toBe("MFA_UNAVAILABLE");
    } finally {
      await other.app.close();
    }
  });
});

describe("sign-in with two-step verification", () => {
  it("requires the authenticator on every sign-in and refuses a replayed code", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const { secret } = await enableMfa(s);
    ctx.mail.outbox.length = 0;

    const first = await passwordLogin("ada@example.com");
    expect(first.res.status).toBe(200);
    expect(first.res.body.data).toMatchObject({ status: "MFA_REQUIRED", methods: ["totp", "backup_code"] });
    expect(await ctx.prisma.userSession.count({ where: { userId: s.userId } })).toBe(1); // no session yet
    // The authenticator replaces the emailed new-device code.
    expect(ctx.mail.latest("ada@example.com", "login-otp")).toBeUndefined();

    // The code used for enrollment (this step) is spent; the next step's code is accepted once.
    const replayEnroll = await first.agent.post("/api/v1/auth/login/mfa").send({ challengeId: first.res.body.data.challengeId, code: codeAt(secret) });
    expect(replayEnroll.status).toBe(422);
    const next = codeAt(secret, 1);
    const ok = await first.agent.post("/api/v1/auth/login/mfa").send({ challengeId: first.res.body.data.challengeId, code: next });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe("AUTHENTICATED");
    expect((await first.agent.get("/api/v1/auth/session")).body.data.authenticated).toBe(true);

    const second = await passwordLogin("ada@example.com");
    const replay = await second.agent.post("/api/v1/auth/login/mfa").send({ challengeId: second.res.body.data.challengeId, code: next });
    expect(replay.status).toBe(422);
    expect(replay.body.error.code).toBe("INVALID_CODE");
  });

  it("accepts each backup code once and tells the user", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const { backupCodes } = await enableMfa(s);
    const code = backupCodes[3]!.toLowerCase();

    const a = await passwordLogin("ada@example.com");
    const ok = await a.agent.post("/api/v1/auth/login/mfa").send({ challengeId: a.res.body.data.challengeId, code });
    expect(ok.status).toBe(200);
    expect((await api(s).get("/auth/mfa")).body.data.backupCodesRemaining).toBe(9);
    const used = await ctx.prisma.securityEvent.findFirstOrThrow({ where: { userId: s.userId, type: "MFA_BACKUP_CODE_USED" } });
    expect(used.metadata).toEqual({ remaining: 9 });

    const b = await passwordLogin("ada@example.com");
    const reuse = await b.agent.post("/api/v1/auth/login/mfa").send({ challengeId: b.res.body.data.challengeId, code });
    expect(reuse.status).toBe(422);
  });

  it("binds the challenge to the device that entered the password", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const { secret } = await enableMfa(s);
    const a = await passwordLogin("ada@example.com");
    const elsewhere = request.agent(ctx.app.getHttpServer());
    const r = await elsewhere.post("/api/v1/auth/login/mfa").send({ challengeId: a.res.body.data.challengeId, code: codeAt(secret, 1) });
    expect(r.status).toBe(422);
    expect(r.body.error.message).toMatch(/device where you started/);
  });

  it("refuses an unknown challenge id", async () => {
    const s = await signUp(ctx, "ada@example.com");
    await enableMfa(s);
    const unknown = await request(ctx.app.getHttpServer()).post("/api/v1/auth/login/mfa").send({ challengeId: "00000000-0000-4000-8000-000000000000", code: "123456" });
    expect(unknown.status).toBe(422);
  });

  it("locks second-factor checks after five wrong codes, even for the right one", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const { secret } = await enableMfa(s);
    for (let i = 0; i < 5; i++) {
      const r = await api(s).post("/auth/reauthenticate", { password: PASSWORD, code: "000000" === codeAt(secret, 1) ? "111111" : "000000" });
      expect(r.status).toBe(422);
    }
    const locked = await api(s).post("/auth/reauthenticate", { password: PASSWORD, code: codeAt(secret, 1) });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe("MFA_LOCKED");
    const types = (await ctx.prisma.securityEvent.findMany({ where: { userId: s.userId }, select: { type: true } })).map((e) => e.type);
    expect(types.filter((t) => t === "MFA_FAILED")).toHaveLength(4);
    expect(types).toContain("MFA_LOCKED");
  });
});

describe("reauthentication", () => {
  it("asks for the second factor when it is on", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const { secret } = await enableMfa(s);
    const noCode = await api(s).post("/auth/reauthenticate", { password: PASSWORD });
    expect(noCode.status).toBe(422);
    expect(noCode.body.error.code).toBe("MFA_REQUIRED");
    expect((await api(s).post("/auth/reauthenticate", { password: PASSWORD, code: codeAt(secret, 1) })).status).toBe(200);
  });

  it("guards device trust and signing out other sessions", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const other = await passwordLogin("ada@example.com");
    expect(other.res.body.data.status).toBe("OTP_REQUIRED");
    const device = await ctx.prisma.device.findFirstOrThrow({ where: { userId: s.userId, trustedAt: null } });

    await makeStale(s);
    const trust = await api(s).post(`/security/devices/${device.id}/trust`);
    expect(trust.status).toBe(403);
    expect(trust.body.error.code).toBe("REAUTHENTICATION_REQUIRED");
    const others = await api(s).post("/security/sessions/revoke-others");
    expect(others.status).toBe(403);

    expect((await api(s).post("/auth/reauthenticate", { password: PASSWORD })).status).toBe(200);
    expect((await api(s).post(`/security/devices/${device.id}/trust`)).status).toBe(200);
    expect((await api(s).post("/security/sessions/revoke-others")).status).toBe(200);
  });

  it("is not renewed by rotating the session", async () => {
    const s = await signUp(ctx, "ada@example.com");
    await makeStale(s);
    expect((await api(s).post("/auth/refresh")).status).toBe(200);
    const fresh = await s.agent.get("/api/v1/auth/session");
    const r = await s.agent.post("/api/v1/security/sessions/revoke-others").set("X-CSRF-Token", fresh.body.data.csrfToken).send({});
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("REAUTHENTICATION_REQUIRED");
  });

  it("counts wrong passwords toward the sign-in lockout", async () => {
    const s = await signUp(ctx, "ada@example.com");
    for (let i = 0; i < 5; i++) await api(s).post("/auth/reauthenticate", { password: "Wrong-Horse-9-Battery" });
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: s.userId } });
    expect(user.lockedUntil?.getTime()).toBeGreaterThan(Date.now());
    expect((await api(s).post("/auth/reauthenticate", { password: PASSWORD })).status).toBe(401);
  });
});

describe("turning it off and replacing backup codes", () => {
  it("needs a current code, then sign-in no longer asks for one", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const { secret } = await enableMfa(s);
    expect((await api(s).post("/auth/mfa/disable", { code: "000000" === codeAt(secret, 1) ? "111111" : "000000" })).status).toBe(422);
    const off = await api(s).post("/auth/mfa/disable", { code: codeAt(secret, 1) });
    expect(off.status).toBe(200);
    expect(await ctx.prisma.userMfa.findUnique({ where: { userId: s.userId } })).toBeNull();
    expect(await ctx.prisma.mfaBackupCode.count({ where: { userId: s.userId } })).toBe(0);
    const event = await ctx.prisma.securityEvent.findFirstOrThrow({ where: { userId: s.userId, type: "MFA_DISABLED" } });
    expect(event.severity).toBe("HIGH");
    // The signed-up device is trusted, so a password is enough again.
    const again = await s.agent.post("/api/v1/auth/login").send({ email: "ada@example.com", password: PASSWORD });
    expect(again.body.data.status).toBe("AUTHENTICATED");
  });

  it("replaces every backup code", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const { secret, backupCodes } = await enableMfa(s);
    const r = await api(s).post("/auth/mfa/backup-codes", { code: codeAt(secret, 1) });
    expect(r.status).toBe(200);
    const fresh = r.body.data.backupCodes as string[];
    expect(fresh).toHaveLength(10);
    expect(fresh.some((c) => backupCodes.includes(c))).toBe(false);
    const a = await passwordLogin("ada@example.com");
    expect((await a.agent.post("/api/v1/auth/login/mfa").send({ challengeId: a.res.body.data.challengeId, code: backupCodes[0] })).status).toBe(422);
  });
});

describe("account recovery", () => {
  it("requires the second factor to reset the password when it is on, without burning the link", async () => {
    const s = await signUp(ctx, "ada@example.com");
    const { backupCodes } = await enableMfa(s);
    const anon = request(ctx.app.getHttpServer());
    await anon.post("/api/v1/auth/forgot-password").send({ email: "ada@example.com" });
    const token = ctx.mail.latest("ada@example.com", "password-reset")?.vars?.token as string;
    expect(token).toBeTruthy();

    const without = await anon.post("/api/v1/auth/reset-password").send({ token, password: "New-Horse-9-Battery" });
    expect(without.status).toBe(422);
    expect(without.body.error.code).toBe("MFA_REQUIRED");
    const wrong = await anon.post("/api/v1/auth/reset-password").send({ token, password: "New-Horse-9-Battery", code: "ZZZZZ-ZZZZZ" });
    expect(wrong.status).toBe(422);

    const ok = await anon.post("/api/v1/auth/reset-password").send({ token, password: "New-Horse-9-Battery", code: backupCodes[0] });
    expect(ok.status).toBe(200);
    expect((await s.agent.get("/api/v1/auth/session")).body.data.authenticated).toBe(false); // every session signed out
    expect((await anon.post("/api/v1/auth/reset-password").send({ token, password: "New-Horse-9-Battery", code: backupCodes[1] })).status).toBe(422);
  });
});

describe("emailed code cap per account", () => {
  it("stops sending after six reset emails an hour but answers the same", async () => {
    await signUp(ctx, "ada@example.com");
    const anon = request(ctx.app.getHttpServer());
    for (let i = 0; i < 8; i++) {
      resetThrottles(); // the per-IP limit is tested elsewhere; this is the per-account one
      const r = await anon.post("/api/v1/auth/forgot-password").send({ email: "ada@example.com" });
      expect(r.status).toBe(202);
      expect(r.body).toEqual({ data: { accepted: true } });
    }
    expect(ctx.mail.outbox.filter((m) => m.template === "password-reset")).toHaveLength(6);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "ada@example.com" } });
    expect(await ctx.prisma.securityEvent.count({ where: { userId: user.id, type: "CHALLENGE_LIMIT_REACHED" } })).toBe(2);
  });
});
