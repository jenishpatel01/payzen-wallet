import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PasswordService } from "../../src/modules/auth/password.service.js";
import { api, createTestApp, PASSWORD, resetDb, signUp, type TestContext } from "../helpers/app.js";

/**
 * Regression tests for the Phase 7 security re-audit (docs/audit/phase-7-security-assessment.md).
 * Each test reproduces a finding: it failed on main at 9d813d6 and passes with the fix.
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

const WRONG = "Wrong-Horse-9-Battery";
const lockedUntil = async (userId: string) => (await ctx.prisma.user.findUniqueOrThrow({ where: { id: userId } })).lockedUntil;

describe("P7-01: every password check counts toward the sign-in lockout", () => {
  it("change-password: five wrong current passwords lock the account", async () => {
    const s = await signUp(ctx, "chg@example.com");
    for (let i = 0; i < 5; i++) {
      const r = await api(s).post("/auth/change-password", { currentPassword: WRONG, newPassword: "Next-Password-77!" });
      expect(r.status).toBe(422);
    }
    expect((await lockedUntil(s.userId))?.getTime()).toBeGreaterThan(Date.now());
  });

  it("change-password: refused while the account is locked, even with the right password", async () => {
    const s = await signUp(ctx, "chg@example.com");
    await ctx.prisma.user.update({ where: { id: s.userId }, data: { lockedUntil: new Date(Date.now() + 15 * 60_000) } });
    const r = await api(s).post("/auth/change-password", { currentPassword: PASSWORD, newPassword: "Next-Password-77!" });
    expect(r.status).toBe(422);
    // The password did not change.
    const login = await request.agent(ctx.app.getHttpServer()).post("/api/v1/auth/login").send({ email: "chg@example.com", password: "Next-Password-77!" });
    expect(login.status).toBe(401);
  });

  it("account deactivation: wrong passwords count, and a locked account can't be deactivated", async () => {
    const s = await signUp(ctx, "del@example.com");
    for (let i = 0; i < 5; i++) {
      const r = await api(s).del("/users/me", { password: WRONG, confirm: "DEACTIVATE" });
      expect(r.status).toBe(422);
    }
    expect((await lockedUntil(s.userId))?.getTime()).toBeGreaterThan(Date.now());
    const r = await api(s).del("/users/me", { password: PASSWORD, confirm: "DEACTIVATE" });
    expect(r.status).toBe(422);
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: s.userId } })).status).toBe("ACTIVE");
  });

  it("a right password resets the failure count", async () => {
    const s = await signUp(ctx, "chg@example.com");
    for (let i = 0; i < 4; i++) await api(s).post("/auth/change-password", { currentPassword: WRONG, newPassword: "Next-Password-77!" });
    expect((await api(s).post("/auth/change-password", { currentPassword: PASSWORD, newPassword: "Next-Password-77!" })).status).toBe(200);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: s.userId } });
    expect(user.failedLoginCount).toBe(0);
    expect(user.lockedUntil).toBeNull();
  });
});

describe("P7-02: two refreshes of one token can't both succeed", () => {
  it("only one of two concurrent rotations of the same session issues a new session", async () => {
    const s = await signUp(ctx, "rot@example.com");
    const before = await ctx.prisma.userSession.count({ where: { userId: s.userId } });
    const [a, b] = await Promise.all([api(s).post("/auth/refresh"), api(s).post("/auth/refresh")]);
    expect([a.status, b.status].filter((x) => x === 200)).toHaveLength(1);
    const live = await ctx.prisma.userSession.count({ where: { userId: s.userId, revokedAt: null } });
    expect(live).toBe(1);
    // One new row at most: the loser did not leave an orphan session behind.
    expect(await ctx.prisma.userSession.count({ where: { userId: s.userId } })).toBe(before + 1);
  });
});

describe("P7-03: registering an existing email costs the same password hash as a new one", () => {
  it("hashes once on both paths", async () => {
    await signUp(ctx, "taken@example.com");
    const hash = vi.spyOn(ctx.app.get(PasswordService), "hash");
    try {
      const agent = request.agent(ctx.app.getHttpServer());
      await agent.post("/api/v1/auth/register").send({ email: "taken@example.com", password: PASSWORD, displayName: "X" });
      expect(hash).toHaveBeenCalledTimes(1);
      await agent.post("/api/v1/auth/register").send({ email: "fresh@example.com", password: PASSWORD, displayName: "Y" });
      expect(hash).toHaveBeenCalledTimes(2);
    } finally {
      hash.mockRestore();
    }
  });
});
