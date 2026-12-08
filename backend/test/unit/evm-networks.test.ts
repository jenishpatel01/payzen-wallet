import { describe, expect, it } from "vitest";
import { encodeFunctionData, erc20Abi, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { AssetRef, NetworkRef } from "../../src/modules/chains/chain.types.js";
import { RpcUnavailableError } from "../../src/modules/chains/chain.types.js";
import { EvmAdapter } from "../../src/modules/chains/evm.adapter.js";
import { networkDefinition } from "../../src/modules/chains/network-registry.js";
import { FakeEvm } from "../helpers/fake-evm.js";

/**
 * BNB Smart Chain testnet, OP Sepolia and Avalanche Fuji through the production
 * EvmAdapter and provider pool, against the in-memory JSON-RPC node. These are
 * MOCKED tests: they prove our code paths, not live network behaviour.
 */

const ref = (id: string): NetworkRef => {
  const d = networkDefinition(id)!;
  return { id, family: "EVM", chainId: d.chainId, isTestnet: true, nativeSymbol: d.native.symbol, nativeDecimals: 18, requiredConfirmations: d.requiredConfirmations, avgBlockSeconds: d.avgBlockSeconds };
};
const NATIVE = (symbol: string): AssetRef => ({ id: "native", symbol, decimals: 18, kind: "NATIVE", contractAddress: null });
const TOKEN: AssetRef = { id: "tok", symbol: "TKN", decimals: 6, kind: "ERC20", contractAddress: "0x5425890298aed601595a70ab815c96711a31bc65" };
const RECIPIENT = "0x000000000000000000000000000000000000beef";

type Raw = (a: { method: string; params?: unknown }) => Promise<unknown>;
const fakeTransport = (fake: FakeEvm): Raw => (a) => fake.request(a as { method: string; params?: unknown[] });

function setup(networkId: string, urls = ["https://rpc-a.invalid"], transports?: (fake: FakeEvm, url: string) => Raw) {
  const net = ref(networkId);
  const fake = new FakeEvm(net.chainId!);
  const adapter = new EvmAdapter({ [networkId]: urls }, 500, undefined, {
    transportFactory: (_n, url) => (transports ? transports(fake, url) : fakeTransport(fake)),
    pool: { sleep: async () => {}, baseBackoffMs: 1 },
  });
  const account = privateKeyToAccount(generatePrivateKey());
  return { net, fake, adapter, account };
}

async function sign(account: ReturnType<typeof privateKeyToAccount>, u: Record<string, unknown>) {
  const base = { chainId: Number(u.chainId), to: u.to as Hex, value: BigInt(String(u.value)), data: u.data as Hex, nonce: Number(u.nonce), gas: BigInt(String(u.gas)) };
  return u.type === "legacy"
    ? account.signTransaction({ ...base, type: "legacy", gasPrice: BigInt(String(u.gasPrice)) })
    : account.signTransaction({ ...base, type: "eip1559", maxFeePerGas: BigInt(String(u.maxFeePerGas)), maxPriorityFeePerGas: BigInt(String(u.maxPriorityFeePerGas)) });
}

describe.each([
  ["bsc-testnet", 97, "BNB"],
  ["optimism-sepolia", 11155420, "ETH"],
  ["avalanche-fuji", 43113, "AVAX"],
])("EVM lifecycle on %s (mocked RPC)", (networkId, chainId, symbol) => {
  it("reads native and token balances at a pinned block", async () => {
    const { net, fake, adapter, account } = setup(networkId);
    fake.setNative(account.address, 5n * 10n ** 18n);
    fake.setToken(TOKEN.contractAddress!, account.address, 1_234_567n);
    const native = await adapter.getBalance(net, NATIVE(symbol), account.address);
    const token = await adapter.getBalance(net, TOKEN, account.address);
    expect(native).toEqual({ value: 5n * 10n ** 18n, atBlock: fake.block });
    expect(token.value).toBe(1_234_567n);
  });

  it("prepares, verifies, broadcasts and confirms a native transfer", async () => {
    const { net, fake, adapter, account } = setup(networkId);
    fake.setNative(account.address, 10n ** 18n);
    const prepared = await adapter.prepareTransfer(net, { from: account.address, to: RECIPIENT, asset: NATIVE(symbol), amount: 10n ** 15n, speed: "standard" });
    expect(prepared.unsignedTx).toMatchObject({ chainId, to: "0x000000000000000000000000000000000000bEEF", value: "1000000000000000", data: "0x", nonce: 0, gas: "21000" });
    expect(prepared.fee.options.map((o) => o.speed)).toEqual(["slow", "standard", "fast"]);
    expect(prepared.chosen.maxFeeBase).toBeGreaterThanOrEqual(prepared.chosen.expectedFeeBase);

    const signed = await sign(account, prepared.unsignedTx);
    const verified = await adapter.verifySigned(net, signed, prepared.unsignedTx, account.address);
    const hash = await adapter.broadcast(net, signed);
    expect(hash).toBe(verified.hash);

    expect(await adapter.getStatus(net, { hash, from: account.address, nonce: 0n, submittedAt: new Date() })).toEqual({ state: "pending" });
    fake.include(hash);
    fake.mine(net.requiredConfirmations - 1);
    const status = await adapter.getStatus(net, { hash, from: account.address, nonce: 0n, submittedAt: new Date() });
    expect(status).toMatchObject({ state: "included", success: true, confirmations: net.requiredConfirmations });
  });

  it("prepares a token transfer as an ERC-20 transfer() call to the token contract", async () => {
    const { net, fake, adapter, account } = setup(networkId);
    fake.setNative(account.address, 10n ** 18n);
    fake.setToken(TOKEN.contractAddress!, account.address, 5_000_000n);
    const prepared = await adapter.prepareTransfer(net, { from: account.address, to: RECIPIENT, asset: TOKEN, amount: 2_500_000n, speed: "fast" });
    expect(String(prepared.unsignedTx.to).toLowerCase()).toBe(TOKEN.contractAddress);
    expect(prepared.unsignedTx.value).toBe("0");
    expect(prepared.unsignedTx.data).toBe(encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [RECIPIENT, 2_500_000n] }));
    // Contract calls carry a 20% gas margin over the estimate.
    expect(prepared.unsignedTx.gas).toBe(String((52_000n * 120n) / 100n));
  });

  it("refuses a transaction signed for another chain", async () => {
    const { net, fake, adapter, account } = setup(networkId);
    fake.setNative(account.address, 10n ** 18n);
    const prepared = await adapter.prepareTransfer(net, { from: account.address, to: RECIPIENT, asset: NATIVE(symbol), amount: 1n, speed: "slow" });
    const signed = await sign(account, { ...prepared.unsignedTx, chainId: 1 });
    await expect(adapter.verifySigned(net, signed, prepared.unsignedTx, account.address)).rejects.toThrow(/chainId differs/);
  });
});

