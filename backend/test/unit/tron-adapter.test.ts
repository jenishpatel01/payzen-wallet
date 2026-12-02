import { beforeEach, describe, expect, it } from "vitest";
import { utils as tw } from "tronweb";
import { BroadcastRejectedError, RpcUnavailableError, SignedTxError, type AssetRef, type NetworkRef } from "../../src/modules/chains/chain.types.js";
import { TRON_EXPIRATION_MS, TronAdapter, TronSimulationError } from "../../src/modules/chains/tron.adapter.js";
import { FakeTron } from "../helpers/fake-tron.js";

/**
 * TRON adapter against an in-memory full node (MOCKED). TronWeb does the real
 * protobuf encoding, signing and signature recovery on both sides.
 */

const NILE: NetworkRef = { id: "tron-nile", family: "TRON", chainId: null, isTestnet: true, nativeSymbol: "TRX", nativeDecimals: 6, requiredConfirmations: 19, avgBlockSeconds: 3 };
const TRX: AssetRef = { id: "trx", symbol: "TRX", decimals: 6, kind: "NATIVE", contractAddress: null };
const USDT_ADDR = "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf";
const USDT: AssetRef = { id: "usdt", symbol: "USDT", decimals: 6, kind: "TRC20", contractAddress: USDT_ADDR };

type Signed = { txID: string; raw_data_hex: string; signature: string[] };
const account = () => tw.accounts.generateAccount() as { privateKey: string; address: { base58: string } };
const sign = (pk: string, u: Record<string, unknown>): Signed => tw.crypto.signTransaction(pk, { txID: u.txID, raw_data: u.raw_data, raw_data_hex: u.raw_data_hex }) as Signed;
const asJson = (s: Signed) => JSON.stringify({ txID: s.txID, raw_data_hex: s.raw_data_hex, signature: s.signature });

function setup(urls = ["https://nile.invalid"], wrap?: (fake: FakeTron, url: string) => FakeTron["request"]) {
  const fake = new FakeTron();
  let clock = fake.timestamp;
  const adapter = new TronAdapter({ "tron-nile": urls }, 500, {
    requestFactory: (_n, url) => (wrap ? wrap(fake, url) : fake.request),
    pool: { sleep: async () => {}, baseBackoffMs: 1 },
    now: () => clock,
  });
  return { fake, adapter, setClock: (t: number) => (clock = t) };
}

