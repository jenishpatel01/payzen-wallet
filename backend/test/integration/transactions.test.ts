import { decodeFunctionData, erc20Abi, keccak256, type Hex } from "viem";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TxMonitorService } from "../../src/modules/transactions/tx-monitor.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, assetId, ETH, newSigner, signUnsigned } from "../helpers/wallet.js";

let ctx: TestContext;
let monitor: TxMonitorService;
beforeAll(async () => {
  ctx = await createTestApp();
  monitor = ctx.app.get(TxMonitorService);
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
  alice = await signUp(ctx, "alice@example.com", "Alice");
  signer = newSigner();
  ({ accountId } = await addEvmWallet(alice, signer.address));
  ethId = await assetId(ctx, NET, "ETH");
  ctx.evm[NET]!.setNative(signer.address, 1n * ETH);
});

const prepare = (s: Session, body: object) => api(s).post("/transactions/prepare", { accountId, networkId: NET, assetId: ethId, to: RECIPIENT, amount: "0.1", ...body });

describe("prepare", () => {
  it("returns a priced, analysed, unsigned transaction built from live chain data", async () => {
    const res = await prepare(alice, {});
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.unsignedTransaction).toMatchObject({ family: "evm", chainId: 11155111, to: "0x00000000000000000000000000000000000000B0", value: (ETH / 10n).toString(), data: "0x", nonce: 0, type: "eip1559", gas: "21000" });
    expect(d.review.amount).toEqual({ base: (ETH / 10n).toString(), formatted: "0.1" });
    expect(d.review.fee.estimate).toBe(true);
    expect(d.review.fee.options.map((o: { speed: string }) => o.speed)).toEqual(["slow", "standard", "fast"]);
    expect(d.review.fee.method).toMatch(/eth_feeHistory/);
    expect(d.analysis.action).toBe("native_transfer");
    expect(d.analysis.riskIndicators.map((i: { code: string }) => i.code)).toContain("NEW_RECIPIENT");
    expect(d.analysis.riskIndicators.every((i: { basis: string }) => ["verified", "heuristic"].includes(i.basis))).toBe(true);
    expect(JSON.stringify(d.analysis)).not.toMatch(/\bsafe\b/i);
    expect(new Date(d.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("builds ERC-20 transfers with exact base units (no floating point)", async () => {
    const usdc = await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } });
    ctx.evm[NET]!.setToken(usdc.contractAddress!, signer.address, 100_000_000n);
    const res = await prepare(alice, { assetId: usdc.id, amount: "12.345678" });
    expect(res.status).toBe(200);
    const u = res.body.data.unsignedTransaction;
    expect(u.to.toLowerCase()).toBe(usdc.contractAddress);
    expect(u.value).toBe("0");
    const call = decodeFunctionData({ abi: erc20Abi, data: u.data });
    expect(call.functionName).toBe("transfer");
    expect(call.args).toEqual([expect.stringMatching(/^0x0+b0$/i), 12_345_678n]);
    expect(res.body.data.analysis.action).toBe("token_transfer");
  });

  it.each([
    ["invalid address", { to: "0x1234" }, 422, "INVALID_ADDRESS"],
    ["Solana address on an EVM network", { to: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" }, 422, "INVALID_ADDRESS"],
    ["unknown network", { networkId: "dogechain" }, 422, "UNSUPPORTED_NETWORK"],
    ["planned (disabled) mainnet", { networkId: "ethereum" }, 422, "UNSUPPORTED_NETWORK"],
    ["bitcoin", { networkId: "bitcoin" }, 422, "UNSUPPORTED_NETWORK"],
    ["too many decimals", { amount: "0.0000000000000000001" }, 422, "INVALID_AMOUNT"],
    ["zero", { amount: "0" }, 422, "INVALID_AMOUNT"],
    ["insufficient balance", { amount: "5" }, 422, "INSUFFICIENT_BALANCE"],
    ["number instead of decimal string", { amount: 0.1 }, 422, "VALIDATION_FAILED"],
  ])("rejects %s", async (_name, body, status, code) => {
    const res = await prepare(alice, body);
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
  });

  it("checks that the balance covers amount + maximum fee", async () => {
    ctx.evm[NET]!.setNative(signer.address, ETH / 10n);
    const res = await prepare(alice, { amount: "0.1" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("INSUFFICIENT_FEE_BALANCE");
  });

  it("blocks mainnet when ALLOW_MAINNET is off, even if the network is enabled", async () => {
    await ctx.prisma.blockchainNetwork.update({ where: { id: "ethereum" }, data: { enabled: true, integrationStatus: "IMPLEMENTED" } });
    ctx.env.rpcUrls.ethereum = ["https://rpc.invalid/mainnet"];
    try {
      const res = await prepare(alice, { networkId: "ethereum", assetId: await assetId(ctx, "ethereum", "ETH") });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe("MAINNET_DISABLED");
    } finally {
      delete ctx.env.rpcUrls.ethereum;
    }
  });

  it("reports an unavailable RPC provider as 503 without creating anything", async () => {
    ctx.evm[NET]!.down = true;
    const res = await prepare(alice, {});
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("RPC_UNAVAILABLE");
    expect(await ctx.prisma.transactionIntent.count()).toBe(0);
  });

  it("doesn't let another user prepare from this account", async () => {
    const bob = await signUp(ctx, "bob@example.com");
    const res = await api(bob).post("/transactions/prepare", { accountId, networkId: NET, assetId: ethId, to: RECIPIENT, amount: "0.1" });
    expect(res.status).toBe(404);
  });
});

describe("submit + confirmation", () => {
  async function prepared() {
    const res = await prepare(alice, {});
    return { intentId: res.body.data.intentId as string, unsigned: res.body.data.unsignedTransaction as Record<string, unknown> };
  }

  it("verifies, broadcasts, and only confirms from chain confirmations", async () => {
    const { intentId, unsigned } = await prepared();
    const signed = await signUnsigned(signer, unsigned);
    const res = await api(alice).post("/transactions/submit", { intentId, signedTransaction: signed }, { "Idempotency-Key": "submit-0001" });
    expect(res.status).toBe(200);
    const tx = res.body.data;
    expect(tx.hash).toBe(keccak256(signed));
    expect(tx.status).toBe("pending");
    expect(tx.uiStatus).toBe("pending");
    expect(tx.intentVerified).toBe(true);
    expect(ctx.evm[NET]!.txs.has(tx.hash)).toBe(true);

    // Signing and broadcasting is NOT confirmation.
    await monitor.checkOne(tx.id);
    expect((await api(alice).get(`/transactions/${tx.id}`)).body.data.status).toBe("pending");

    ctx.evm[NET]!.include(tx.hash);
    await monitor.checkOne(tx.id);
    const included = (await api(alice).get(`/transactions/${tx.id}`)).body.data;
    expect(included).toMatchObject({ status: "pending", confirmations: 1, requiredConfirmations: 3 });

    ctx.evm[NET]!.mine(2);
    await monitor.checkOne(tx.id);
    const done = (await api(alice).get(`/transactions/${tx.id}`)).body.data;
    expect(done.status).toBe("confirmed");
    expect(done.confirmations).toBe(3);
    expect(done.fee).toEqual({ base: (21_000n * 1_100_000_000n).toString(), formatted: "0.0000231", symbol: "ETH" });
    expect(done.events.map((e: { type: string }) => e.type)).toEqual(["SUBMITTED", "BROADCAST_ACCEPTED", "INCLUDED", "CONFIRMED"]);
    const titles = (await ctx.prisma.notification.findMany({ where: { userId: alice.userId } })).map((n) => n.title);
    expect(titles).toEqual(expect.arrayContaining(["Transaction submitted", "Transaction confirmed"]));
  });

  it("is idempotent: same key + body replays, same key + different body is rejected", async () => {
    const { intentId, unsigned } = await prepared();
    const signed = await signUnsigned(signer, unsigned);
    const body = { intentId, signedTransaction: signed };
    const a = await api(alice).post("/transactions/submit", body, { "Idempotency-Key": "dup-key-123" });
    const b = await api(alice).post("/transactions/submit", body, { "Idempotency-Key": "dup-key-123" });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body.data.id).toBe(a.body.data.id);
    expect(await ctx.prisma.transaction.count()).toBe(1);
    expect(ctx.evm[NET]!.calls.filter((c) => c === "eth_sendRawTransaction").length).toBeGreaterThanOrEqual(1);

    // A genuinely different body: flip the last hex digit (replacing it with a fixed "0" was a no-op 1 time in 16).
    const changed = `${signed.slice(0, -1)}${signed.endsWith("0") ? "1" : "0"}`;
    const other = await api(alice).post("/transactions/submit", { ...body, signedTransaction: changed }, { "Idempotency-Key": "dup-key-123" });
    expect(other.status).toBe(422);
    expect(other.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("one intent can be submitted once (without a key too)", async () => {
    const { intentId, unsigned } = await prepared();
    const signed = await signUnsigned(signer, unsigned);
    expect((await api(alice).post("/transactions/submit", { intentId, signedTransaction: signed })).status).toBe(200);
    const again = await api(alice).post("/transactions/submit", { intentId, signedTransaction: signed });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe("INTENT_CONSUMED");
  });

  it("rejects a signed transaction that differs from the reviewed one", async () => {
    const { intentId, unsigned } = await prepared();
    const tampered = await signUnsigned(signer, unsigned, { value: 9n * (ETH / 10n) });
    const res = await api(alice).post("/transactions/submit", { intentId, signedTransaction: tampered });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("SIGNED_TX_MISMATCH");
    expect(ctx.evm[NET]!.txs.size).toBe(0);
    expect(await ctx.prisma.securityEvent.count({ where: { userId: alice.userId, type: "HIGH_RISK_TRANSACTION_SUBMITTED" } })).toBe(1);
  });

  it("rejects a transaction signed by a different key", async () => {
    const { intentId, unsigned } = await prepared();
    const res = await api(alice).post("/transactions/submit", { intentId, signedTransaction: await signUnsigned(newSigner(), unsigned) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("SIGNED_TX_MISMATCH");
  });

  it("rejects garbage and expired intents", async () => {
    const { intentId, unsigned } = await prepared();
    expect((await api(alice).post("/transactions/submit", { intentId, signedTransaction: "0xdeadbeef" })).body.error.code).toBe("SIGNED_TX_INVALID");
    await ctx.prisma.transactionIntent.update({ where: { id: intentId }, data: { expiresAt: new Date(Date.now() - 1) } });
    const res = await api(alice).post("/transactions/submit", { intentId, signedTransaction: await signUnsigned(signer, unsigned) });
    expect(res.body.error.code).toBe("INTENT_EXPIRED");
  });

  it("marks reverted transactions failed from the receipt", async () => {
    const { intentId, unsigned } = await prepared();
    const tx = (await api(alice).post("/transactions/submit", { intentId, signedTransaction: await signUnsigned(signer, unsigned) })).body.data;
    ctx.evm[NET]!.include(tx.hash, false);
    await monitor.checkOne(tx.id);
    const done = (await api(alice).get(`/transactions/${tx.id}`)).body.data;
    expect(done.status).toBe("failed");
    expect(done.failure.code).toBe("REVERTED");
  });

  it("records network rejections as failed with a plain-language reason", async () => {
    const { intentId, unsigned } = await prepared();
    ctx.evm[NET]!.rejectNext = "nonce too low";
    const tx = (await api(alice).post("/transactions/submit", { intentId, signedTransaction: await signUnsigned(signer, unsigned) })).body.data;
    expect(tx.status).toBe("failed");
    expect(tx.failure.code).toBe("NONCE_TOO_LOW");
    expect(tx.failure.reason).toMatch(/No funds were sent/);
  });

  it("keeps the signed payload when the RPC is down and rebroadcasts later", async () => {
    const { intentId, unsigned } = await prepared();
    const signed = await signUnsigned(signer, unsigned);
    ctx.evm[NET]!.down = true;
    const tx = (await api(alice).post("/transactions/submit", { intentId, signedTransaction: signed })).body.data;
    expect(tx.status).toBe("submitted");
    ctx.evm[NET]!.down = false;
    await monitor.checkOne(tx.id);
    expect((await api(alice).get(`/transactions/${tx.id}`)).body.data.status).toBe("pending");
    expect(ctx.evm[NET]!.txs.has(keccak256(signed))).toBe(true);
  });

  it("doesn't mark a transaction failed when a retried broadcast finds it already mined", async () => {
    // The provider took the first broadcast but the answer never came back, so the transaction was
    // left SUBMITTED for the monitor to retry. By the retry it is mined, and the node refuses the
    // same payload with "nonce too low". Funds did leave: this is not "No funds were sent".
    const { intentId, unsigned } = await prepared();
    const signed = await signUnsigned(signer, unsigned);
    const node = ctx.evm[NET]!;
    node.down = true;
    const tx = (await api(alice).post("/transactions/submit", { intentId, signedTransaction: signed })).body.data;
    expect(tx.status).toBe("submitted");
    node.down = false;
    node.include(await node.externalBroadcast(signed));
    node.rejectNext = "nonce too low: next nonce 1, tx nonce 0";
    await monitor.checkOne(tx.id);
    expect((await api(alice).get(`/transactions/${tx.id}`)).body.data.status).toBe("pending");
    node.mine(5);
    await monitor.checkOne(tx.id);
    const done = (await api(alice).get(`/transactions/${tx.id}`)).body.data;
    expect(done.status).toBe("confirmed");
    const titles = (await ctx.prisma.notification.findMany({ where: { userId: alice.userId } })).map((n) => n.title);
    expect(titles).not.toContain("Transaction failed");
  });

  it("applies a confirmation once when two monitors check the same transaction together", async () => {
    // Two API instances (or a slow check overlapping the next claim) can hold the same row.
    const { intentId, unsigned } = await prepared();
    const tx = (await api(alice).post("/transactions/submit", { intentId, signedTransaction: await signUnsigned(signer, unsigned) })).body.data;
    ctx.evm[NET]!.include(tx.hash);
    ctx.evm[NET]!.mine(5);
    await Promise.all([monitor.checkOne(tx.id), monitor.checkOne(tx.id), monitor.checkOne(tx.id)]);
    const events = await ctx.prisma.transactionEvent.groupBy({ by: ["type"], where: { transactionId: tx.id }, _count: true });
    expect(Object.fromEntries(events.map((e) => [e.type, e._count]))).toMatchObject({ INCLUDED: 1, CONFIRMED: 1 });
    const confirmed = await ctx.prisma.notification.count({ where: { userId: alice.userId, title: "Transaction confirmed" } });
    expect(confirmed).toBe(1);
  });

  it("accepts wallet-broadcast hashes only when the chain transaction matches the intent", async () => {
    const { intentId, unsigned } = await prepared();
    const signed = await signUnsigned(signer, unsigned);
    const hash = await ctx.evm[NET]!.externalBroadcast(signed);
    const ok = await api(alice).post("/transactions/submit", { intentId, txHash: hash });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ hash, status: "pending", intentVerified: true });

    const second = await prepared();
    const otherTx = await signUnsigned(signer, { ...second.unsigned, nonce: 1 }, { value: 1n });
    const otherHash = await ctx.evm[NET]!.externalBroadcast(otherTx as Hex);
    const bad = await api(alice).post("/transactions/submit", { intentId: second.intentId, txHash: otherHash });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("SIGNED_TX_MISMATCH");
  });

  it("keeps transactions private to their owner", async () => {
    const { intentId, unsigned } = await prepared();
    const tx = (await api(alice).post("/transactions/submit", { intentId, signedTransaction: await signUnsigned(signer, unsigned) })).body.data;
    const bob = await signUp(ctx, "bob2@example.com");
    expect((await api(bob).get(`/transactions/${tx.id}`)).status).toBe(404);
    expect((await api(bob).get("/transactions")).body.data).toEqual([]);
    const second = await prepared();
    expect((await api(bob).post("/transactions/submit", { intentId: second.intentId, txHash: `0x${"ab".repeat(32)}` })).status).toBe(404);
  });

  it("paginates history with a stable cursor", async () => {
    for (let i = 0; i < 3; i++) {
      const { intentId, unsigned } = await prepared();
      // Each prepare sees the previous broadcast as pending and picks the next nonce.
      expect(unsigned.nonce).toBe(i);
      await api(alice).post("/transactions/submit", { intentId, signedTransaction: await signUnsigned(signer, unsigned) });
    }
    const p1 = await api(alice).get("/transactions?limit=2");
    expect(p1.body.data).toHaveLength(2);
    expect(p1.body.meta.nextCursor).toEqual(expect.any(String));
    const p2 = await api(alice).get(`/transactions?limit=2&cursor=${p1.body.meta.nextCursor}`);
    expect(p2.body.data).toHaveLength(1);
    expect(p2.body.meta.nextCursor).toBeNull();
    const ids = [...p1.body.data, ...p2.body.data].map((t: { id: string }) => t.id);
    expect(new Set(ids).size).toBe(3);
  });
});
