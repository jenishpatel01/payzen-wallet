import { keccak256 } from "viem";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma } from "../../src/generated/prisma/client.js";
import { claimBatchSql } from "../../src/modules/transactions/tx-monitor.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, assetId, ETH, newSigner, signUnsigned } from "../helpers/wallet.js";

/**
 * Data integrity under concurrency, on the real PostgreSQL test database: parallel requests for
 * the same financial action, rollback of a half-done submission, and the query plan of the
 * background claim that runs every few seconds on every API instance.
 */

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.app.close();
});

const NET = "ethereum-sepolia";
const RECIPIENT = "0x00000000000000000000000000000000000000b0";
let alice: Session;
let signer: ReturnType<typeof newSigner>;
let accountId: string;
let ethId: string;

beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  for (const f of Object.values(ctx.evm)) Object.assign(f, { down: false, rejectNext: null, block: 1000n });
  ctx.evm[NET]!.txs.clear();
  ctx.evm[NET]!.nonces.clear();
  ctx.evm[NET]!.calls.length = 0;
  alice = await signUp(ctx, "alice@example.com", "Alice");
  signer = newSigner();
  ({ accountId } = await addEvmWallet(alice, signer.address));
  ethId = await assetId(ctx, NET, "ETH");
  ctx.evm[NET]!.setNative(signer.address, 1n * ETH);
});

async function signedIntent() {
  const res = await api(alice).post("/transactions/prepare", { accountId, networkId: NET, assetId: ethId, to: RECIPIENT, amount: "0.1" });
  expect(res.status).toBe(200);
  return { intentId: res.body.data.intentId as string, signed: await signUnsigned(signer, res.body.data.unsignedTransaction) };
}
const broadcasts = () => ctx.evm[NET]!.calls.filter((c) => c === "eth_sendRawTransaction").length;

describe("concurrent submissions", () => {
  it("records and broadcasts one transaction when the same intent is submitted five times at once", async () => {
    const { intentId, signed } = await signedIntent();
    const results = await Promise.all(Array.from({ length: 5 }, () => api(alice).post("/transactions/submit", { intentId, signedTransaction: signed })));
    const ok = results.filter((r) => r.status === 200);
    expect(ok).toHaveLength(1);
    for (const r of results.filter((x) => x.status !== 200)) expect(r.body.error.code).toBe("INTENT_CONSUMED");
    expect(await ctx.prisma.transaction.count()).toBe(1);
    expect(broadcasts()).toBe(1);
  });

  it("records one transaction when one Idempotency-Key is used by parallel retries", async () => {
    const { intentId, signed } = await signedIntent();
    const body = { intentId, signedTransaction: signed };
    const results = await Promise.all(Array.from({ length: 4 }, () => api(alice).post("/transactions/submit", body, { "Idempotency-Key": "parallel-retry-0001" })));
    // The first completes; the rest replay its answer, or are told it is still in progress.
    for (const r of results) expect([200, 409]).toContain(r.status);
    const ids = new Set(results.filter((r) => r.status === 200).map((r) => r.body.data.id));
    expect(ids.size).toBe(1);
    for (const r of results.filter((x) => x.status === 409)) expect(r.body.error.code).toBe("IDEMPOTENCY_IN_PROGRESS");
    expect(await ctx.prisma.transaction.count()).toBe(1);
    expect(broadcasts()).toBe(1);
    // A retry after completion replays the stored answer.
    const later = await api(alice).post("/transactions/submit", body, { "Idempotency-Key": "parallel-retry-0001" });
    expect(later.status).toBe(200);
    expect(later.body.data.id).toBe([...ids][0]);
  });

  it("creates one payment request when one Idempotency-Key is used by parallel retries", async () => {
    const bob = await signUp(ctx, "bob@example.com", "Bob");
    await api(bob).patch("/users/me", { username: "bob" });
    const body = { networkId: NET, assetId: ethId, amount: "0.5", receiveAccountId: accountId, note: "Dinner" };
    const results = await Promise.all(Array.from({ length: 4 }, () => api(alice).post("/payments/requests", body, { "Idempotency-Key": "parallel-request-01" })));
    for (const r of results) expect([201, 409]).toContain(r.status);
    expect(await ctx.prisma.paymentRequest.count()).toBe(1);
  });
});

describe("rollback", () => {
  it("leaves the intent unconsumed when recording the transaction fails", async () => {
    const { intentId, signed } = await signedIntent();
    const intent = await ctx.prisma.transactionIntent.findUniqueOrThrow({ where: { id: intentId } });
    // A row that already holds this transaction's (network, hash, user) makes the insert fail
    // inside the same database transaction that consumes the intent.
    await ctx.prisma.transaction.create({
      data: { userId: alice.userId, accountId, networkId: NET, direction: "OUT", status: "PENDING", hash: keccak256(signed), fromAddress: signer.address.toLowerCase(), toAddress: RECIPIENT, amountBase: intent.amountBase },
    });
    const res = await api(alice).post("/transactions/submit", { intentId, signedTransaction: signed });
    expect(res.status).not.toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/prisma|P2002|stack|constraint/i);
    expect((await ctx.prisma.transactionIntent.findUniqueOrThrow({ where: { id: intentId } })).consumedAt).toBeNull();
    expect(await ctx.prisma.transaction.count()).toBe(1);
    expect(broadcasts()).toBe(0);
  });
});

describe("query plans", () => {
  it("claims in-flight transactions through an index, not a scan of the whole table", async () => {
    // With sequential scans disabled the planner still has to read every row when no index
    // condition can narrow the query (a seq scan, or a full index scan with a filter), which is
    // what the old status::text comparison caused. The status filter must be an index condition.
    const plan = await ctx.prisma.$transaction(async (db) => {
      await db.$executeRaw`SET LOCAL enable_seqscan = off`;
      return db.$queryRaw<{ "QUERY PLAN": string }[]>(Prisma.sql`EXPLAIN ${claimBatchSql()}`);
    });
    const text = plan.map((r) => r["QUERY PLAN"]).join("\n");
    expect(text).toMatch(/Index Cond: \(status = ANY/);
    expect(text).not.toMatch(/Seq Scan on transactions/);
  });
});
