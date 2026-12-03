import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TokenRegistryService } from "../../src/modules/chains/token-registry.service.js";
import { api, createTestApp, resetDb, signUp, type Session, type TestContext } from "../helpers/app.js";
import { addEvmWallet, newSigner } from "../helpers/wallet.js";

/** Token registry against the in-memory EVM and TRON nodes (MOCKED). */

let ctx: TestContext;
let registry: TokenRegistryService;
beforeAll(async () => {
  ctx = await createTestApp();
  registry = ctx.app.get(TokenRegistryService);
});
afterAll(async () => {
  await ctx.app.close();
});

const NET = "ethereum-sepolia";
const SEPOLIA_USDC = "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238";
const LOOKALIKE = "0x00000000000000000000000000000000000c0ffe";
let alice: Session;
let walletId: string;
let accountId: string;

beforeEach(async () => {
  await resetDb(ctx.prisma, ctx.app);
  const fake = ctx.evm[NET]!;
  Object.assign(fake, { down: false });
  fake.tokenMeta.clear();
  fake.code.clear();
  fake.addToken(SEPOLIA_USDC, { symbol: "USDC", name: "USDC", decimals: 6 });
  alice = await signUp(ctx, "tokens@example.com", "Alice");
  ({ walletId, accountId } = await addEvmWallet(alice, newSigner().address));
});

describe("inspect", () => {
  it("reports what the contract says and stores nothing", async () => {
    ctx.evm[NET]!.addToken(LOOKALIKE, { symbol: "USDC", name: "USD Coin", decimals: 18 });
    const before = await ctx.prisma.supportedAsset.count();
    const res = await api(alice).post(`/networks/${NET}/tokens/inspect`, { contractAddress: LOOKALIKE });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ isContract: true, standard: "ERC-20", onchain: { symbol: "USDC", decimals: 18 }, registry: null });
    // Same symbol as the verified USDC, different contract: flagged.
    expect(res.body.data.symbolCollision).toMatchObject({ verifiedContract: SEPOLIA_USDC });
    expect(await ctx.prisma.supportedAsset.count()).toBe(before);
  });

  it("recognises a verified registry token", async () => {
    const res = await api(alice).post(`/networks/${NET}/tokens/inspect`, { contractAddress: SEPOLIA_USDC.toUpperCase().replace("0X", "0x") });
    expect(res.body.data.registry).toMatchObject({ verified: true, custom: false });
    expect(res.body.data.symbolCollision).toBeNull();
  });

  it("says when there is no contract at the address", async () => {
    const res = await api(alice).post(`/networks/${NET}/tokens/inspect`, { contractAddress: "0x00000000000000000000000000000000000000b0" });
    expect(res.body.data).toMatchObject({ isContract: false, onchain: null });
  });
});

