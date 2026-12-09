import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ChainsService } from "../../src/modules/chains/chains.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, assetId, ETH, newSigner, signUnsigned } from "../helpers/wallet.js";

/** TRANSACTIONS_PAUSED: the incident switch that stops new outgoing transactions. */
const NET = "ethereum-sepolia";

let ctx: TestContext;
let alice: Session;
let accountId: string;
let eth: string;
const signer = newSigner();

beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  ctx.evm[NET]!.txs.clear();
  ctx.evm[NET]!.setNative(signer.address, 2n * ETH);
  alice = await signUp(ctx, "alice@example.com");
  await signUp(ctx, "bob@example.com").then((bob) => api(bob).put("/users/me/username", { username: "bob" }));
  ({ accountId } = await addEvmWallet(alice, signer.address));
  eth = await assetId(ctx, NET, "ETH");
});
afterEach(() => {
  ctx.env.TRANSACTIONS_PAUSED = false;
});

const prepare = () => api(alice).post("/transactions/prepare", { accountId, networkId: NET, assetId: eth, to: "0x000000000000000000000000000000000000beef", amount: "0.01" });
const paused = (res: { status: number; body: { error?: { code: string } } }) => {
  expect(res.status).toBe(503);
  expect(res.body.error?.code).toBe("TRANSACTIONS_PAUSED");
};

describe("transaction pause", () => {
  it("refuses new transfers, contract calls and swaps while paused", async () => {
    ctx.env.TRANSACTIONS_PAUSED = true;
    paused(await prepare());
    paused(await api(alice).post("/transactions/prepare-call", { accountId, networkId: NET, to: "0x000000000000000000000000000000000000dead", data: "0x", valueBase: "0" }));
    paused(await api(alice).post("/swaps/execute", { quoteId: "6f1c2a8e-3b4d-4c5e-9f60-718293a4b5c6" }));
    expect(await ctx.prisma.transactionIntent.count()).toBe(0);
  });

  it("refuses to submit a transaction prepared before the pause, and accepts it after", async () => {
    const prep = await prepare();
    expect(prep.status).toBe(200);
    const signed = await signUnsigned(signer, prep.body.data.unsignedTransaction);

    ctx.env.TRANSACTIONS_PAUSED = true;
    paused(await api(alice).post("/transactions/submit", { intentId: prep.body.data.intentId, signedTransaction: signed }));
    expect(ctx.evm[NET]!.txs.size).toBe(0); // nothing broadcast
    expect(await ctx.prisma.transaction.count()).toBe(0);

    ctx.env.TRANSACTIONS_PAUSED = false;
    const sent = await api(alice).post("/transactions/submit", { intentId: prep.body.data.intentId, signedTransaction: signed });
    expect(sent.status).toBe(200);
    expect(ctx.evm[NET]!.txs.size).toBe(1);
  });

  it("still allows revoking a token approval", () => {
    ctx.env.TRANSACTIONS_PAUSED = true;
    const chains = ctx.app.get(ChainsService);
    expect(() => chains.assertTransactionsOpen("APPROVAL_REVOKE")).not.toThrow();
    for (const kind of ["TRANSFER", "CONTRACT_CALL", "SWAP"] as const) expect(() => chains.assertTransactionsOpen(kind)).toThrow();
  });
});
