import { utils as tw } from "tronweb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { IndexerService, errorName } from "../../src/modules/indexer/indexer.service.js";
import { TxMonitorService } from "../../src/modules/transactions/tx-monitor.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, newSigner } from "../helpers/wallet.js";

/**
 * Incoming-transfer indexer against the in-memory EVM and TRON nodes (MOCKED):
 * detection, confirmation depth, reorganisations, idempotency, failures.
 */

let ctx: TestContext;
let indexer: IndexerService;
beforeAll(async () => {
  ctx = await createTestApp({ envOverrides: { INDEXER_MAX_BLOCKS: 50, INDEXER_BACKFILL_BLOCKS: 5, INDEXER_NATIVE_SCAN: true, INDEXER_INTERVAL_MS: 1000 } });
  indexer = ctx.app.get(IndexerService);
});
afterAll(async () => {
  await ctx.app.close();
});

const NET = "ethereum-sepolia";
const USDC = "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238";
const STRANGER = "0x00000000000000000000000000000000000000aa";
let alice: Session;
let address: string;

const fake = () => ctx.evm[NET]!;
const incoming = async () => (await api(alice).get("/transactions?direction=IN")).body.data as { hash: string; status: string; amount: { formatted: string }; asset: { symbol: string } | null; failure: { code: string; reason: string } | null; confirmations: number }[];

beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  for (const f of Object.values(ctx.evm)) {
    Object.assign(f, { down: false, block: 1000n });
    f.txs.clear();
    f.transferLogs = [];
    f.blockHashes.clear();
  }
  Object.assign(ctx.tron, { down: false });
  ctx.tron.txs.clear();
  alice = await signUp(ctx, "indexer@example.com", "Alice");
  address = newSigner().address.toLowerCase();
  await addEvmWallet(alice, address);
});

describe("EVM deposits", () => {
  it("detects a token deposit, shows it pending, and confirms it only at depth", async () => {
    const hash = fake().externalToken(USDC, STRANGER, address, 25_000_000n);
    await indexer.tick();
    let rows = await incoming();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ hash, status: "pending", amount: { formatted: "25" }, asset: { symbol: "USDC" } });
    expect(await ctx.prisma.chainTransfer.count({ where: { status: "PENDING" } })).toBe(1);

    fake().mine(1); // 2 of 3 confirmations
    await indexer.tick();
    expect((await incoming())[0]!.status).toBe("pending");

    fake().mine(1);
    await indexer.tick();
    rows = await incoming();
    expect(rows[0]).toMatchObject({ status: "confirmed", confirmations: 3 });
    const n = await ctx.prisma.notification.findFirst({ where: { title: "Payment received" } });
    expect(n?.body).toMatch(/25 USDC arrived on Ethereum Sepolia/);
  });

  it("detects native deposits from block bodies and records failed ones without showing them", async () => {
    const ok = fake().externalNative(STRANGER, address, 10n ** 17n);
    const failed = fake().externalNative(STRANGER, address, 5n * 10n ** 17n, false);
    await indexer.tick(); // scan
    fake().mine(5);
    await indexer.tick(); // settle
    const rows = await incoming();
    expect(rows.map((r) => r.hash)).toEqual([ok]);
    expect(rows[0]).toMatchObject({ status: "confirmed", amount: { formatted: "0.1" } });
    expect(await ctx.prisma.chainTransfer.findFirst({ where: { txHash: failed } })).toMatchObject({ status: "FAILED" });
  });

  it("ignores tokens that are not in the registry", async () => {
    fake().externalToken("0x00000000000000000000000000000000000bad00", STRANGER, address, 1n);
    await indexer.tick();
    expect(await incoming()).toEqual([]);
    expect(await ctx.prisma.chainTransfer.count()).toBe(0);
  });

  it("is idempotent when the same range is scanned again", async () => {
    fake().externalToken(USDC, STRANGER, address, 1_000_000n);
    await indexer.tick();
    await ctx.prisma.indexerCursor.updateMany({ data: { nextBlock: 990n } });
    await indexer.tick();
    expect(await ctx.prisma.chainTransfer.count()).toBe(1);
    expect(await incoming()).toHaveLength(1);
  });

  it("starts its first scan a bounded window behind the head", async () => {
    fake().block = 5000n;
    await indexer.tick();
    const c = await ctx.prisma.indexerCursor.findUniqueOrThrow({ where: { networkId_stream: { networkId: NET, stream: "blocks" } } });
    expect(c.nextBlock).toBe(5001n); // scanned 4995..5000
  });

  it("handles a reorganisation: drops the transfer, rescans, and confirms it in its new block", async () => {
    const hash = fake().externalToken(USDC, STRANGER, address, 7_000_000n);
    const block = fake().block;
    await indexer.tick();
    // The block is replaced before reaching depth.
    fake().blockHashes.set(block, `0x${"ee".repeat(32)}`);
    fake().transferLogs = [];
    fake().mine(3);
    await indexer.tick();
    let row = (await incoming())[0]!;
    expect(row).toMatchObject({ hash, status: "dropped", failure: { code: "REORGED" } });
    expect(await ctx.prisma.chainTransfer.findFirst({ where: { txHash: hash } })).toMatchObject({ status: "REORGED" });

    // Re-included two blocks later.
    fake().transferLogs.push({ token: USDC, from: STRANGER, to: address, value: 7_000_000n, block: fake().block - 1n, txHash: hash, logIndex: 0 });
    await indexer.tick();
    row = (await incoming())[0]!;
    expect(row.status).toBe("pending");
    fake().mine(3);
    await indexer.tick();
    expect((await incoming())[0]).toMatchObject({ status: "confirmed", failure: null });
    expect(await ctx.prisma.chainTransfer.count()).toBe(1);
  });

  it("backs off on RPC failure and invents nothing", async () => {
    fake().externalToken(USDC, STRANGER, address, 1n);
    fake().down = true;
    const reports = await indexer.tick();
    expect(reports.find((r) => r.networkId === NET)?.error).toBeTruthy();
    expect(await incoming()).toEqual([]);
    const cursor = await ctx.prisma.indexerCursor.findUniqueOrThrow({ where: { networkId_stream: { networkId: NET, stream: "blocks" } } });
    expect(cursor.failures).toBe(1);
    expect(cursor.retryAfter!.getTime()).toBeGreaterThan(Date.now());
    expect(cursor.lastError).toMatch(/RpcUnavailableError|HttpRequestError/);
    fake().down = false;
    // While backing off the stream is skipped, even though the provider is back.
    await ctx.prisma.indexerCursor.updateMany({ where: { networkId: NET }, data: { retryAfter: new Date(Date.now() + 60_000) } });
    await indexer.tick();
    expect(await incoming()).toEqual([]);
    await ctx.prisma.indexerCursor.updateMany({ data: { retryAfter: null } });
    await indexer.tick();
    expect(await incoming()).toHaveLength(1);
  });

  it("leaves incoming transactions to the indexer, not the outgoing-transaction monitor", async () => {
    fake().externalToken(USDC, STRANGER, address, 1n);
    await indexer.tick();
    fake().mine(10);
    await ctx.app.get(TxMonitorService).tick();
    expect((await incoming())[0]!.status).toBe("pending"); // monitor didn't touch it
  });
});

