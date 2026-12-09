import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { base32Decode, hotp, timeStep } from "../../src/modules/auth/totp.js";
import { addEvmWallet, newSigner } from "../helpers/wallet.js";

/** Account data export for access requests (DP-7). */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ envOverrides: { MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64url") } });
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
});

async function enableMfa(s: Session) {
  const setup = await api(s).post("/auth/mfa/totp/setup");
  const secret = setup.body.data.secret as string;
  expect((await api(s).post("/auth/mfa/totp/enable", { code: hotp(base32Decode(secret), timeStep(Date.now())) })).status).toBe(200);
}

describe("account export", () => {
  it("returns the account's own data and no secrets", async () => {
    const s = await signUp(ctx, "ada@example.com", "Ada Lovelace");
    await enableMfa(s);
    const address = newSigner().address;
    await addEvmWallet(s, address, "Savings");
    const bob = await signUp(ctx, "bob@example.com", "Bob");
    await addEvmWallet(bob, newSigner().address, "Bob's wallet");

    const res = await api(s).get("/users/me/export");
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment; filename="payzen-account-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers["cache-control"]).toContain("no-store");
    const data = res.body.data;
    expect(data.format).toBe("payzen-account-export/1");
    expect(data.account).toMatchObject({ id: s.userId, email: "ada@example.com" });
    expect(data.profile.displayName).toBe("Ada Lovelace");
    expect(data.twoStepVerification).toMatchObject({ enabled: true, backupCodesRemaining: 10 });
    expect(data.wallets).toHaveLength(1);
    expect(data.wallets[0].accounts[0].address).toBe(address.toLowerCase());
    expect(data.devices.length).toBeGreaterThan(0);
    expect(data.sessions.length).toBeGreaterThan(0);

    const text = JSON.stringify(data);
    expect(text).not.toContain("bob@example.com");
    expect(text).not.toContain("Bob's wallet");
    for (const key of ["passwordHash", "tokenHash", "secretHash", "deviceKeyHash", "totpSecretEnc", "codeHash", "signedPayload"]) expect(text).not.toContain(`"${key}"`);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: s.userId } });
    expect(text).not.toContain(user.passwordHash);

    expect(await ctx.prisma.auditLog.count({ where: { action: "user.export", actorUserId: s.userId } })).toBe(1);
  });

  it("needs a recent sign-in", async () => {
    const s = await signUp(ctx, "ada@example.com");
    await ctx.prisma.userSession.updateMany({ where: { userId: s.userId }, data: { authenticatedAt: new Date(Date.now() - 3_600_000) } });
    const res = await api(s).get("/users/me/export");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("REAUTHENTICATION_REQUIRED");
  });
});