describe("custom tokens", () => {
  const add = (body: object) => api(alice).post(`/wallets/${walletId}/assets/custom`, { accountId, networkId: NET, contractAddress: LOOKALIKE, ...body });

  it("adds a token from chain metadata, unverified, and keeps it out of the network's verified list", async () => {
    ctx.evm[NET]!.addToken(LOOKALIKE, { symbol: "USDC", name: "USD Coin", decimals: 18 });
    const res = await add({});
    expect(res.status).toBe(201);
    expect(res.body.data.asset).toMatchObject({ symbol: "USDC", decimals: 18, verified: false, custom: true, standard: "ERC-20", hasMarketPrice: false });
    expect(res.body.data.symbolCollision).not.toBeNull();
    const tracked = res.body.data.wallet.accounts[0].assets.find((a: { assetId: string }) => a.assetId === res.body.data.asset.id);
    expect(tracked).toMatchObject({ custom: true, verified: false });
    const listed = (await api(alice).get(`/networks/${NET}/assets`)).body.data as { contractAddress: string | null }[];
    expect(listed.map((a) => a.contractAddress)).not.toContain(LOOKALIKE);
  });

  it("never stores user-supplied metadata", async () => {
    ctx.evm[NET]!.addToken(LOOKALIKE, { symbol: "REAL", name: "Real", decimals: 9 });
    const res = await add({ symbol: "USDC", decimals: 6 });
    expect(res.status).toBe(422);
    expect(await ctx.prisma.supportedAsset.count({ where: { contractAddress: LOOKALIKE } })).toBe(0);
  });

  it("deduplicates the same contract across users", async () => {
    ctx.evm[NET]!.addToken(LOOKALIKE, { symbol: "DUP", name: "Dup", decimals: 8 });
    const first = (await add({})).body.data.asset.id;
    const bob = await signUp(ctx, "bob-tokens@example.com", "Bob");
    const bobWallet = await addEvmWallet(bob, newSigner().address);
    const second = await api(bob).post(`/wallets/${bobWallet.walletId}/assets/custom`, { accountId: bobWallet.accountId, networkId: NET, contractAddress: LOOKALIKE.toUpperCase().replace("0X", "0x") });
    expect(second.body.data.asset.id).toBe(first);
    expect(await ctx.prisma.supportedAsset.count({ where: { contractAddress: LOOKALIKE } })).toBe(1);
  });

  it("strips invisible and direction-changing characters from on-chain names", async () => {
    ctx.evm[NET]!.addToken(LOOKALIKE, { symbol: "US\u202eDC\u200b", name: "Evil\u0000 Token", decimals: 6 });
    const res = await add({});
    expect(res.body.data.asset).toMatchObject({ symbol: "USDC", name: "Evil Token" });
  });

  it("refuses an address with no contract, and another user's account", async () => {
    expect((await add({ contractAddress: "0x00000000000000000000000000000000000000b0" })).body.error.code).toBe("UNSUPPORTED_ASSET");
    const bob = await signUp(ctx, "bob-acct@example.com", "Bob");
    const bobWallet = await addEvmWallet(bob, newSigner().address);
    ctx.evm[NET]!.addToken(LOOKALIKE, { symbol: "X", name: "X", decimals: 6 });
    expect((await api(alice).post(`/wallets/${walletId}/assets/custom`, { accountId: bobWallet.accountId, networkId: NET, contractAddress: LOOKALIKE })).status).toBe(404);
  });

  it("adds a TRC-20 custom token on TRON Nile", async () => {
    const owner = "TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL";
    const contract = "TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE";
    ctx.tron.tokens.clear();
    ctx.tron.addToken(contract, { symbol: "TST", name: "Test", decimals: 18 });
    const w = await api(alice).post("/wallets", { name: "T", kind: "WATCH_ONLY", accounts: [{ family: "TRON", address: owner }] });
    const res = await api(alice).post(`/wallets/${w.body.data.id}/assets/custom`, { accountId: w.body.data.accounts[0].id, networkId: "tron-nile", contractAddress: contract });
    expect(res.status).toBe(201);
    expect(res.body.data.asset).toMatchObject({ symbol: "TST", decimals: 18, standard: "TRC-20", kind: "trc20", custom: true, contractAddress: contract });
  });
});

describe("validate", () => {
  it("passes a token whose on-chain metadata matches the registry", async () => {
    const report = await registry.validate(NET);
    expect(report).toEqual([expect.objectContaining({ symbol: "USDC", ok: true, problem: null })]);
    const row = await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } });
    expect(row.onchainCheckedAt).not.toBeNull();
  });

  it("disables a verified token whose decimals disagree with the chain", async () => {
    ctx.evm[NET]!.addToken(SEPOLIA_USDC, { symbol: "USDC", name: "USDC", decimals: 18 });
    const [r] = await registry.validate(NET);
    expect(r).toMatchObject({ ok: false, problem: "decimals 18 on-chain, 6 in registry" });
    const row = await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } });
    expect(row).toMatchObject({ enabled: false, onchainMismatch: "decimals 18 on-chain, 6 in registry" });
  });

  it("disables a verified address that holds no contract", async () => {
    ctx.evm[NET]!.code.clear();
    ctx.evm[NET]!.tokenMeta.clear();
    const [r] = await registry.validate(NET);
    expect(r).toMatchObject({ ok: false, problem: "no contract code at the address" });
  });

  it("leaves tokens alone when the provider is down", async () => {
    ctx.evm[NET]!.down = true;
    const [r] = await registry.validate(NET);
    expect(r).toMatchObject({ ok: false, problem: "not checked: rpc unavailable" });
    expect((await ctx.prisma.supportedAsset.findFirstOrThrow({ where: { networkId: NET, symbol: "USDC" } })).enabled).toBe(true);
  });
});
