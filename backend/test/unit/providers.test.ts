import {
  generateKeyPair,
  getAddressFromPublicKey,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getTransactionDecoder,
  signTransaction,
} from "@solana/kit";
import { describe, expect, it } from "vitest";
import { RpcUnavailableError, SignedTxError, type NetworkRef } from "../../src/modules/chains/chain.types.js";
import { SolanaAdapter } from "../../src/modules/chains/solana.adapter.js";
import { CoinGeckoProvider } from "../../src/modules/market/market.module.js";
import { paymentUri } from "../../src/modules/payments/payment-uri.js";
import { LifiProvider } from "../../src/modules/swaps/swap-provider.js";

const DEVNET: NetworkRef = { id: "solana-devnet", family: "SOLANA", chainId: null, isTestnet: true, nativeSymbol: "SOL", nativeDecimals: 9, requiredConfirmations: 32, avgBlockSeconds: 1 };
const SOL = { id: "a", symbol: "SOL", decimals: 9, kind: "NATIVE" as const, contractAddress: null };

/** Minimal fake of the @solana/kit RPC: each method returns { send() }. */
function fakeSolanaRpc(state: { status?: unknown; height?: bigint; down?: boolean } = {}) {
  const r = <T>(v: T | (() => T)) => ({ send: async () => {
    if (state.down) throw new TypeError("fetch failed");
    return typeof v === "function" ? (v as () => T)() : v;
  } });
  return {
    getBalance: () => r({ value: 2_000_000_000n, context: { slot: 77n } }),
    getLatestBlockhash: () => r({ value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 500n }, context: { slot: 77n } }),
    getFeeForMessage: () => r({ value: 5000n, context: { slot: 77n } }),
    getAccountInfo: () => r({ value: null, context: { slot: 77n } }),
    getMinimumBalanceForRentExemption: () => r(2_039_280n),
    getSignatureStatuses: () => r(() => ({ value: [state.status ?? null], context: { slot: 80n } })),
    getBlockHeight: () => r(() => state.height ?? 100n),
    getTransaction: () => r({ meta: { fee: 5000n } }),
    getSlot: () => r(80n),
    sendTransaction: () => r("sig"),
  };
}