describe("EVM provider pool integration (mocked RPC)", () => {
  it("fails over when the first provider is down", async () => {
    const { net, fake, adapter, account } = setup("avalanche-fuji", ["https://down.invalid", "https://up.invalid"], (f, url) =>
      url.includes("down") ? () => Promise.reject(Object.assign(new Error("fetch failed"), { name: "HttpRequestError", status: 502 })) : fakeTransport(f),
    );
    fake.setNative(account.address, 7n);
    expect((await adapter.getBalance(net, NATIVE("AVAX"), account.address)).value).toBe(7n);
    const health = await adapter.health(net);
    expect(health.ok).toBe(true);
    expect(health.providers?.map((p) => p.endpoint)).toEqual(["down.invalid", "up.invalid"]);
    expect(health.quorumCapable).toBe(true);
  });

  it("disables an endpoint that reports the wrong chain id", async () => {
    const wrong = new FakeEvm(1);
    const { net, fake, adapter, account } = setup("bsc-testnet", ["https://mainnet-by-mistake.invalid", "https://testnet.invalid"], (f, url) =>
      url.includes("mistake") ? fakeTransport(wrong) : fakeTransport(f),
    );
    wrong.setNative(account.address, 999n);
    fake.setNative(account.address, 1n);
    expect((await adapter.getBalance(net, NATIVE("BNB"), account.address)).value).toBe(1n);
    const health = await adapter.health(net);
    expect(health.providers?.[0]).toMatchObject({ endpoint: "mainnet-by-mistake.invalid", state: "misconfigured" });
    expect(health.quorumCapable).toBe(false);
  });

  it("holds a transaction below final while providers disagree about its receipt", async () => {
    const { net, fake, adapter, account } = setup("optimism-sepolia", ["https://a.invalid", "https://b.invalid"], (f, url) => {
      const base = fakeTransport(f);
      if (url.includes("a.invalid")) return base;
      return async (a) => {
        const r = await base(a);
        return a.method === "eth_getTransactionReceipt" && r ? { ...(r as object), blockHash: `0x${"99".repeat(32)}` } : r;
      };
    });
    fake.setNative(account.address, 10n ** 18n);
    const prepared = await adapter.prepareTransfer(net, { from: account.address, to: RECIPIENT, asset: NATIVE("ETH"), amount: 1n, speed: "standard" });
    const signed = await sign(account, prepared.unsignedTx);
    const hash = await adapter.broadcast(net, signed);
    fake.include(hash);
    fake.mine(10);
    const status = await adapter.getStatus(net, { hash, from: account.address, nonce: 0n, submittedAt: new Date() });
    expect(status).toMatchObject({ state: "included", confirmations: net.requiredConfirmations - 1 });
  });

  it("reports RpcUnavailableError when every provider is down", async () => {
    const { net, adapter, account } = setup("bsc-testnet", ["https://x.invalid"], () => () => Promise.reject(Object.assign(new Error("fetch failed"), { name: "HttpRequestError", status: 503 })));
    await expect(adapter.getBalance(net, NATIVE("BNB"), account.address)).rejects.toBeInstanceOf(RpcUnavailableError);
  });
});