describe("TRON deposits", () => {
  it("detects TRX and TRC-20 deposits and confirms them at 19 blocks", async () => {
    const owner = (tw.accounts.generateAccount() as { address: { base58: string } }).address.base58;
    const sender = (tw.accounts.generateAccount() as { address: { base58: string } }).address.base58;
    const usdt = "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf";
    await api(alice).post("/wallets", { name: "T", kind: "WATCH_ONLY", accounts: [{ family: "TRON", address: owner }] });
    ctx.tron.tokens.clear();
    ctx.tron.addToken(usdt, { symbol: "USDT", name: "Tether USD", decimals: 6 });
    ctx.tron.setToken(usdt, sender, 50_000_000n);
    ctx.tron.setTrx(sender, 100_000_000n);
    const trxTx = ctx.tron.external("trx", sender, owner, 3_000_000n);
    const usdtTx = ctx.tron.external("trc20", sender, owner, 12_500_000n, usdt);
    await indexer.tick();
    let rows = await incoming();
    expect(rows.map((r) => r.hash).sort()).toEqual([trxTx, usdtTx].sort());
    expect(rows.every((r) => r.status === "pending")).toBe(true);
    ctx.tron.mine(19);
    await indexer.tick();
    rows = await incoming();
    expect(rows.every((r) => r.status === "confirmed")).toBe(true);
    expect(rows.map((r) => `${r.amount.formatted} ${r.asset?.symbol}`).sort()).toEqual(["12.5 USDT", "3 TRX"]);
  });

  it("treats a replaced TRON block as a reorganisation", async () => {
    const owner = (tw.accounts.generateAccount() as { address: { base58: string } }).address.base58;
    await api(alice).post("/wallets", { name: "T", kind: "WATCH_ONLY", accounts: [{ family: "TRON", address: owner }] });
    ctx.tron.setTrx("TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL", 10_000_000n);
    const id = ctx.tron.external("trx", "TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL", owner, 1_000_000n);
    const block = ctx.tron.block;
    await indexer.tick();
    ctx.tron.blockIdOverride.set(block, "ff".repeat(32));
    ctx.tron.txs.get(id)!.blockNumber = undefined; // gone from the new chain
    ctx.tron.mine(25);
    await indexer.tick();
    expect((await incoming()).find((r) => r.hash === id)).toMatchObject({ status: "dropped", failure: { code: "REORGED" } });
  });
});

describe("cursor leases", () => {
  it("lets only one instance scan a stream at a time", async () => {
    await indexer.tick();
    await ctx.prisma.indexerCursor.updateMany({ data: { leaseUntil: new Date(Date.now() + 60_000) } });
    const reports = await indexer.tick();
    expect(reports.find((r) => r.networkId === NET)?.error).toBe("leased or backing off");
  });
});

it("never stores provider URLs (which can carry keys) in cursor errors", () => {
  const err = Object.assign(new Error("HTTP request failed. URL: https://eth-sepolia.g.alchemy.com/v2/SECRET123 status 503"), { name: "HttpRequestError" });
  expect(errorName(err)).toBe("HttpRequestError: HTTP request failed. URL: eth-sepolia.g.alchemy.com status 503");
});
