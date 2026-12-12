import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AccountErasureService, ERASED_DISPLAY_NAME } from "../../src/modules/retention/account-erasure.service.js";
import { api, createTestApp, PASSWORD, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, assetId, newSigner } from "../helpers/wallet.js";

/** Personal data of a deactivated account is scrubbed after the grace period (DP-2). */
const NET = "ethereum-sepolia";
const DAY = 86_400_000;

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp({ envOverrides: { ACCOUNT_ERASURE_GRACE_DAYS: 30 } });
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
});

/** A user with a username, names, a verified phone, a profile picture, a wallet, an address-book entry, a payment link, a recurring payment and a note. */
async function populated(email: string, username: string) {
  const s = await signUp(ctx, email, "Ada Lovelace");
  expect((await api(s).put("/users/me/username", { username })).status).toBe(200);
  expect((await api(s).patch("/users/me", { firstName: "Ada", lastName: "Lovelace", nickname: "Countess" })).status).toBe(200);
  await ctx.prisma.user.update({ where: { id: s.userId }, data: { phoneE164: "+447700900123", phoneVerifiedAt: new Date() } });
  const picture = await sharp({ create: { width: 128, height: 128, channels: 3, background: "#00c987" } }).png().toBuffer();
  expect((await api(s).put("/users/me/avatar", { image: picture.toString("base64"), contentType: "image/png" })).status).toBe(200);
  const { walletId, accountId } = await addEvmWallet(s, newSigner().address, "Ada's savings");
  const eth = await assetId(ctx, NET, "ETH");
  const db = ctx.prisma;
  await db.paymentRecipient.create({ data: { userId: s.userId, name: "Grace Hopper", family: "EVM", address: "0x000000000000000000000000000000000000beef" } });
  await db.paymentLink.create({ data: { userId: s.userId, slug: `${username}-rent`, label: "Rent for flat 4", networkId: NET, assetId: eth, receiveAddress: "0x000000000000000000000000000000000000beef" } });
  await db.recurringPaymentRule.create({
    data: { userId: s.userId, label: "Pocket money for Ben", accountId, networkId: NET, assetId: eth, recipientAddress: "0x000000000000000000000000000000000000beef", recipientName: "Ben", amountBase: "1", frequency: "MONTHLY", nextRunAt: new Date(Date.now() + DAY) },
  });
  await db.transaction.create({
    data: { userId: s.userId, accountId, networkId: NET, assetId: eth, direction: "OUT", status: "CONFIRMED", hash: `0x${username.padEnd(64, "0").slice(0, 64).replace(/[^0-9a-f]/g, "a")}`, fromAddress: "0x01", toAddress: "0x02", amountBase: "1", note: "Dinner with Grace" },
  });
  return { s, walletId, accountId };
}

async function deactivate(s: Session, daysAgo: number) {
  expect((await api(s).del("/users/me", { password: PASSWORD, confirm: "DEACTIVATE" })).status).toBe(200);
  await ctx.prisma.user.update({ where: { id: s.userId }, data: { deletedAt: new Date(Date.now() - daysAgo * DAY) } });
}

describe("account erasure", () => {
  it("scrubs personal data after the grace period and keeps pseudonymous financial records", async () => {
    const { s, walletId } = await populated("ada@example.com", "ada");
    await deactivate(s, 31);

    expect(await ctx.app.get(AccountErasureService).run()).toBe(1);

    const db = ctx.prisma;
    const user = await db.user.findUniqueOrThrow({ where: { id: s.userId }, include: { profile: true } });
    expect(user.email).toBe(`erased+${s.userId}@invalid`);
    expect(user.erasedAt).not.toBeNull();
    expect(user.passwordHash).not.toMatch(/^\$argon2/);
    expect(user.profile).toMatchObject({ username: null, displayName: ERASED_DISPLAY_NAME, firstName: null, lastName: null, nickname: null, bio: null, location: null, avatarUrl: null });
    expect(user).toMatchObject({ phoneE164: null, phoneVerifiedAt: null });
    expect(user.profile).toMatchObject({ avatarPreset: null });
    expect(await db.userAvatar.count({ where: { userId: s.userId } })).toBe(0);
    for (const n of await Promise.all([
      db.device.count({ where: { userId: s.userId } }),
      db.userSession.count({ where: { userId: s.userId } }),
      db.paymentRecipient.count({ where: { userId: s.userId } }),
      db.notification.count({ where: { userId: s.userId } }),
      db.authChallenge.count({ where: { userId: s.userId } }),
    ]))
      expect(n).toBe(0);
    expect(await db.paymentLink.findFirstOrThrow({ where: { userId: s.userId } })).toMatchObject({ label: "Closed link", active: false });
    expect(await db.recurringPaymentRule.findFirstOrThrow({ where: { userId: s.userId } })).toMatchObject({ label: "Closed rule", recipientName: null, active: false });
    expect((await db.wallet.findUniqueOrThrow({ where: { id: walletId } })).name).toBe("Wallet");
    // The financial record stays, without the note.
    expect(await db.transaction.findFirstOrThrow({ where: { userId: s.userId } })).toMatchObject({ note: null, status: "CONFIRMED" });

    // Nothing personal is left anywhere in the user's remaining rows.
    const leftovers = JSON.stringify(
      await Promise.all([
        db.user.findUnique({ where: { id: s.userId }, include: { profile: true, settings: true } }),
        db.wallet.findMany({ where: { userId: s.userId }, include: { accounts: true } }),
        db.transaction.findMany({ where: { userId: s.userId } }),
        db.paymentLink.findMany({ where: { userId: s.userId } }),
        db.recurringPaymentRule.findMany({ where: { userId: s.userId } }),
      ]),
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
    );
    for (const personal of ["ada@example.com", "Ada Lovelace", "Ada's savings", "Grace", "Ben", "Rent for flat 4", "Dinner"]) expect(leftovers).not.toContain(personal);

    // The address can register again, and a second run changes nothing.
    await signUp(ctx, "ada@example.com");
    expect(await ctx.app.get(AccountErasureService).run()).toBe(0);
  });

  it("leaves accounts inside the grace period and active accounts alone", async () => {
    const recent = await populated("recent@example.com", "recent");
    await deactivate(recent.s, 10);
    const active = await populated("active@example.com", "active");

    expect(await ctx.app.get(AccountErasureService).run()).toBe(0);
    for (const s of [recent.s, active.s]) {
      const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: s.userId }, include: { profile: true } });
      expect(user.erasedAt).toBeNull();
      expect(user.profile?.displayName).toBe("Ada Lovelace");
    }
    expect(await ctx.prisma.paymentRecipient.count()).toBe(2);
  });
});
