import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PaymentsService } from "../../src/modules/payments/payments.service.js";
import { TxMonitorService } from "../../src/modules/transactions/tx-monitor.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, assetId, ETH, newSigner, signUnsigned } from "../helpers/wallet.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.app.close();
});

const NET = "ethereum-sepolia";
let alice: Session;
let bob: Session;
let aliceAcc: string;
let bobAcc: string;
let bobSigner: ReturnType<typeof newSigner>;
let aliceAddr: string;
let ethId: string;

beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  const fake = ctx.evm[NET]!;
  Object.assign(fake, { down: false, rejectNext: null, block: 1000n });
  fake.txs.clear();
  fake.nonces.clear();
  alice = await signUp(ctx, "alice@example.com", "Alice");
  bob = await signUp(ctx, "bob@example.com", "Bob");
  const aliceSigner = newSigner();
  bobSigner = newSigner();
  aliceAddr = aliceSigner.address;
  aliceAcc = (await addEvmWallet(alice, aliceAddr)).accountId;
  bobAcc = (await addEvmWallet(bob, bobSigner.address)).accountId;
  fake.setNative(bobSigner.address, 2n * ETH);
  ethId = await assetId(ctx, NET, "ETH");
  expect((await api(alice).put("/users/me/username", { username: "@Alice" })).status).toBe(200);
  expect((await api(bob).put("/users/me/username", { username: "bob" })).status).toBe(200);
});

describe("payment identity", () => {
  it("resolves @username to the published address without personal data", async () => {
    const res = await api(bob).get("/payments/resolve/@alice");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ username: "alice", displayName: "Alice", avatarUrl: null, avatarPreset: null, addresses: { evm: aliceAddr } });
    expect(JSON.stringify(res.body)).not.toContain("alice@example.com");
  });

  it("hides users who turned discoverability off, and rejects taken or reserved names", async () => {
    await api(alice).patch("/users/me/settings", { discoverable: false });
    expect((await api(bob).get("/payments/resolve/alice")).status).toBe(404);
    expect((await api(bob).put("/users/me/username", { username: "alice" })).status).toBe(409);
    expect((await api(bob).put("/users/me/username", { username: "admin" })).status).toBe(409);
    expect((await api(bob).put("/users/me/username", { username: "a!" })).status).toBe(422);
  });

  it("lets the send pipeline pay an @username", async () => {
    const res = await api(bob).post("/transactions/prepare", { accountId: bobAcc, networkId: NET, assetId: ethId, to: "@alice", amount: "0.25" });
    expect(res.status).toBe(200);
    expect(res.body.data.review.recipient).toEqual({ kind: "username", label: "Alice" });
    expect(res.body.data.review.to).toBe(aliceAddr);
  });
});