describe("Solana adapter (real ed25519 signing, fake RPC)", () => {
  it("prepares a SOL transfer, verifies the user's signature, and rejects tampering", async () => {
    const state: { status?: unknown; height?: bigint } = {};
    const adapter = new SolanaAdapter({}, 1000, () => fakeSolanaRpc(state) as never);
    const kp = await generateKeyPair();
    const from = await getAddressFromPublicKey(kp.publicKey);
    const to = await getAddressFromPublicKey((await generateKeyPair()).publicKey);

    const prepared = await adapter.prepareTransfer(DEVNET, { from, to, asset: SOL, amount: 250_000_000n, speed: "standard" });
    expect(prepared.fee.options).toHaveLength(1);
    expect(prepared.chosen.expectedFeeBase).toBe(5000n);
    expect(prepared.unsignedTx.lastValidBlockHeight).toBe("500");

    // The "wallet": decode the unsigned wire transaction and sign it with the user's key.
    const unsigned = getTransactionDecoder().decode(getBase64Encoder().encode(String(prepared.unsignedTx.transaction)));
    const signed = getBase64EncodedWireTransaction(await signTransaction([kp], unsigned as never));
    const ok = await adapter.verifySigned(DEVNET, signed, prepared.unsignedTx, from);
    expect(ok.hash).toMatch(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/);

    // A different (re-prepared) message must not verify against the reviewed intent.
    const other = await adapter.prepareTransfer(DEVNET, { from, to, asset: SOL, amount: 999n, speed: "standard" });
    const otherUnsigned = getTransactionDecoder().decode(getBase64Encoder().encode(String(other.unsignedTx.transaction)));
    const otherSigned = getBase64EncodedWireTransaction(await signTransaction([kp], otherUnsigned as never));
    await expect(adapter.verifySigned(DEVNET, otherSigned, prepared.unsignedTx, from)).rejects.toBeInstanceOf(SignedTxError);
    // Unsigned payloads are refused.
    await expect(adapter.verifySigned(DEVNET, String(prepared.unsignedTx.transaction), prepared.unsignedTx, from)).rejects.toThrow(/not signed/);
  });

  it("adds recipient token-account rent as an explicit extra for SPL transfers", async () => {
    const adapter = new SolanaAdapter({}, 1000, () => fakeSolanaRpc() as never);
    const from = await getAddressFromPublicKey((await generateKeyPair()).publicKey);
    const to = await getAddressFromPublicKey((await generateKeyPair()).publicKey);
    const usdc = { id: "u", symbol: "USDC", decimals: 6, kind: "SPL" as const, contractAddress: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" };
    const p = await adapter.prepareTransfer(DEVNET, { from, to, asset: usdc, amount: 1_000_000n, speed: "standard" });
    expect(p.fee.extras).toEqual([{ label: "Recipient token account rent (one-off)", amountBase: 2_039_280n }]);
    expect(p.chosen.maxFeeBase).toBe(5000n + 2_039_280n);
  });

  it("maps signature statuses: finalized → confirmed depth, error → failed, expired blockhash → dropped", async () => {
    const state: { status?: unknown; height?: bigint } = {};
    const adapter = new SolanaAdapter({}, 1000, () => fakeSolanaRpc(state) as never);
    const sig = "5".repeat(88);
    state.status = { slot: 90n, confirmations: null, err: null, confirmationStatus: "finalized" };
    expect(await adapter.getStatus(DEVNET, { hash: sig })).toMatchObject({ state: "included", success: true, confirmations: 32, feeBase: 5000n });
    state.status = { slot: 90n, confirmations: 1, err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" };
    expect(await adapter.getStatus(DEVNET, { hash: sig })).toMatchObject({ state: "included", success: false });
    state.status = null;
    state.height = 600n;
    expect(await adapter.getStatus(DEVNET, { hash: sig, prepared: { lastValidBlockHeight: "500" } })).toMatchObject({ state: "dropped" });
  });

  it("reports provider outages as RpcUnavailableError", async () => {
    const adapter = new SolanaAdapter({}, 1000, () => fakeSolanaRpc({ down: true }) as never);
    await expect(adapter.getBalance(DEVNET, SOL, "11111111111111111111111111111111")).rejects.toBeInstanceOf(RpcUnavailableError);
    expect((await adapter.health(DEVNET)).ok).toBe(false);
  });
});

const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("LI.FI provider", () => {
  const req = { fromChainId: 1, toChainId: 8453, fromToken: "0x0000000000000000000000000000000000000000", toToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", fromAmountBase: 10n ** 17n, fromAddress: "0x1", toAddress: "0x1", slippageBps: 50 };

  it("sends the documented parameters and normalises the estimate", async () => {
    let url = "";
    let headers: Record<string, string> = {};
    const fetchImpl = (async (u: string, init: RequestInit) => {
      url = u;
      headers = init.headers as Record<string, string>;
      return jsonResponse(200, {
        id: "q1",
        tool: "across",
        estimate: { toAmount: "305000000", toAmountMin: "303475000", approvalAddress: null, executionDuration: 62.4, feeCosts: [{ name: "Bridge fee", amount: "100", amountUSD: "0.0001", included: true, token: { symbol: "ETH" } }], gasCosts: [{ amount: "5000", amountUSD: "0.01", token: { symbol: "ETH" } }] },
        includedSteps: [{ type: "cross", tool: "across", action: { fromChainId: 1, toChainId: 8453 } }],
        transactionRequest: { to: "0xabc", data: "0x1234", value: "0x16345785d8a0000", chainId: 1 },
      });
    }) as unknown as typeof fetch;
    const q = await new LifiProvider("key-1", "payzen", fetchImpl).quote(req);
    const params = new URL(url).searchParams;
    expect(params.get("slippage")).toBe("0.005");
    expect(params.get("fromAmount")).toBe("100000000000000000");
    expect(headers["x-lifi-api-key"]).toBe("key-1");
    expect(q).toMatchObject({ toAmountBase: 305_000_000n, toAmountMinBase: 303_475_000n, estimatedSeconds: 62, tool: "across" });
    expect(q.fees[0]).toMatchObject({ included: true, amountBase: "100" });
    expect(q.transactionRequest).toEqual({ to: "0xabc", data: "0x1234", value: (10n ** 17n).toString(), chainId: 1 });
  });

  it("classifies errors: 429/5xx retryable, 4xx not; status 404 means not indexed yet", async () => {
    const p429 = new LifiProvider(undefined, "payzen", (async () => jsonResponse(429, { message: "slow down" })) as unknown as typeof fetch);
    await expect(p429.quote(req)).rejects.toMatchObject({ retryable: true });
    const p400 = new LifiProvider(undefined, "payzen", (async () => jsonResponse(400, { message: "No available quotes" })) as unknown as typeof fetch);
    await expect(p400.quote(req)).rejects.toMatchObject({ retryable: false, message: "No available quotes" });
    const p404 = new LifiProvider(undefined, "payzen", (async () => jsonResponse(404, { message: "Not found", code: 1003 })) as unknown as typeof fetch);
    expect((await p404.status({ txHash: "0x1", fromChainId: 1, toChainId: 8453, tool: null })).status).toBe("NOT_FOUND");
  });
});

describe("CoinGecko provider", () => {
  it("uses the plan's header and keeps exact decimals with the provider timestamp", async () => {
    let headers: Record<string, string> = {};
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      headers = init.headers as Record<string, string>;
      return new Response('{"ethereum":{"usd":3051.270000000000000001,"usd_24h_change":-1.25,"last_updated_at":1795000000}}', { status: 200 });
    }) as unknown as typeof fetch;
    const out = await new CoinGeckoProvider("demo-key", "demo", fetchImpl).getPrices(["ethereum", "missing-coin"], "USD");
    expect(headers["x-cg-demo-api-key"]).toBe("demo-key");
    expect(out.get("ethereum")!.price.toFixed()).toBe("3051.270000000000000001");
    expect(out.get("ethereum")!.asOf.toISOString()).toBe(new Date(1795000000 * 1000).toISOString());
    expect(out.has("missing-coin")).toBe(false);
  });
});

describe("payment URIs", () => {
  const network = (family: "EVM" | "SOLANA" | "TRON" | "BITCOIN") => ({ id: "n", family, chainId: family === "EVM" ? 84532 : null }) as never;
  it("builds EIP-681 and Solana Pay URIs", () => {
    expect(paymentUri(network("EVM"), { kind: "NATIVE", decimals: 18, contractAddress: null } as never, "0x00000000000000000000000000000000000000b0", 10n ** 18n)).toBe("ethereum:0x00000000000000000000000000000000000000B0@84532?value=1000000000000000000");
    expect(paymentUri(network("SOLANA"), { kind: "SPL", decimals: 6, contractAddress: "Mint1111111111111111111111111111" } as never, "Dest111111111111111111111111111", 1_500_000n, { label: "PAYZEN" })).toBe("solana:Dest111111111111111111111111111?amount=1.5&spl-token=Mint1111111111111111111111111111&label=PAYZEN");
  });

  it("uses the plain address for TRON (no ratified URI standard) and refuses unknown families", () => {
    const trc20 = { kind: "TRC20", decimals: 6, contractAddress: "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf" } as never;
    expect(paymentUri(network("TRON"), trc20, "TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL", 5_000_000n)).toBe("TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL");
    expect(() => paymentUri(network("BITCOIN"), trc20, "bc1q", null)).toThrow(/No payment URI/);
  });
});
