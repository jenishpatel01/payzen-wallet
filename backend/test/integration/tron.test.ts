import { utils as tw } from "tronweb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TronAdapter } from "../../src/modules/chains/tron.adapter.js";
import { TxMonitorService } from "../../src/modules/transactions/tx-monitor.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { assetId } from "../helpers/wallet.js";

/**
 * TRON Nile end to end through the HTTP API, against the in-memory full node
 * (MOCKED). The test signs with TronWeb exactly as TronLink would; the backend
 * never sees the key.
 */

let ctx: TestContext;
let monitor: TxMonitorService;
beforeAll(async () => {
  ctx = await createTestApp();
  monitor = ctx.app.get(TxMonitorService);
});
afterAll(async () => {
  await ctx.app.close();
});

const NET = "tron-nile";
const USDT = "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf";
type Acct = { privateKey: string; address: { base58: string } };
let alice: Session;
let wallet: Acct;
let walletId: string;
let accountId: string;
let recipient: Acct;

const sign = (pk: string, u: Record<string, unknown>) => {
  const s = tw.crypto.signTransaction(pk, { txID: u.txID, raw_data: u.raw_data, raw_data_hex: u.raw_data_hex }) as { txID: string; raw_data_hex: string; signature: string[] };
  return JSON.stringify({ txID: s.txID, raw_data_hex: s.raw_data_hex, signature: s.signature });
};

beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  ctx.tron.txs.clear();
  Object.assign(ctx.tron, { down: false, rejectNext: null, freeNetUsed: 0 });
  ctx.tron.tokens.clear();
  ctx.tron.addToken(USDT, { symbol: "USDT", name: "Tether USD", decimals: 6 });
  alice = await signUp(ctx, "tron-alice@example.com", "Alice");
  wallet = tw.accounts.generateAccount() as Acct;
  recipient = tw.accounts.generateAccount() as Acct;
  const res = await api(alice).post("/wallets", { name: "TRON", kind: "SELF_CUSTODY_CREATED", connector: "tronlink", accounts: [{ family: "TRON", address: wallet.address.base58 }] });
  expect(res.status).toBe(201);
  walletId = res.body.data.id;
  accountId = res.body.data.accounts[0].id;
  ctx.tron.setTrx(wallet.address.base58, 50_000_000n);
  ctx.tron.setTrx(recipient.address.base58, 1n);
});

