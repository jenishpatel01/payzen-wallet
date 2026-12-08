import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SWAP_PROVIDER } from "../../src/modules/swaps/swaps.module.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, assetId, ETH, newSigner, signUnsigned } from "../helpers/wallet.js";

/**
 * Negative authorization (IDOR) matrix. Alice owns one of everything. Bob, a normal signed-in
 * user, tries every route that takes an id, and every body field that names an account, intent,
 * quote or request, with Alice's ids. Each attempt must:
 * - fail with 404,
 * - be indistinguishable from the same request with a random id (no existence oracle),
 * - change nothing that Alice owns.
 * Bob's list endpoints must not contain any of Alice's ids.
 */
const NET = "ethereum-sepolia";

/** Swap provider stand-in: an unexpected crash with secret-looking text, to test error leakage. */
const swapProvider = {
  name: "stub",
  quote: async () => {
    throw new Error("connect postgresql://app:hunter2@db.internal:5432/payzen failed at /srv/payzen/dist/swaps.js:42");
  },
  status: async () => ({ status: "PENDING" }),
};

/** Seed requests must succeed; a failure names the step instead of surfacing later as undefined. */
function ok<D = { id: string }>(step: string, r: { status: number; body: { data?: unknown } }): D {
  if (r.status >= 300) throw new Error(`seed ${step} failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.data as D;
}
type Prepared = { intentId: string; unsignedTransaction: Record<string, unknown> };

let ctx: TestContext;
let alice: Session;
let bob: Session;
const A: Record<string, string> = {};

/** Everything Alice owns, as stored. Compared before and after Bob's attempts. */
async function aliceState() {
  const p = ctx.prisma;
  const userId = alice.userId;
  return JSON.stringify(
    await Promise.all([
      p.wallet.findMany({ where: { userId }, include: { accounts: { include: { assets: true } } }, orderBy: { id: "asc" } }),
      p.transaction.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.transactionIntent.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.paymentRequest.findMany({ where: { requesterId: userId }, orderBy: { id: "asc" } }),
      p.paymentLink.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.paymentRecipient.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.recurringPaymentRule.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.securityEvent.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.userSession.findMany({ where: { userId }, orderBy: { id: "asc" }, omit: { lastSeenAt: true, idleExpiresAt: true } }),
      p.device.findMany({ where: { userId }, orderBy: { id: "asc" }, omit: { lastSeenAt: true } }),
      p.tokenApproval.findMany({ where: { account: { wallet: { userId } } }, orderBy: { id: "asc" } }),
      p.connectedApplication.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.notification.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.swapOrder.findMany({ where: { userId }, orderBy: { id: "asc" } }),
      p.user.findUniqueOrThrow({ where: { id: userId }, omit: { lastLoginAt: true, updatedAt: true } }),
    ]),
    (_k, v) => (typeof v === "bigint" ? v.toString() : v),
  );
}

beforeAll(async () => {
  ctx = await createTestApp({ overrides: [[SWAP_PROVIDER, swapProvider]] });
  await resetDb(ctx.prisma, ctx.app);
  alice = await signUp(ctx, "alice@example.com", "Alice");
  bob = await signUp(ctx, "bob@example.com", "Bob");
  const carol = await signUp(ctx, "carol@example.com", "Carol");
  await api(carol).put("/users/me/username", { username: "carol" });
  await api(bob).put("/users/me/username", { username: "bob" });
  await addEvmWallet(carol, newSigner().address);

  const signer = newSigner();
  const w = await addEvmWallet(alice, signer.address);
  A.wallet = w.walletId;
  A.account = w.accountId;
  A.bobWallet = (await addEvmWallet(bob, newSigner().address)).walletId;
  const fake = ctx.evm[NET]!;
  fake.setNative(signer.address, 2n * ETH);
  const eth = await assetId(ctx, NET, "ETH");
  const usdc = await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } });
  A.asset = eth;

  // A confirmed-path transaction, and an intent prepared but not submitted.
  const prep = ok<Prepared>("prepare", await api(alice).post("/transactions/prepare", { accountId: A.account, networkId: NET, assetId: eth, to: "@carol", amount: "0.01" }));
  const signed = await signUnsigned(signer, prep.unsignedTransaction);
  A.transaction = ok("submit", await api(alice).post("/transactions/submit", { intentId: prep.intentId, signedTransaction: signed })).id;
  A.intent = ok<Prepared>("intent", await api(alice).post("/transactions/prepare", { accountId: A.account, networkId: NET, assetId: eth, to: "@carol", amount: "0.02" })).intentId;

  A.request = ok("request", await api(alice).post("/payments/requests", { networkId: NET, assetId: eth, amount: "0.5", receiveAccountId: A.account, payerUsername: "carol" })).id;
  A.link = ok("link", await api(alice).post("/payments/links", { label: "Invoice", networkId: NET, assetId: usdc.id, amount: "12", receiveAccountId: A.account })).id;
  A.recipient = ok<{ id: string }[]>("recipient", await api(alice).post("/payments/recipients", { name: "Carol", family: "EVM", username: "carol" }))[0]!.id;
  A.recurring = ok(
    "recurring",
    await api(alice).post("/payments/recurring", { label: "Rent", accountId: A.account, networkId: NET, assetId: eth, to: "@carol", amount: "0.1", frequency: "MONTHLY", startAt: new Date(Date.now() + 86_400_000).toISOString() }),
  ).id;
  A.app = ok("app", await api(alice).post("/security/apps", { name: "Example dApp", url: "https://app.example", accountId: A.account })).id;

  const userId = alice.userId;
  A.session = (await ctx.prisma.userSession.findFirstOrThrow({ where: { userId } })).id;
  A.device = (await ctx.prisma.device.findFirstOrThrow({ where: { userId } })).id;
  A.event = (await ctx.prisma.securityEvent.create({ data: { userId, type: "NEW_DEVICE_LOGIN", severity: "MEDIUM" } as never })).id;
  A.notification = (await ctx.prisma.notification.create({ data: { userId, kind: "SECURITY", title: "Test", body: "Test" } })).id;
  A.approval = (await ctx.prisma.tokenApproval.create({ data: { accountId: A.account, networkId: NET, tokenAddress: usdc.contractAddress!, spenderAddress: "0x000000000000000000000000000000000000dead", source: "LOG_SCAN" } })).id;
  const quote = await ctx.prisma.swapQuote.create({
    data: { userId, provider: "stub", accountId: A.account, fromNetworkId: NET, toNetworkId: NET, fromAssetId: eth, toAssetId: usdc.id, fromAmountBase: "1", toAmountBase: "1", toAmountMinBase: "1", slippageBps: 50, fees: [], route: [], expiresAt: new Date(Date.now() + 600_000), transactionRequest: { to: "0x000000000000000000000000000000000000dead", data: "0x01", value: "0", chainId: 11155111 } },
  });
  A.quote = quote.id;
  A.swapOrder = (await ctx.prisma.swapOrder.create({ data: { userId, quoteId: quote.id, crossChain: false } })).id;

  for (const [k, v] of Object.entries(A)) if (!v) throw new Error(`seed failed: ${k}`);
});

afterAll(async () => {
  await ctx.app.close();
});

type Call = (s: Session, id: (key: string) => string) => ReturnType<ReturnType<typeof api>["get"]>;
const ID_ROUTES: [string, Call][] = [
  ["GET /wallets/:id", (s, id) => api(s).get(`/wallets/${id("wallet")}`)],
  ["PATCH /wallets/:id", (s, id) => api(s).patch(`/wallets/${id("wallet")}`, { name: "Pwned" })],
  ["DELETE /wallets/:id", (s, id) => api(s).del(`/wallets/${id("wallet")}`)],
  ["POST /wallets/:id/accounts", (s, id) => api(s).post(`/wallets/${id("wallet")}/accounts`, { family: "EVM", address: newSigner().address })],
  ["POST ownership-challenge (Alice's wallet)", (s, id) => api(s).post(`/wallets/${id("wallet")}/accounts/${id("account")}/ownership-challenge`)],
  ["POST ownership-challenge (own wallet, Alice's account)", (s, id) => api(s).post(`/wallets/${A.bobWallet}/accounts/${id("account")}/ownership-challenge`)],
  ["POST ownership-proof", (s, id) => api(s).post(`/wallets/${id("wallet")}/accounts/${id("account")}/ownership-proof`, { challengeId: randomUUID(), signature: `0x${"11".repeat(65)}` })],
  ["GET /wallets/:id/assets", (s, id) => api(s).get(`/wallets/${id("wallet")}/assets`)],
  ["POST /wallets/:id/assets", (s, id) => api(s).post(`/wallets/${id("wallet")}/assets`, { accountId: id("account"), assetId: A.asset! })],
  ["POST /wallets/:id/balances/refresh", (s, id) => api(s).post(`/wallets/${id("wallet")}/balances/refresh`)],
  ["GET /transactions/:id", (s, id) => api(s).get(`/transactions/${id("transaction")}`)],
  ["POST /transactions/:id/refresh", (s, id) => api(s).post(`/transactions/${id("transaction")}/refresh`)],
  ["GET /payments/requests/:id", (s, id) => api(s).get(`/payments/requests/${id("request")}`)],
  ["POST /payments/requests/:id/decline", (s, id) => api(s).post(`/payments/requests/${id("request")}/decline`)],
  ["POST /payments/requests/:id/cancel", (s, id) => api(s).post(`/payments/requests/${id("request")}/cancel`)],
  ["PATCH /payments/links/:id", (s, id) => api(s).patch(`/payments/links/${id("link")}`, { active: false })],
  ["PATCH /payments/recipients/:id", (s, id) => api(s).patch(`/payments/recipients/${id("recipient")}`, { name: "Pwned" })],
  ["DELETE /payments/recipients/:id", (s, id) => api(s).del(`/payments/recipients/${id("recipient")}`)],
  ["GET /payments/recurring/:id", (s, id) => api(s).get(`/payments/recurring/${id("recurring")}`)],
  ["PATCH /payments/recurring/:id", (s, id) => api(s).patch(`/payments/recurring/${id("recurring")}`, { active: false })],
  ["DELETE /payments/recurring/:id", (s, id) => api(s).del(`/payments/recurring/${id("recurring")}`)],
  ["POST /security/events/:id/resolve", (s, id) => api(s).post(`/security/events/${id("event")}/resolve`)],
  ["DELETE /security/sessions/:id", (s, id) => api(s).del(`/security/sessions/${id("session")}`)],
  ["DELETE /security/devices/:id", (s, id) => api(s).del(`/security/devices/${id("device")}`)],
  ["POST /security/approvals/:id/refresh", (s, id) => api(s).post(`/security/approvals/${id("approval")}/refresh`)],
  ["POST /security/approvals/:id/revoke", (s, id) => api(s).post(`/security/approvals/${id("approval")}/revoke`, {})],
  ["DELETE /security/apps/:id", (s, id) => api(s).del(`/security/apps/${id("app")}`)],
  ["POST /notifications/:id/read", (s, id) => api(s).post(`/notifications/${id("notification")}/read`)],
  ["GET /swaps/orders/:id", (s, id) => api(s).get(`/swaps/orders/${id("swapOrder")}`)],
];

/**
 * Routes that answer a foreign id with something other than 404, and why that is safe.
 * The "same as a random id" and "changed nothing" checks still apply to them.
 */
const NOT_404: Record<string, number> = {
  // A user-scoped updateMany: {updated: 0} for a foreign, random or already-read id alike.
  "POST /notifications/:id/read": 200,
};

const BODY_ROUTES: [string, Call][] = [
  ["POST /transactions/prepare {accountId}", (s, id) => api(s).post("/transactions/prepare", { accountId: id("account"), networkId: NET, assetId: A.asset!, to: "@carol", amount: "0.01" })],
  ["POST /transactions/prepare {paymentRequestId}", (s, id) => api(s).post("/transactions/prepare", { accountId: id("ownAccount"), paymentRequestId: id("request") })],
  ["POST /transactions/prepare-call {accountId}", (s, id) => api(s).post("/transactions/prepare-call", { accountId: id("account"), networkId: NET, to: "0x000000000000000000000000000000000000dead", data: "0x", valueBase: "0" })],
  ["POST /transactions/submit {intentId}", (s, id) => api(s).post("/transactions/submit", { intentId: id("intent"), signedTransaction: `0x02${"00".repeat(100)}` })],
  ["POST /copilot/analyze {accountId}", (s, id) => api(s).post("/copilot/analyze", { networkId: NET, accountId: id("account"), to: "0x000000000000000000000000000000000000dead" })],
  ["POST /security/approvals/scan {accountId}", (s, id) => api(s).post("/security/approvals/scan", { accountId: id("account"), networkId: NET })],
  ["POST /security/apps {accountId}", (s, id) => api(s).post("/security/apps", { name: "x", url: "https://x.example", accountId: id("account") })],
  ["POST /payments/requests {receiveAccountId}", (s, id) => api(s).post("/payments/requests", { networkId: NET, assetId: A.asset!, amount: "1", receiveAccountId: id("account"), payerUsername: "carol" })],
  ["POST /payments/links {receiveAccountId}", (s, id) => api(s).post("/payments/links", { label: "x", networkId: NET, assetId: A.asset!, amount: "1", receiveAccountId: id("account") })],
  ["POST /payments/recurring {accountId}", (s, id) => api(s).post("/payments/recurring", { label: "x", accountId: id("account"), networkId: NET, assetId: A.asset!, to: "@carol", amount: "0.1", frequency: "MONTHLY", startAt: new Date(Date.now() + 86_400_000).toISOString() })],
  ["POST /swaps/quote {accountId}", (s, id) => api(s).post("/swaps/quote", { accountId: id("account"), fromNetworkId: NET, toNetworkId: NET, fromAssetId: A.asset!, toAssetId: randomUUID(), amount: "0.1" })],
  ["POST /swaps/execute {quoteId}", (s, id) => api(s).post("/swaps/execute", { quoteId: id("quote") })],
];

describe("negative authorization: another user's ids", () => {
  let before: string;
  let bobAccount: string;
  beforeAll(async () => {
    before = await aliceState();
    bobAccount = (await ctx.prisma.walletAccount.findFirstOrThrow({ where: { wallet: { userId: bob.userId } } })).id;
  });

  for (const [name, call] of [...ID_ROUTES, ...BODY_ROUTES]) {
    const expected = NOT_404[name] ?? 404;
    it(`${name}: ${expected}, same as a random id`, async () => {
      const own = (k: string) => (k === "ownAccount" ? bobAccount : A[k]!);
      const random = (k: string) => (k === "ownAccount" ? bobAccount : randomUUID());
      const withAlice = await call(bob, own);
      const withRandom = await call(bob, random);
      expect(withAlice.status, JSON.stringify(withAlice.body)).toBe(expected);
      expect(withRandom.status).toBe(expected);
      const { requestId: _a, ...aliceErr } = withAlice.body.error ?? {};
      const { requestId: _r, ...randomErr } = withRandom.body.error ?? {};
      expect(aliceErr).toEqual(randomErr);
      expect(withAlice.body.data).toEqual(withRandom.body.data);
    });
  }

  it("changed nothing Alice owns", async () => {
    expect(await aliceState()).toBe(before);
  });

  it("lists none of Alice's records to Bob", async () => {
    const lists = ["/wallets", "/transactions", "/payments/requests", "/payments/links", "/payments/recipients", "/payments/recurring", "/security/sessions", "/security/devices", "/security/events", "/security/approvals", "/security/apps", "/notifications", "/swaps/orders"];
    const ids = Object.entries(A).filter(([k]) => k !== "bobWallet" && k !== "asset").map(([, v]) => v);
    for (const url of lists) {
      const r = await api(bob).get(url);
      expect(r.status, url).toBe(200);
      const text = JSON.stringify(r.body);
      for (const id of ids) expect(text.includes(id), `${url} leaks ${id}`).toBe(false);
    }
  });

  it("keeps admin routes from a normal user", async () => {
    expect((await api(bob).get("/admin/users")).status).toBe(403);
    expect((await api(bob).patch(`/admin/users/${alice.userId}/status`, { status: "SUSPENDED", reason: "x" })).status).toBe(403);
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: alice.userId } })).status).toBe("ACTIVE");
  });

  it("rejects ids that aren't UUIDs before touching the database", async () => {
    for (const url of ["/wallets/1", "/transactions/1%20OR%201=1", "/payments/requests/..%2Fadmin", `/swaps/orders/${"a".repeat(500)}`]) {
      const r = await api(bob).get(url);
      expect([400, 404, 422], url).toContain(r.status);
      expect(JSON.stringify(r.body)).not.toMatch(/prisma|SELECT|syntax|stack/i);
    }
  });
});

describe("error responses don't leak internals", () => {
  it("answers an unexpected failure with a generic 500 and a request id only", async () => {
    const usdc = await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } });
    const r = await api(alice).post("/swaps/quote", { accountId: A.account, fromNetworkId: NET, toNetworkId: NET, fromAssetId: A.asset!, toAssetId: usdc.id, amount: "0.1" });
    expect(r.status).toBe(500);
    expect(r.body.error).toMatchObject({ code: "INTERNAL", message: "Something went wrong" });
    expect(r.body.error.requestId).toBeTruthy();
    expect(JSON.stringify(r.body)).not.toMatch(/hunter2|postgresql|db\.internal|\.js:\d+|stack|at \//);
  });

  it("answers malformed JSON and oversized bodies without echoing them", async () => {
    const bad = await bob.agent.post("/api/v1/payments/recipients").set({ "X-CSRF-Token": bob.csrf, "Content-Type": "application/json" }).send('{"name": "x", "secret": "s3cr3t-value"');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("BAD_REQUEST");
    expect(JSON.stringify(bad.body)).not.toContain("s3cr3t-value");
  });

  it("doesn't echo unknown fields back in validation errors", async () => {
    const r = await api(bob).post("/payments/recipients", { name: "x", family: "EVM", address: "0x000000000000000000000000000000000000dead", privateKey: "0xdeadbeefsecret" });
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.body)).not.toContain("0xdeadbeefsecret");
  });
});
