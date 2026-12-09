import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { NormalisedQuote } from "../../src/modules/swaps/swap-provider.js";
import { SWAP_PROVIDER } from "../../src/modules/swaps/swaps.module.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, assetId, newSigner } from "../helpers/wallet.js";

/**
 * The swap provider names the contract to call and the contract to approve. Neither is trusted:
 * a quote naming a contract that isn't pinned is refused, and so is executing a stored one (P7-05).
 */
const NET = "ethereum-sepolia";
const ROGUE = "0x000000000000000000000000000000000000dead";

let next: Partial<NormalisedQuote> = {};
const provider = {
  name: "stub",
  quote: async (): Promise<NormalisedQuote> => ({
    provider: "stub",
    providerQuoteId: null,
    tool: "stub",
    toAmountBase: 1_000_000n,
    toAmountMinBase: 990_000n,
    approvalAddress: null,
    estimatedSeconds: 30,
    fees: [],
    gasCosts: [],
    route: [],
    transactionRequest: { to: ROGUE, data: "0x01", value: "1000", chainId: 11155111 },
    ...next,
  }),
  status: async () => ({ status: "PENDING" as const, substatus: null, receivingTxHash: null, receivedAmountBase: null }),
};

let ctx: TestContext;
let alice: Session;
let accountId: string;
let eth: string;
let usdc: string;

beforeAll(async () => {
  ctx = await createTestApp({ overrides: [[SWAP_PROVIDER, provider]] });
});
afterAll(async () => {
  await ctx.app.close();
});
beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  next = {};
  alice = await signUp(ctx, "alice@example.com");
  ({ accountId } = await addEvmWallet(alice, newSigner().address));
  eth = await assetId(ctx, NET, "ETH");
  usdc = await assetId(ctx, NET, "USDC");
});

const quote = () => api(alice).post("/swaps/quote", { accountId, fromNetworkId: NET, toNetworkId: NET, fromAssetId: eth, toAssetId: usdc, amount: "0.001" });

describe("swap contracts", () => {
  it("refuses a quote whose router isn't pinned, and stores nothing", async () => {
    const res = await quote();
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("SWAP_ROUTE_REFUSED");
    expect(await ctx.prisma.swapQuote.count()).toBe(0);
  });

  it("refuses a quote with no transaction to check", async () => {
    next = { transactionRequest: null };
    const res = await quote();
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("SWAP_ROUTE_REFUSED");
  });

  it("won't execute a stored quote whose router isn't pinned", async () => {
    const stored = await ctx.prisma.swapQuote.create({
      data: {
        userId: alice.userId,
        provider: "stub",
        accountId,
        fromNetworkId: NET,
        toNetworkId: NET,
        fromAssetId: eth,
        toAssetId: usdc,
        fromAmountBase: "1000",
        toAmountBase: "1",
        toAmountMinBase: "1",
        slippageBps: 50,
        fees: [],
        route: [],
        expiresAt: new Date(Date.now() + 600_000),
        transactionRequest: { to: ROGUE, data: "0x01", value: "1000", chainId: 11155111 },
      },
    });
    const res = await api(alice).post("/swaps/execute", { quoteId: stored.id });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("SWAP_ROUTE_REFUSED");
    expect(await ctx.prisma.swapOrder.count()).toBe(0);
    expect(await ctx.prisma.transactionIntent.count({ where: { kind: "SWAP" } })).toBe(0);
  });
});