describe("TRON accounts", () => {
  it("stores base58 addresses and rejects EVM or malformed ones", async () => {
    const w = (await api(alice).get(`/wallets/${walletId}`)).body.data;
    expect(w.accounts[0]).toMatchObject({ family: "tron", address: wallet.address.base58 });
    const bad = await api(alice).post("/wallets", { name: "x", kind: "WATCH_ONLY", accounts: [{ family: "TRON", address: "0x000000000000000000000000000000000000dEaD" }] });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe("INVALID_ADDRESS");
    expect(bad.body.error.message).toMatch(/TRON/);
  });

  it("proves ownership with a TIP-191 signed message", async () => {
    const ch = (await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-challenge`)).body.data;
    expect(ch.signWith).toMatch(/TIP-191/);
    const other = tw.accounts.generateAccount() as Acct;
    const wrong = tw.message.signMessage(ch.message, other.privateKey);
    expect((await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-proof`, { challengeId: ch.challengeId, signature: wrong })).status).toBe(422);
    const ch2 = (await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-challenge`)).body.data;
    const good = tw.message.signMessage(ch2.message, wallet.privateKey);
    const ok = await api(alice).post(`/wallets/${walletId}/accounts/${accountId}/ownership-proof`, { challengeId: ch2.challengeId, signature: good });
    expect(ok.status).toBe(201);
    expect(ok.body.data.ownershipVerified).toBe(true);
  });

  it("tracks TRX automatically and reports live balances", async () => {
    const res = await api(alice).post(`/wallets/${walletId}/balances/refresh`);
    expect(res.status).toBe(201);
    const assets = (await api(alice).get(`/wallets/${walletId}/assets`)).body.data;
    const trx = assets.find((a: { symbol: string; networkId: string }) => a.symbol === "TRX" && a.networkId === NET);
    expect(trx.balance.base).toBe("50000000");
  });
});

describe("TRON send lifecycle", () => {
  const prepare = async (body: object = {}) => {
    const trxId = await assetId(ctx, NET, "TRX");
    return api(alice).post("/transactions/prepare", { accountId, networkId: NET, assetId: trxId, to: recipient.address.base58, amount: "2.5", feeSpeed: "standard", ...body });
  };

  it("prepares, verifies, broadcasts and confirms a TRX transfer only at 19 blocks", async () => {
    const p = await prepare();
    expect(p.status).toBe(200);
    const d = p.body.data;
    expect(d.unsignedTransaction).toMatchObject({ family: "tron", visible: false });
    expect(d.review).toMatchObject({ to: recipient.address.base58, amount: { base: "2500000", formatted: "2.5" } });
    expect(d.review.fee.method).toMatch(/TRON resources/);
    expect(d.analysis.action).toBe("native_transfer");
    expect(d.analysis.destination.address).toBe(recipient.address.base58);

    const submit = await api(alice).post("/transactions/submit", { intentId: d.intentId, signedTransaction: sign(wallet.privateKey, d.unsignedTransaction) }, { "Idempotency-Key": "tron-send-0001" });
    expect(submit.status).toBe(200);
    const tx = submit.body.data;
    expect(tx).toMatchObject({ hash: d.unsignedTransaction.txID, status: "pending", intentVerified: true });

    ctx.tron.include(tx.hash);
    await monitor.checkOne(tx.id);
    expect((await api(alice).get(`/transactions/${tx.id}`)).body.data.status).toBe("pending");
    ctx.tron.mine(18);
    await monitor.checkOne(tx.id);
    const done = (await api(alice).get(`/transactions/${tx.id}`)).body.data;
    expect(done).toMatchObject({ status: "confirmed", confirmations: 19 });
    expect(ctx.tron.trx.get(recipient.address.base58)).toBe(2_500_001n);
  });

  it("sends TRC-20 USDT with the real recipient in the review and analysis", async () => {
    ctx.tron.setToken(USDT, wallet.address.base58, 10_000_000n);
    const usdt = await assetId(ctx, NET, "USDT");
    const p = await prepare({ assetId: usdt, amount: "3" });
    expect(p.status).toBe(200);
    expect(p.body.data.analysis).toMatchObject({ action: "token_transfer", destination: { address: recipient.address.base58, isContract: false } });
    expect(p.body.data.analysis.riskIndicators.map((i: { code: string }) => i.code)).not.toContain("SEND_TO_TOKEN_CONTRACT");
    expect(p.body.data.unsignedTransaction.raw_data.fee_limit).toBeGreaterThan(0);
    const submit = await api(alice).post("/transactions/submit", { intentId: p.body.data.intentId, signedTransaction: sign(wallet.privateKey, p.body.data.unsignedTransaction) });
    expect(submit.status).toBe(200);
    ctx.tron.include(submit.body.data.hash);
    ctx.tron.mine(20);
    await monitor.checkOne(submit.body.data.id);
    expect((await api(alice).get(`/transactions/${submit.body.data.id}`)).body.data.status).toBe("confirmed");
    expect(ctx.tron.tokens.get(USDT)!.balances.get(recipient.address.base58)).toBe(3_000_000n);
  });

  it("warns when sending tokens to the token contract itself", async () => {
    ctx.tron.setToken(USDT, wallet.address.base58, 10_000_000n);
    const usdt = await assetId(ctx, NET, "USDT");
    const p = await prepare({ assetId: usdt, amount: "1", to: USDT });
    expect(p.body.data.analysis.riskIndicators.map((i: { code: string }) => i.code)).toContain("SEND_TO_TOKEN_CONTRACT");
  });

  it("rejects a transaction signed by another key and records a security event", async () => {
    const p = await prepare();
    const other = tw.accounts.generateAccount() as Acct;
    const res = await api(alice).post("/transactions/submit", { intentId: p.body.data.intentId, signedTransaction: sign(other.privateKey, p.body.data.unsignedTransaction) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("SIGNED_TX_MISMATCH");
    expect(await ctx.prisma.securityEvent.count({ where: { type: "HIGH_RISK_TRANSACTION_SUBMITTED" } })).toBe(1);
  });

  it("verifies a wallet-broadcast transaction by its id", async () => {
    const p = await prepare();
    const signed = JSON.parse(sign(wallet.privateKey, p.body.data.unsignedTransaction)) as { txID: string };
    // TronLink broadcasts itself; PAYZEN only receives the id.
    const sigs = (JSON.parse(sign(wallet.privateKey, p.body.data.unsignedTransaction)) as { signature: string[] }).signature;
    await ctx.tron.request("/wallet/broadcasthex", { transaction: TronAdapter.encodeSignedHex(p.body.data.unsignedTransaction.raw_data_hex, sigs) }, new AbortController().signal);
    const res = await api(alice).post("/transactions/submit", { intentId: p.body.data.intentId, txHash: signed.txID.toUpperCase() });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ hash: signed.txID, intentVerified: true });
  });

  it("refuses an EVM-style hash for a TRON intent", async () => {
    const p = await prepare();
    const res = await api(alice).post("/transactions/submit", { intentId: p.body.data.intentId, txHash: "not-a-hash" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("SIGNED_TX_INVALID");
  });

  it("refuses to prepare more TRX than the account holds", async () => {
    const res = await prepare({ amount: "51" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("INSUFFICIENT_BALANCE");
  });

  it("marks a broadcast rejected by the node as failed with nothing sent", async () => {
    const p = await prepare();
    ctx.tron.rejectNext = { code: "BANDWITH_ERROR", message: "account bandwidth exhausted" };
    const res = await api(alice).post("/transactions/submit", { intentId: p.body.data.intentId, signedTransaction: sign(wallet.privateKey, p.body.data.unsignedTransaction) });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "failed", failure: { code: "INSUFFICIENT_FUNDS" } });
  });
});

describe("TRON in the registry", () => {
  it("is listed as implemented on a testnet, with TRON capabilities, and its mainnet stays disabled", async () => {
    const list = (await api(alice).get("/networks")).body.data as { id: string; family: string; transactable: boolean; capabilities: { tokenStandards: string[]; feeModel: string } | null; supportLevel: string; enabled: boolean }[];
    const nile = list.find((n) => n.id === NET)!;
    expect(nile).toMatchObject({ family: "tron", transactable: true, capabilities: { tokenStandards: ["TRC-20"], feeModel: "tron-resources" } });
    expect(["mock_tested", "live_read_verified"]).toContain(nile.supportLevel);
    expect(list.find((n) => n.id === "tron")).toMatchObject({ enabled: false, transactable: false, supportLevel: "planned" });
  });
});
