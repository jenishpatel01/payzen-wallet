import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MetricsService } from "../../src/infra/metrics.service.js";
import { RetentionService } from "../../src/modules/retention/retention.service.js";
import { createTestApp, resetDb, type TestContext } from "../helpers/app.js";

const DAY = 86_400_000;
const NOW = new Date("2026-12-07T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

describe("retention cleanup", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    // Small batches so a run needs several statements per table.
    ctx = await createTestApp({ envOverrides: { RETENTION_BATCH_SIZE: 2, RETENTION_MAX_BATCHES: 100 } });
  });
  afterAll(async () => ctx?.app.close());
  beforeEach(async () => resetDb(ctx.prisma, ctx.app));

  /** Builds a user with one old and one fresh row in every table the job manages, plus records it must keep. */
  async function fixture() {
    const db = ctx.prisma;
    const user = await db.user.create({ data: { email: `${randomUUID()}@example.com`, passwordHash: "x", status: "ACTIVE" } });
    const device = await db.device.create({ data: { userId: user.id, deviceKeyHash: randomUUID(), name: "phone" } });
    const wallet = await db.wallet.create({ data: { userId: user.id, name: "w", kind: "SELF_CUSTODY_CREATED" } });
    const account = await db.walletAccount.create({ data: { walletId: wallet.id, family: "EVM", address: `0x${randomUUID().replace(/-/g, "").padEnd(40, "0")}` } });
    const asset = await db.supportedAsset.findFirstOrThrow({ where: { networkId: "ethereum-sepolia" } });

    for (const [i, expires] of [ago(30), NOW].entries()) {
      await db.authChallenge.create({ data: { userId: user.id, purpose: "LOGIN_OTP", secretHash: `h${i}`, expiresAt: expires } });
      await db.idempotencyKey.create({ data: { userId: user.id, key: `k${i}`, route: "r", requestHash: "h", state: "COMPLETED", expiresAt: expires } });
      await db.ownershipChallenge.create({ data: { accountId: account.id, message: "m", expiresAt: expires } });
    }
    await db.userSession.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: ago(40), idleExpiresAt: ago(41) } });
    await db.userSession.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: ago(10), idleExpiresAt: ago(11), revokedAt: ago(12) } });
    for (let i = 0; i < 5; i++) await db.notification.create({ data: { userId: user.id, kind: "SYSTEM", title: "t", body: "b", createdAt: ago(200) } });
    await db.notification.create({ data: { userId: user.id, kind: "SYSTEM", title: "t", body: "b", createdAt: ago(10) } });
    await db.pushToken.create({ data: { userId: user.id, deviceId: device.id, token: `ExponentPushToken[${randomUUID()}]`, platform: "IOS", disabledAt: ago(60) } });
    await db.pushToken.create({ data: { userId: user.id, deviceId: device.id, token: `ExponentPushToken[${randomUUID()}]`, platform: "IOS" } });
    // PAYZEN AI history: one conversation idle past AI_HISTORY_DAYS (30 by default), one recent.
    const staleChat = await db.aiConversation.create({ data: { userId: user.id, title: "old", updatedAt: ago(31) } });
    await db.aiMessage.create({ data: { conversationId: staleChat.id, userId: user.id, role: "USER", content: "q" } });
    const freshChat = await db.aiConversation.create({ data: { userId: user.id, title: "new", updatedAt: ago(2) } });
    await db.aiMessage.create({ data: { conversationId: freshChat.id, userId: user.id, role: "USER", content: "q" } });

    const intent = (expiresAt: Date, consumedAt: Date | null = null) =>
      db.transactionIntent.create({
        data: { userId: user.id, accountId: account.id, networkId: "ethereum-sepolia", kind: "TRANSFER", toAddress: "0xabc", amountBase: "1", unsignedTx: {}, feeEstimate: {}, expiresAt, consumedAt },
      });
    const staleIntent = await intent(ago(30));
    const freshIntent = await intent(NOW);
    const submitted = await intent(ago(30), ago(30));
    // A transaction pointing at an intent that was (wrongly) never marked consumed: still kept.
    const unmarked = await intent(ago(30));
    for (const [it, hash] of [[submitted, "0x01"], [unmarked, "0x02"]] as const)
      await db.transaction.create({
        data: { userId: user.id, accountId: account.id, networkId: "ethereum-sepolia", intentId: it.id, direction: "OUT", status: "CONFIRMED", hash, fromAddress: account.address, toAddress: "0xabc", amountBase: "1" },
      });

    const quote = (expiresAt: Date) =>
      db.swapQuote.create({
        data: {
          userId: user.id, provider: "lifi", accountId: account.id, fromNetworkId: "ethereum-sepolia", toNetworkId: "ethereum-sepolia", fromAssetId: asset.id, toAssetId: asset.id,
          fromAmountBase: "1", toAmountBase: "1", toAmountMinBase: "1", slippageBps: 50, fees: {}, route: {}, expiresAt,
        },
      });
    const staleQuote = await quote(ago(30));
    const executedQuote = await quote(ago(30));
    await db.swapOrder.create({ data: { userId: user.id, quoteId: executedQuote.id, crossChain: false } });
    await quote(NOW);

    // Financial and audit records the job must never touch, however old.
    await db.auditLog.create({ data: { actorType: "SYSTEM", action: "test.old", createdAt: ago(4000) } });
    await db.securityEvent.create({ data: { userId: user.id, type: "LOGIN", severity: "LOW", createdAt: ago(4000) } });
    return { staleIntent, freshIntent, submitted, unmarked, staleQuote, executedQuote };
  }

  it("deletes only expired operational rows, in batches, and is idempotent", async () => {
    const f = await fixture();
    const svc = ctx.app.get(RetentionService);
    const first = await svc.run(NOW);
    expect(first).toEqual({
      auth_challenges: 1,
      user_sessions: 1, // expired 40 days ago; the one revoked 12 days ago is kept for now
      idempotency_keys: 1,
      transaction_intents: 1,
      wallet_ownership_challenges: 1,
      swap_quotes: 1,
      notifications: 5, // three statements at batch size 2
      push_tokens: 1,
      ai_conversations: 1, // its messages go with it
    });

    const db = ctx.prisma;
    const intents = (await db.transactionIntent.findMany({ select: { id: true } })).map((r) => r.id);
    expect(intents).not.toContain(f.staleIntent.id);
    expect(intents).toEqual(expect.arrayContaining([f.freshIntent.id, f.submitted.id, f.unmarked.id]));
    const quotes = (await db.swapQuote.findMany({ select: { id: true } })).map((r) => r.id);
    expect(quotes).not.toContain(f.staleQuote.id);
    expect(quotes).toContain(f.executedQuote.id);
    expect(await db.transaction.count()).toBe(2);
    expect(await db.auditLog.count({ where: { action: "test.old" } })).toBe(1);
    expect(await db.securityEvent.count()).toBe(1);
    expect(await db.notification.count()).toBe(1);
    expect(await db.aiConversation.count()).toBe(1);
    expect(await db.aiMessage.count()).toBe(1);

    const second = await svc.run(NOW);
    expect(Object.values(second).every((n) => n === 0)).toBe(true);

    const metric = await ctx.app.get(MetricsService).registry.getSingleMetricAsString("payzen_retention_deleted_rows_total");
    expect(metric).toMatch(/payzen_retention_deleted_rows_total\{table="notifications"[^}]*\} 5/);
  });

  it("splits work between concurrent runs without deleting anything twice", async () => {
    await fixture();
    const svc = ctx.app.get(RetentionService);
    const [a, b] = await Promise.all([svc.run(NOW), svc.run(NOW)]);
    expect(a.notifications + b.notifications).toBe(5);
    expect(a.auth_challenges + b.auth_challenges).toBe(1);
  });
});