describe("payment requests", () => {
  const create = (key?: string) =>
    api(alice).post("/payments/requests", { networkId: NET, assetId: ethId, amount: "0.5", receiveAccountId: aliceAcc, payerUsername: "bob", note: "Dinner" }, key ? { "Idempotency-Key": key } : {});

  it("creates a request with a reference + QR URI, and de-duplicates by Idempotency-Key", async () => {
    const a = await create("req-key-0001");
    const b = await create("req-key-0001");
    expect(a.status).toBe(201);
    expect(b.body.data.id).toBe(a.body.data.id);
    expect(await ctx.prisma.paymentRequest.count()).toBe(1);
    expect(a.body.data.reference).toMatch(/^PZ-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(a.body.data.qr.uri).toBe(`ethereum:${aliceAddr}@11155111?value=${ETH / 2n}`);
    expect(a.body.data).toMatchObject({ status: "open", direction: "outgoing", amount: { formatted: "0.5" } });
    const incoming = await api(bob).get("/payments/requests?direction=incoming");
    expect(incoming.body.data).toHaveLength(1);
    expect(await ctx.prisma.notification.count({ where: { userId: bob.userId, title: "New payment request" } })).toBe(1);
  });

  it("becomes PAID only after the payer's matching transaction confirms on-chain", async () => {
    const reqId = (await create()).body.data.id;
    const prep = await api(bob).post("/transactions/prepare", { accountId: bobAcc, paymentRequestId: reqId, to: "0x0000000000000000000000000000000000000001", amount: "999" });
    expect(prep.status).toBe(200);
    // The request, not the client, decides recipient and amount.
    expect(prep.body.data.review.to).toBe(aliceAddr);
    expect(prep.body.data.review.amount.formatted).toBe("0.5");

    const signed = await signUnsigned(bobSigner, prep.body.data.unsignedTransaction);
    const tx = (await api(bob).post("/transactions/submit", { intentId: prep.body.data.intentId, signedTransaction: signed })).body.data;
    expect((await api(alice).get(`/payments/requests/${reqId}`)).body.data.status).toBe("open");

    const monitor = ctx.app.get(TxMonitorService);
    ctx.evm[NET]!.include(tx.hash);
    ctx.evm[NET]!.mine(2);
    await monitor.checkOne(tx.id);
    const paid = (await api(alice).get(`/payments/requests/${reqId}`)).body.data;
    expect(paid.status).toBe("paid");
    expect(paid.transactions).toEqual([expect.objectContaining({ hash: tx.hash, status: "CONFIRMED" })]);

    // Alice sees a confirmed incoming record and a notification.
    const incoming = (await api(alice).get("/transactions?direction=IN")).body.data;
    expect(incoming).toEqual([expect.objectContaining({ hash: tx.hash, direction: "in", status: "confirmed" })]);
    const titles = (await ctx.prisma.notification.findMany({ where: { userId: alice.userId } })).map((n) => n.title);
    expect(titles).toEqual(expect.arrayContaining(["Payment request paid", "Payment received"]));
  });

  it("enforces who may decline or cancel, and closed requests can't be paid", async () => {
    const reqId = (await create()).body.data.id;
    const carol = await signUp(ctx, "carol@example.com");
    expect((await api(carol).get(`/payments/requests/${reqId}`)).status).toBe(404);
    expect((await api(bob).post(`/payments/requests/${reqId}/cancel`)).status).toBe(403);
    expect((await api(bob).post(`/payments/requests/${reqId}/decline`)).body.data.status).toBe("declined");
    expect((await api(alice).post(`/payments/requests/${reqId}/cancel`)).body.error.code).toBe("PAYMENT_REQUEST_CLOSED");
    const prep = await api(bob).post("/transactions/prepare", { accountId: bobAcc, paymentRequestId: reqId });
    expect(prep.body.error.code).toBe("PAYMENT_REQUEST_CLOSED");
  });

  it("expires open requests past their deadline", async () => {
    const reqId = (await create()).body.data.id;
    await ctx.prisma.paymentRequest.update({ where: { id: reqId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await ctx.app.get(PaymentsService).expireRequests()).toBe(1);
    expect((await api(alice).get(`/payments/requests/${reqId}`)).body.data.status).toBe("expired");
  });
});

describe("payment links", () => {
  it("serves a public view that can be switched off", async () => {
    const usdc = await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } });
    const link = (await api(alice).post("/payments/links", { label: "Freelance invoice", networkId: NET, assetId: usdc.id, amount: "120", receiveAccountId: aliceAcc })).body.data;
    expect(link.url).toMatch(/^http:\/\/localhost:6969\/pay\/[A-Za-z0-9_-]{16}$/);
    expect(link.qr.uri).toBe(`ethereum:0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238@11155111/transfer?address=${aliceAddr}&uint256=120000000`);
    const slug = link.url.split("/").pop();
    const pub = await request(ctx.app.getHttpServer()).get(`/api/v1/pay/${slug}`);
    expect(pub.status).toBe(200);
    expect(pub.body.data).toMatchObject({ label: "Freelance invoice", recipient: { username: "alice" }, amount: { formatted: "120" } });
    expect(pub.body.data.notice).toMatch(/not a receipt/);
    await api(alice).patch(`/payments/links/${link.id}`, { active: false });
    expect((await request(ctx.app.getHttpServer()).get(`/api/v1/pay/${slug}`)).status).toBe(404);
  });
});

describe("recurring payments (manual approval, never auto-signed)", () => {
  it("opens an execution awaiting approval when due and creates no transaction by itself", async () => {
    const rule = await api(bob).post("/payments/recurring", { label: "Rent", accountId: bobAcc, networkId: NET, assetId: ethId, to: "@alice", amount: "0.1", frequency: "MONTHLY", startAt: new Date(Date.now() + 60_000).toISOString() });
    expect(rule.status).toBe(201);
    expect(rule.body.data.authorization).toBe("manual_approval");
    const created = await ctx.app.get(PaymentsService).createDueExecutions(new Date(Date.now() + 120_000));
    expect(created).toBe(1);
    const r = (await api(bob).get(`/payments/recurring/${rule.body.data.id}`)).body.data;
    expect(r.executions).toEqual([expect.objectContaining({ status: "awaiting_approval", transactionId: null })]);
    expect(new Date(r.nextRunAt).getTime()).toBeGreaterThan(Date.now() + 20 * 86_400_000);
    expect(await ctx.prisma.transaction.count()).toBe(0);
    expect(await ctx.prisma.transactionIntent.count()).toBe(0);

    const prep = await api(bob).post("/transactions/prepare", { accountId: bobAcc, recurringExecutionId: r.executions[0].id });
    expect(prep.status).toBe(200);
    expect(prep.body.data.review.to).toBe(aliceAddr);
    expect(prep.body.data.review.recipient.kind).toBe("recurring");
  });
});

describe("address book", () => {
  it("adds contacts by @username or address and rejects duplicates", async () => {
    const a = await api(bob).post("/payments/recipients", { name: "Alice", family: "EVM", username: "alice" });
    expect(a.status).toBe(201);
    expect(a.body.data[0]).toMatchObject({ name: "Alice", username: "alice", address: aliceAddr });
    const dup = await api(bob).post("/payments/recipients", { name: "Again", family: "EVM", address: aliceAddr.toLowerCase() });
    expect(dup.status).toBe(409);
  });
});