describe("EVM replaced and dropped transactions (mocked RPC)", () => {
  const HALF_HOUR_AGO = () => new Date(Date.now() - 31 * 60_000);

  /** Our transfer (nonce 0) and a different transaction signed with the same nonce. */
  async function sendWithReplacement(s: ReturnType<typeof setup>) {
    s.fake.setNative(s.account.address, 10n ** 18n);
    const prepared = await s.adapter.prepareTransfer(s.net, { from: s.account.address, to: RECIPIENT, asset: NATIVE("ETH"), amount: 1n, speed: "standard" });
    const ours = await s.adapter.broadcast(s.net, await sign(s.account, prepared.unsignedTx));
    const replacement = await s.fake.externalBroadcast(await sign(s.account, { ...prepared.unsignedTx, value: "0", to: s.account.address }));
    return { ours, replacement };
  }

  it("doesn't call a transaction replaced while the replacement isn't final", async () => {
    const s = setup("optimism-sepolia");
    const { ours, replacement } = await sendWithReplacement(s);
    s.fake.include(replacement);
    s.fake.mine(s.net.requiredConfirmations - 2); // one block short of final
    // The 30-minute rule must not fire either: our nonce is spoken for, just not final.
    expect(await s.adapter.getStatus(s.net, { hash: ours, from: s.account.address, nonce: 0n, submittedAt: HALF_HOUR_AGO() })).toEqual({ state: "not_found" });
  });

  it("calls it replaced once a different transaction with its nonce is final", async () => {
    const s = setup("optimism-sepolia");
    const { ours, replacement } = await sendWithReplacement(s);
    s.fake.include(replacement);
    s.fake.mine(s.net.requiredConfirmations - 1);
    expect(await s.adapter.getStatus(s.net, { hash: ours, from: s.account.address, nonce: 0n, submittedAt: new Date() })).toEqual({
      state: "dropped",
      reason: "Nonce used by a different transaction (replaced or cancelled)",
    });
  });

  it("never drops a mined transaction because one provider lags behind", async () => {
    // Provider a.invalid hasn't indexed our transaction yet (no receipt, not in its mempool) but
    // reports the sender's advanced nonce; b.invalid has the receipt.
    let ourHash = "";
    const s = setup("optimism-sepolia", ["https://a.invalid", "https://b.invalid"], (f, url) => {
      const base = fakeTransport(f);
      if (!url.includes("a.invalid")) return base;
      return async (a) => {
        const p = a.params as unknown[] | undefined;
        if ((a.method === "eth_getTransactionReceipt" || a.method === "eth_getTransactionByHash") && String(p?.[0]).toLowerCase() === ourHash) return null;
        return base(a);
      };
    });
    s.fake.setNative(s.account.address, 10n ** 18n);
    const prepared = await s.adapter.prepareTransfer(s.net, { from: s.account.address, to: RECIPIENT, asset: NATIVE("ETH"), amount: 1n, speed: "standard" });
    ourHash = (await s.adapter.broadcast(s.net, await sign(s.account, prepared.unsignedTx))).toLowerCase();
    s.fake.include(ourHash);
    s.fake.mine(10);
    const status = await s.adapter.getStatus(s.net, { hash: ourHash, from: s.account.address, nonce: 0n, submittedAt: HALF_HOUR_AGO() });
    expect(status.state).not.toBe("dropped");
  });

  it("never drops a mined transaction when a load-balanced endpoint misses its receipt once", async () => {
    // One URL, several backend nodes: the first receipt and transaction lookups land on a node
    // that hasn't caught up; later requests reach one that has.
    let ourHash = "";
    let misses = 2;
    const s = setup("optimism-sepolia", ["https://lb.invalid"], (f) => {
      const base = fakeTransport(f);
      return async (a) => {
        const p = a.params as unknown[] | undefined;
        if (misses > 0 && (a.method === "eth_getTransactionReceipt" || a.method === "eth_getTransactionByHash") && String(p?.[0]).toLowerCase() === ourHash) {
          misses--;
          return null;
        }
        return base(a);
      };
    });
    s.fake.setNative(s.account.address, 10n ** 18n);
    const prepared = await s.adapter.prepareTransfer(s.net, { from: s.account.address, to: RECIPIENT, asset: NATIVE("ETH"), amount: 1n, speed: "standard" });
    ourHash = (await s.adapter.broadcast(s.net, await sign(s.account, prepared.unsignedTx))).toLowerCase();
    s.fake.include(ourHash);
    s.fake.mine(10);
    const status = await s.adapter.getStatus(s.net, { hash: ourHash, from: s.account.address, nonce: 0n, submittedAt: new Date() });
    expect(status.state).not.toBe("dropped");
  });

  it("drops a transaction no provider has seen for 30 minutes while its nonce is still unused", async () => {
    const s = setup("bsc-testnet");
    const hash = `0x${"ab".repeat(32)}`;
    expect(await s.adapter.getStatus(s.net, { hash, from: s.account.address, nonce: 0n, submittedAt: new Date() })).toEqual({ state: "not_found" });
    expect(await s.adapter.getStatus(s.net, { hash, from: s.account.address, nonce: 0n, submittedAt: HALF_HOUR_AGO() })).toEqual({ state: "dropped", reason: "Not seen by the network for 30 minutes" });
  });

  it("leaves the status unknown, not dropped, when the provider is down", async () => {
    const { net, adapter, account } = setup("bsc-testnet", ["https://x.invalid"], () => () => Promise.reject(Object.assign(new Error("fetch failed"), { name: "HttpRequestError", status: 503 })));
    await expect(adapter.getStatus(net, { hash: `0x${"cd".repeat(32)}`, from: account.address, nonce: 0n, submittedAt: HALF_HOUR_AGO() })).rejects.toBeInstanceOf(RpcUnavailableError);
  });
});