describe("TRON adapter (mocked full node)", () => {
  let alice: ReturnType<typeof account>;
  let bob: ReturnType<typeof account>;
  beforeEach(() => {
    alice = account();
    bob = account();
  });

  describe("addresses", () => {
    it("accepts base58check TRON addresses only", () => {
      const { adapter } = setup();
      expect(adapter.normaliseAddress(` ${alice.address.base58} `)).toBe(alice.address.base58);
      expect(adapter.normaliseAddress("TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeM")).toBeNull(); // bad checksum
      expect(adapter.normaliseAddress("41ECA9BC828A3005B9A3B909F2CC5C2A54794DE05F")).toBeNull(); // hex form
      expect(adapter.normaliseAddress("0x000000000000000000000000000000000000dEaD")).toBeNull(); // EVM
      expect(adapter.normaliseAddress("tnpeeaafb7k9cmo4uqpcu32zgk8g1nyqel")).toBeNull();
    });

    it("normalises 64-hex transaction ids", () => {
      const { adapter } = setup();
      expect(adapter.normaliseTxHash(`0x${"AB".repeat(32)}`)).toBe("ab".repeat(32));
      expect(adapter.normaliseTxHash("ab".repeat(31))).toBeNull();
    });
  });

  it("reads TRX and TRC-20 balances", async () => {
    const { fake, adapter } = setup();
    fake.setTrx(alice.address.base58, 25_000_000n);
    fake.addToken(USDT_ADDR, { symbol: "USDT", name: "Tether USD", decimals: 6 });
    fake.setToken(USDT_ADDR, alice.address.base58, 1_500_000n);
    expect(await adapter.getBalance(NILE, TRX, alice.address.base58)).toEqual({ value: 25_000_000n, atBlock: BigInt(fake.block) });
    expect((await adapter.getBalance(NILE, USDT, alice.address.base58)).value).toBe(1_500_000n);
    expect((await adapter.getBalance(NILE, TRX, bob.address.base58)).value).toBe(0n); // never activated
  });

  it("reads token metadata from the contract, not from input", async () => {
    const { fake, adapter } = setup();
    fake.addToken(USDT_ADDR, { symbol: "USDT", name: "Tether USD", decimals: 6 });
    expect(await adapter.readTokenMetadata(NILE, USDT_ADDR)).toEqual({ isContract: true, symbol: "USDT", name: "Tether USD", decimals: 6 });
    expect(await adapter.readTokenMetadata(NILE, bob.address.base58)).toEqual({ isContract: false });
  });

  describe("prepare", () => {
    it("builds a TRX transfer locally with a 10-minute expiration and free bandwidth", async () => {
      const { fake, adapter } = setup();
      fake.setTrx(alice.address.base58, 10_000_000n);
      fake.setTrx(bob.address.base58, 1n);
      const p = await adapter.prepareTransfer(NILE, { from: alice.address.base58, to: bob.address.base58, asset: TRX, amount: 2_000_000n, speed: "standard" });
      const raw = p.unsignedTx.raw_data as { expiration: number; timestamp: number; contract: { type: string }[] };
      expect(raw.contract[0]!.type).toBe("TransferContract");
      expect(raw.expiration - raw.timestamp).toBe(TRON_EXPIRATION_MS);
      expect(p.unsignedTx.expiration).toBe(raw.expiration);
      expect(String(p.unsignedTx.raw_data_hex)).toMatch(/^[0-9a-f]+$/);
      expect(p.chosen.expectedFeeBase).toBe(0n); // 600 free bandwidth covers it
      expect(p.chosen.maxFeeBase).toBeGreaterThan(0n); // but the worst case is stated
      expect(p.fee.extras).toEqual([]);
    });

    it("charges bandwidth when the free allowance is used up, and states the account-activation fee", async () => {
      const { fake, adapter } = setup();
      fake.setTrx(alice.address.base58, 10_000_000n);
      fake.freeNetUsed = 600;
      const p = await adapter.prepareTransfer(NILE, { from: alice.address.base58, to: bob.address.base58, asset: TRX, amount: 1n, speed: "slow" });
      expect(p.fee.extras).toEqual([{ label: "Activates the recipient's TRON account", amountBase: 1_100_000n }]);
      const bytes = BigInt(String(p.chosen.params.bandwidthBytes));
      expect(p.chosen.expectedFeeBase).toBe(bytes * 1000n + 1_100_000n);
    });

    it("builds a TRC-20 transfer with a fee limit from simulated energy", async () => {
      const { fake, adapter } = setup();
      fake.setTrx(alice.address.base58, 50_000_000n);
      fake.addToken(USDT_ADDR, { symbol: "USDT", name: "Tether USD", decimals: 6 });
      fake.setToken(USDT_ADDR, alice.address.base58, 5_000_000n);
      const p = await adapter.prepareTransfer(NILE, { from: alice.address.base58, to: bob.address.base58, asset: USDT, amount: 1_000_000n, speed: "fast" });
      const raw = p.unsignedTx.raw_data as { fee_limit: number; contract: { type: string }[] };
      expect(raw.contract[0]!.type).toBe("TriggerSmartContract");
      // 29,650 energy (new holder) × 100 sun × 130% margin
      expect(raw.fee_limit).toBe(3_854_500);
      expect(p.chosen.params.energy).toBe("29650");
      expect(p.chosen.expectedFeeBase).toBe(2_965_000n);
      expect(p.fee.options.map((o) => o.expectedFeeBase)).toEqual([2_965_000n, 2_965_000n, 2_965_000n]);
    });

    it("refuses a token transfer the contract would reject", async () => {
      const { fake, adapter } = setup();
      fake.addToken(USDT_ADDR, { symbol: "USDT", name: "Tether USD", decimals: 6 });
      fake.setToken(USDT_ADDR, alice.address.base58, 5n);
      await expect(adapter.prepareTransfer(NILE, { from: alice.address.base58, to: bob.address.base58, asset: USDT, amount: 6n, speed: "standard" })).rejects.toBeInstanceOf(TronSimulationError);
    });
  });

  describe("verify", () => {
    async function prepared() {
      const { fake, adapter, setClock } = setup();
      fake.setTrx(alice.address.base58, 10_000_000n);
      fake.setTrx(bob.address.base58, 1n);
      const p = await adapter.prepareTransfer(NILE, { from: alice.address.base58, to: bob.address.base58, asset: TRX, amount: 1_000_000n, speed: "standard" });
      return { fake, adapter, setClock, u: p.unsignedTx };
    }

    it("accepts exactly the prepared bytes signed by the account", async () => {
      const { adapter, u } = await prepared();
      const s = sign(alice.privateKey, u);
      const v = await adapter.verifySigned(NILE, asJson(s), u, alice.address.base58);
      expect(v).toEqual({ hash: u.txID, from: alice.address.base58, notes: [] });
    });

    it("rejects a signature by another key", async () => {
      const { adapter, u } = await prepared();
      await expect(adapter.verifySigned(NILE, asJson(sign(bob.privateKey, u)), u, alice.address.base58)).rejects.toMatchObject({ kind: "mismatch" });
    });

    it("rejects different bytes, even when validly signed", async () => {
      const { adapter, u } = await prepared();
      const { adapter: a2, fake: f2 } = setup();
      f2.setTrx(alice.address.base58, 10_000_000n);
      f2.mine(5);
      const other = (await a2.prepareTransfer(NILE, { from: alice.address.base58, to: bob.address.base58, asset: TRX, amount: 9_000_000n, speed: "standard" })).unsignedTx;
      await expect(adapter.verifySigned(NILE, asJson(sign(alice.privateKey, other)), u, alice.address.base58)).rejects.toThrow(/does not match the reviewed one/);
    });

    it("rejects malformed payloads, a forged id and extra signatures", async () => {
      const { adapter, u } = await prepared();
      const s = sign(alice.privateKey, u);
      await expect(adapter.verifySigned(NILE, "0xdeadbeef", u, alice.address.base58)).rejects.toBeInstanceOf(SignedTxError);
      await expect(adapter.verifySigned(NILE, JSON.stringify({ raw_data_hex: s.raw_data_hex }), u, alice.address.base58)).rejects.toMatchObject({ kind: "invalid" });
      await expect(adapter.verifySigned(NILE, JSON.stringify({ ...s, txID: "00".repeat(32) }), u, alice.address.base58)).rejects.toThrow(/id does not match/);
      await expect(adapter.verifySigned(NILE, JSON.stringify({ ...s, signature: [s.signature[0], s.signature[0]] }), u, alice.address.base58)).rejects.toThrow(/exactly one/);
    });
  });

  describe("broadcast and status", () => {
    async function sent() {
      const ctx = setup();
      ctx.fake.setTrx(alice.address.base58, 10_000_000n);
      ctx.fake.setTrx(bob.address.base58, 1n);
      const p = await ctx.adapter.prepareTransfer(NILE, { from: alice.address.base58, to: bob.address.base58, asset: TRX, amount: 1_000_000n, speed: "standard" });
      const signed = asJson(sign(alice.privateKey, p.unsignedTx));
      return { ...ctx, u: p.unsignedTx, signed };
    }

    it("broadcasts the exact signed bytes and follows the transaction to finality", async () => {
      const { fake, adapter, u, signed } = await sent();
      const id = await adapter.broadcast(NILE, signed);
      expect(id).toBe(u.txID);
      expect(fake.txs.get(id)?.rawHex).toBe(u.raw_data_hex); // same bytes the user reviewed
      const tx = { hash: id, submittedAt: new Date(), prepared: u };
      expect(await adapter.getStatus(NILE, tx)).toEqual({ state: "pending" });
      fake.include(id);
      expect(await adapter.getStatus(NILE, tx)).toMatchObject({ state: "included", success: true, confirmations: 1 });
      fake.mine(18);
      expect(await adapter.getStatus(NILE, tx)).toMatchObject({ state: "included", success: true, confirmations: 19 });
      expect(fake.trx.get(bob.address.base58)).toBe(1_000_001n);
    });

    it("treats a duplicate broadcast as the same transaction", async () => {
      const { adapter, signed, u } = await sent();
      await adapter.broadcast(NILE, signed);
      expect(await adapter.broadcast(NILE, signed)).toBe(u.txID);
    });

    it.each([
      ["CONTRACT_VALIDATE_ERROR", "balance is not sufficient", "INSUFFICIENT_FUNDS"],
      ["BANDWITH_ERROR", "account bandwidth exhausted", "INSUFFICIENT_FUNDS"],
      ["TRANSACTION_EXPIRATION_ERROR", "expired", "BLOCKHASH_EXPIRED"],
      ["SIGERROR", "bad sig", "REJECTED"],
    ])("maps node rejection %s to %s", async (code, message, expected) => {
      const { fake, adapter, signed } = await sent();
      fake.rejectNext = { code, message };
      const err = await adapter.broadcast(NILE, signed).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BroadcastRejectedError);
      expect((err as BroadcastRejectedError).reasonCode).toBe(expected);
    });

    it("reports a reverted contract call as failed, with the fee it burnt", async () => {
      const { fake, adapter, u, signed } = await sent();
      const id = await adapter.broadcast(NILE, signed);
      fake.include(id, false);
      expect(await adapter.getStatus(NILE, { hash: id, submittedAt: new Date(), prepared: u })).toMatchObject({ state: "included", success: false, revertReason: "REVERT" });
    });

    it("drops a transaction once it is past its own expiration", async () => {
      const { adapter, u, signed, setClock } = await sent();
      const id = await adapter.broadcast(NILE, signed);
      setClock(Number(u.expiration) + 61_000);
      expect(await adapter.getStatus(NILE, { hash: id, submittedAt: new Date(), prepared: u })).toEqual({ state: "dropped", reason: "Expired before the network included it" });
    });

    it("verifies a wallet-broadcast transaction against the intent", async () => {
      const { fake, adapter, u, signed } = await sent();
      const id = await adapter.broadcast(NILE, signed);
      fake.include(id);
      expect(await adapter.matchesIntentOnChain(NILE, id, u, alice.address.base58)).toBe(true);
      expect(await adapter.matchesIntentOnChain(NILE, id, u, bob.address.base58)).toBe(false);
      expect(await adapter.matchesIntentOnChain(NILE, "ef".repeat(32), u, alice.address.base58)).toBeNull();
    });
  });

  describe("providers", () => {
    it("pins endpoints to the Nile genesis block and fails over", async () => {
      const wrong = new FakeTron();
      wrong.genesis = "00000000000000001ebf88508a03865c71d452e25f4d51194196a1d22b6653dc"; // mainnet
      const { fake, adapter } = setup(["https://mainnet-by-mistake.invalid", "https://nile.invalid"], (f, url) => (url.includes("mistake") ? wrong.request : f.request));
      fake.setTrx(alice.address.base58, 3n);
      wrong.setTrx(alice.address.base58, 999n);
      expect((await adapter.getBalance(NILE, TRX, alice.address.base58)).value).toBe(3n);
      const h = await adapter.health(NILE);
      expect(h.providers?.[0]).toMatchObject({ endpoint: "mainnet-by-mistake.invalid", state: "misconfigured" });
    });

    it("holds finality while providers disagree about the result", async () => {
      const { fake, adapter } = setup(["https://a.invalid", "https://b.invalid"], (f, url) => {
        if (url.includes("a.invalid")) return f.request;
        return async (path, body, signal) => {
          const r = (await f.request(path, body, signal)) as Record<string, unknown>;
          return path === "/wallet/gettransactioninfobyid" && r.blockNumber ? { ...r, receipt: { result: "REVERT" } } : r;
        };
      });
      fake.setTrx(alice.address.base58, 10_000_000n);
      fake.setTrx(bob.address.base58, 1n);
      const p = await adapter.prepareTransfer(NILE, { from: alice.address.base58, to: bob.address.base58, asset: TRX, amount: 1n, speed: "standard" });
      const id = await adapter.broadcast(NILE, asJson(sign(alice.privateKey, p.unsignedTx)));
      fake.include(id);
      fake.mine(30);
      expect(await adapter.getStatus(NILE, { hash: id, submittedAt: new Date(), prepared: p.unsignedTx })).toMatchObject({ confirmations: 18 });
    });

    it("reports RpcUnavailableError when the node is down", async () => {
      const { fake, adapter } = setup();
      fake.down = true;
      await expect(adapter.getBalance(NILE, TRX, alice.address.base58)).rejects.toBeInstanceOf(RpcUnavailableError);
    });
  });

  it("encodes the signed wire form the node decodes", () => {
    const hex = TronAdapter.encodeSignedHex("aa".repeat(200), ["bb".repeat(65)]);
    // field 1, length 200 as a two-byte varint (0xc8 0x01), then field 2 with 65 bytes
    expect(hex.startsWith("0ac801")).toBe(true);
    expect(hex.slice(6 + 400, 6 + 400 + 4)).toBe("1241");
  });
});
