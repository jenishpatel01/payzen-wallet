import { encodeFunctionData, erc20Abi, keccak256, type Hex } from "viem";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TxMonitorService } from "../../src/modules/transactions/tx-monitor.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, ETH, newSigner, signUnsigned } from "../helpers/wallet.js";

/**
 * Contract calls requested by a connected app (WalletConnect eth_sendTransaction):
 * same pipeline as transfers. Priced and analysed server-side, signed on the
 * phone, verified against the intent, confirmed only from the chain. MOCKED node.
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

const NET = "ethereum-sepolia";
const CONTRACT = "0x00000000000000000000000000000000000000c0";
let alice: Session;
let signer: ReturnType<typeof newSigner>;
let accountId: string;

beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  for (const f of Object.values(ctx.evm)) Object.assign(f, { down: false, rejectNext: null, block: 1000n });
  ctx.evm[NET]!.txs.clear();
  ctx.evm[NET]!.nonces.clear();
  alice = await signUp(ctx, "alice@example.com", "Alice");
  signer = newSigner();
  ({ accountId } = await addEvmWallet(alice, signer.address));
  ctx.evm[NET]!.setNative(signer.address, 1n * ETH);
});

const approveData = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: ["0x00000000000000000000000000000000000000d1", 2n ** 256n - 1n] });
const prepareCall = (body: object = {}) => api(alice).post("/transactions/prepare-call", { accountId, networkId: NET, to: CONTRACT, data: approveData, valueBase: "0", origin: "https://app.example", ...body });

describe("prepare-call", () => {
  it("prices and analyses the call and returns an unsigned transaction", async () => {
    const res = await prepareCall();
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.unsignedTransaction).toMatchObject({ family: "evm", chainId: 11155111, data: approveData, value: "0" });
    expect(d.unsignedTransaction.to.toLowerCase()).toBe(CONTRACT);
    expect(d.review).toMatchObject({ value: { base: "0", formatted: "0", symbol: "ETH" }, data: { selector: "0x095ea7b3" }, origin: "https://app.example" });
    // The Copilot flags an unlimited approval requested by an app.
    expect(d.analysis.riskIndicators.map((i: { code: string }) => i.code)).toEqual(expect.arrayContaining([expect.stringMatching(/UNLIMITED/)]));
    const intent = await ctx.prisma.transactionIntent.findUniqueOrThrow({ where: { id: d.intentId } });
    expect(intent.kind).toBe("CONTRACT_CALL");
  });

  it("goes through verification and confirms only from the chain", async () => {
    const d = (await prepareCall()).body.data;
    const signed = await signUnsigned(signer, d.unsignedTransaction);
    const sub = await api(alice).post("/transactions/submit", { intentId: d.intentId, signedTransaction: signed }, { "Idempotency-Key": "call-0001" });
    expect(sub.status).toBe(200);
    expect(sub.body.data.hash).toBe(keccak256(signed));
    expect(sub.body.data.status).toBe("pending");
    ctx.evm[NET]!.include(sub.body.data.hash);
    ctx.evm[NET]!.mine(2);
    await monitor.checkOne(sub.body.data.id);
    expect((await api(alice).get(`/transactions/${sub.body.data.id}`)).body.data.status).toBe("confirmed");
  });

  it("refuses a signed call that differs from the prepared one", async () => {
    const d = (await prepareCall()).body.data;
    const tampered = await signUnsigned(signer, d.unsignedTransaction, { to: "0x00000000000000000000000000000000000000c1" as Hex });
    const sub = await api(alice).post("/transactions/submit", { intentId: d.intentId, signedTransaction: tampered }, { "Idempotency-Key": "call-0002" });
    expect(sub.status).toBe(422);
    expect(sub.body.error.code).toBe("SIGNED_TX_MISMATCH");
  });

  it.each([
    ["mainnet", { networkId: "ethereum" }, "UNSUPPORTED_NETWORK"],
    ["a non-EVM network", { networkId: "solana-devnet" }, "UNSUPPORTED_NETWORK"],
    ["more value than the balance", { valueBase: (5n * ETH).toString(), data: "0x" }, "INSUFFICIENT_FEE_BALANCE"],
    ["malformed calldata", { data: "0x123" }, "VALIDATION_FAILED"],
    ["a non-integer value", { valueBase: "0.5" }, "VALIDATION_FAILED"],
    ["an invalid contract address", { to: "0x1234" }, "INVALID_ADDRESS"],
  ])("rejects %s", async (_n, body, code) => {
    const res = await prepareCall(body);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe(code);
  });
});
