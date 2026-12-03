import { createKeyPairFromPrivateKeyBytes, getAddressFromPublicKey, getBase58Encoder, getPublicKeyFromAddress, verifySignature, type SignatureBytes } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { utils as tw } from "tronweb";
import { getAddress, verifyMessage, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import type { AssetRef, NetworkRef } from "../../src/modules/chains/chain.types.js";
import { EvmAdapter } from "../../src/modules/chains/evm.adapter.js";
import { SolanaAdapter } from "../../src/modules/chains/solana.adapter.js";
import { TronAdapter } from "../../src/modules/chains/tron.adapter.js";
import { FakeTron } from "../helpers/fake-tron.js";
// The phone's own code, imported from the mobile app (pure TypeScript, no React Native).
import { addressesFromPhrase, deriveKey, seedFromPhrase } from "../../../mobile/src/lib/wallet/chains/derive.js";
import { checkEvmIntent, erc20TransferData, signEvm, signEvmMessage } from "../../../mobile/src/lib/wallet/chains/evm.js";
import { IntentMismatchError, type TransferIntent } from "../../../mobile/src/lib/wallet/chains/intent.js";
import { associatedTokenAddress, checkSolanaIntent, signSolana, signSolanaMessage } from "../../../mobile/src/lib/wallet/chains/solana.js";
import { checkTronIntent, signTron, signTronMessage } from "../../../mobile/src/lib/wallet/chains/tron.js";

/**
 * Contract between the mobile app's on-device signers (mobile/src/lib/wallet/chains)
 * and the backend's chain adapters. The phone derives keys from a BIP-39 phrase,
 * checks the prepared transaction against what the user reviewed, and signs; the
 * backend must accept exactly that and nothing else. MOCKED nodes: no network.
 */
const PHRASE = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const seed = seedFromPhrase(PHRASE);
const evm = deriveKey(seed, "evm");
const sol = deriveKey(seed, "solana");
const tron = deriveKey(seed, "tron");

describe("key derivation matches the reference libraries", () => {
  it("EVM m/44'/60'/0'/0/0 equals viem's", () => {
    expect(evm.address).toBe(mnemonicToAccount(PHRASE).address);
    expect(evm.address).toBe("0x9858EfFD232B4033E47d90003D41EC34EcaEda94");
  });

  it("TRON m/44'/195'/0'/0/0 equals TronWeb's", () => {
    const ref = tw.accounts.generateAccountWithMnemonic(PHRASE, "m/44'/195'/0'/0/0") as { address: string; privateKey: string };
    expect(tron.address).toBe(ref.address);
    expect(Buffer.from(tron.secret).toString("hex")).toBe(ref.privateKey.replace(/^0x/, "").toLowerCase());
  });

  it("Solana m/44'/501'/0'/0' (SLIP-0010) equals the Phantom-compatible address", async () => {
    const kp = await createKeyPairFromPrivateKeyBytes(sol.secret);
    expect(sol.address).toBe(await getAddressFromPublicKey(kp.publicKey));
    // Published vector for this phrase at m/44'/501'/0'/0'.
    expect(sol.address).toBe("HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk");
  });

  it("addressesFromPhrase returns public addresses only", () => {
    const a = addressesFromPhrase(PHRASE);
    expect(a).toEqual({ evm: evm.address, solana: sol.address, tron: tron.address });
    expect(JSON.stringify(a)).not.toMatch(/[0-9a-f]{64}/i);
  });
});

describe("EVM", () => {
  const SEPOLIA: NetworkRef = { id: "ethereum-sepolia", family: "EVM", chainId: 11155111, isTestnet: true, nativeSymbol: "ETH", nativeDecimals: 18, requiredConfirmations: 3, avgBlockSeconds: 12 };
  const adapter = new EvmAdapter({}, 1000);
  const TO = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
  const USDC = "0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8";
  const native = { chainId: 11155111, from: evm.address, to: TO, value: "1000000000000000", data: "0x", nonce: 7, gas: "21000", type: "eip1559", maxFeePerGas: "3000000000", maxPriorityFeePerGas: "1000000000" };
  const intent: TransferIntent = { family: "evm", from: evm.address, to: TO, amountBase: 1_000_000_000_000_000n, token: null, chainId: 11155111, maxFeeBase: 21000n * 3_000_000_000n };

  it("signs a reviewed native transfer the backend accepts", async () => {
    checkEvmIntent(native, intent);
    const signed = await signEvm(evm.secret, native);
    const v = await adapter.verifySigned(SEPOLIA, signed, native, evm.address);
    expect(v.from.toLowerCase()).toBe(evm.address.toLowerCase());
  });

  it("signs a reviewed ERC-20 transfer the backend accepts", async () => {
    const token = { ...native, to: USDC, value: "0", data: erc20TransferData(TO, 2_500_000n), gas: "65000" };
    const t: TransferIntent = { ...intent, amountBase: 2_500_000n, token: { contract: USDC, decimals: 6 }, maxFeeBase: 65000n * 3_000_000_000n };
    checkEvmIntent(token, t);
    await adapter.verifySigned(SEPOLIA, await signEvm(evm.secret, token), token, evm.address);
  });

  it("refuses to sign what differs from the review", () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ ...native, to: "0x000000000000000000000000000000000000dEaD" }, "recipient"],
      [{ ...native, value: "2000000000000000" }, "amount"],
      [{ ...native, chainId: 1 }, "different network"],
      [{ ...native, data: "0x095ea7b3" }, "contract data"],
      [{ ...native, maxFeePerGas: "9000000000" }, "fee"],
      [{ ...native, type: "eip7702", authorizationList: [] }, "transaction type"],
      [{ ...native, from: "0x000000000000000000000000000000000000dEaD" }, "different account"],
    ];
    for (const [u, why] of cases) expect(() => checkEvmIntent(u, intent), why).toThrow(IntentMismatchError);
  });

  it("proves address ownership with an EIP-191 signature", async () => {
    const sig = await signEvmMessage(evm.secret, "PAYZEN ownership challenge 123");
    expect(await verifyMessage({ address: getAddress(evm.address), message: "PAYZEN ownership challenge 123", signature: sig as Hex })).toBe(true);
  });
});

describe("TRON", () => {
  const NILE: NetworkRef = { id: "tron-nile", family: "TRON", chainId: null, isTestnet: true, nativeSymbol: "TRX", nativeDecimals: 6, requiredConfirmations: 19, avgBlockSeconds: 3 };
  const TRX: AssetRef = { id: "trx", symbol: "TRX", decimals: 6, kind: "NATIVE", contractAddress: null };
  const USDT_ADDR = "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf";
  const USDT: AssetRef = { id: "usdt", symbol: "USDT", decimals: 6, kind: "TRC20", contractAddress: USDT_ADDR };
  const BOB = "TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL";
  let fake: FakeTron;
  let adapter: TronAdapter;
  beforeEach(() => {
    fake = new FakeTron();
    adapter = new TronAdapter({ "tron-nile": ["https://nile.invalid"] }, 500, { requestFactory: () => fake.request, pool: { sleep: async () => {} }, now: () => fake.timestamp });
    fake.setTrx(tron.address, 50_000_000n);
    fake.setTrx(BOB, 1n);
    fake.addToken(USDT_ADDR, { symbol: "USDT", name: "Tether USD", decimals: 6 });
    fake.setToken(USDT_ADDR, tron.address, 9_000_000n);
  });

  it("signs a reviewed TRX transfer the backend accepts and broadcasts", async () => {
    const p = await adapter.prepareTransfer(NILE, { from: tron.address, to: BOB, asset: TRX, amount: 1_500_000n, speed: "standard" });
    const intent: TransferIntent = { family: "tron", from: tron.address, to: BOB, amountBase: 1_500_000n, token: null, maxFeeBase: p.chosen.maxFeeBase };
    checkTronIntent(p.unsignedTx, intent, fake.timestamp);
    const signed = signTron(tron.secret, p.unsignedTx);
    const v = await adapter.verifySigned(NILE, signed, p.unsignedTx, tron.address);
    expect(v.hash).toBe(String(p.unsignedTx.txID));
    expect(await adapter.broadcast(NILE, signed)).toBe(v.hash);
  });

  it("signs a reviewed TRC-20 transfer the backend accepts", async () => {
    const p = await adapter.prepareTransfer(NILE, { from: tron.address, to: BOB, asset: USDT, amount: 2_000_000n, speed: "standard" });
    const intent: TransferIntent = { family: "tron", from: tron.address, to: BOB, amountBase: 2_000_000n, token: { contract: USDT_ADDR, decimals: 6 }, maxFeeBase: p.chosen.maxFeeBase };
    checkTronIntent(p.unsignedTx, intent, fake.timestamp);
    await adapter.verifySigned(NILE, signTron(tron.secret, p.unsignedTx), p.unsignedTx, tron.address);
  });

  it("refuses to sign what differs from the review, decoded from the raw bytes", async () => {
    const p = await adapter.prepareTransfer(NILE, { from: tron.address, to: BOB, asset: TRX, amount: 1_500_000n, speed: "standard" });
    const ok: TransferIntent = { family: "tron", from: tron.address, to: BOB, amountBase: 1_500_000n, token: null };
    expect(() => checkTronIntent(p.unsignedTx, { ...ok, amountBase: 1_000_000n }, fake.timestamp)).toThrow(IntentMismatchError);
    expect(() => checkTronIntent(p.unsignedTx, { ...ok, to: "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf" }, fake.timestamp)).toThrow(IntentMismatchError);
    expect(() => checkTronIntent(p.unsignedTx, { ...ok, token: { contract: USDT_ADDR, decimals: 6 } }, fake.timestamp)).toThrow(IntentMismatchError);
    // A JSON `raw_data` that disagrees with the signed bytes changes nothing: only the bytes are read.
    const lying = { ...p.unsignedTx, raw_data: { contract: [{ parameter: { value: { amount: 1 } } }] } };
    checkTronIntent(lying, ok, fake.timestamp);
    // A server-supplied txID that doesn't hash from the bytes is refused.
    expect(() => checkTronIntent({ ...p.unsignedTx, txID: "00".repeat(32) }, ok, fake.timestamp)).toThrow(IntentMismatchError);
    // Expired transactions are refused.
    expect(() => checkTronIntent(p.unsignedTx, ok, fake.timestamp + 25 * 3_600_000)).toThrow(IntentMismatchError);
  });

  it("refuses a TRC-20 fee limit above the reviewed maximum", async () => {
    const p = await adapter.prepareTransfer(NILE, { from: tron.address, to: BOB, asset: USDT, amount: 2_000_000n, speed: "standard" });
    const intent: TransferIntent = { family: "tron", from: tron.address, to: BOB, amountBase: 2_000_000n, token: { contract: USDT_ADDR, decimals: 6 }, maxFeeBase: 1n };
    expect(() => checkTronIntent(p.unsignedTx, intent, fake.timestamp)).toThrow(/fee limit/);
  });

  it("proves address ownership with a TIP-191 signature", () => {
    const sig = signTronMessage(tron.secret, "PAYZEN ownership challenge 123");
    expect(tw.message.verifyMessage("PAYZEN ownership challenge 123", sig)).toBe(tron.address);
  });
});

describe("Solana", () => {
  const DEVNET: NetworkRef = { id: "solana-devnet", family: "SOLANA", chainId: null, isTestnet: true, nativeSymbol: "SOL", nativeDecimals: 9, requiredConfirmations: 32, avgBlockSeconds: 1 };
  const BOB = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
  const SOL: AssetRef = { id: "sol", symbol: "SOL", decimals: 9, kind: "NATIVE", contractAddress: null };
  const USDC: AssetRef = { id: "usdc", symbol: "USDC", decimals: 6, kind: "SPL", contractAddress: MINT };
  const r = <T>(v: T) => ({ send: async () => v });
  const rpc = (destAtaExists: boolean) => ({
    getLatestBlockhash: () => r({ value: { blockhash: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", lastValidBlockHeight: 1000n } }),
    getFeeForMessage: () => r({ value: 5000n }),
    getAccountInfo: () => r({ value: destAtaExists ? { data: ["", "base64"] } : null }),
    getMinimumBalanceForRentExemption: () => r(2_039_280n),
  });
  const adapter = (exists = true) => new SolanaAdapter({}, 1000, () => rpc(exists) as never);

  it("derives associated token accounts exactly like the token program", async () => {
    const [ref] = await findAssociatedTokenPda({ owner: BOB as never, mint: MINT as never, tokenProgram: TOKEN_PROGRAM_ADDRESS });
    expect(associatedTokenAddress(BOB, MINT)).toBe(ref);
  });

  it("signs a reviewed SOL transfer the backend accepts", async () => {
    const p = await adapter().prepareTransfer(DEVNET, { from: sol.address, to: BOB, asset: SOL, amount: 25_000_000n, speed: "standard" });
    checkSolanaIntent(p.unsignedTx, { family: "solana", from: sol.address, to: BOB, amountBase: 25_000_000n, token: null });
    const signed = signSolana(sol.secret, p.unsignedTx);
    const v = await adapter().verifySigned(DEVNET, signed, p.unsignedTx, sol.address);
    expect(v.from).toBe(sol.address);
  });

  it("signs a reviewed SPL transfer (creating the recipient's token account) the backend accepts", async () => {
    const p = await adapter(false).prepareTransfer(DEVNET, { from: sol.address, to: BOB, asset: USDC, amount: 3_000_000n, speed: "standard" });
    const intent: TransferIntent = { family: "solana", from: sol.address, to: BOB, amountBase: 3_000_000n, token: { contract: MINT, decimals: 6 } };
    checkSolanaIntent(p.unsignedTx, intent);
    await adapter().verifySigned(DEVNET, signSolana(sol.secret, p.unsignedTx), p.unsignedTx, sol.address);
  });

  it("refuses to sign what differs from the review", async () => {
    const nat = await adapter().prepareTransfer(DEVNET, { from: sol.address, to: BOB, asset: SOL, amount: 25_000_000n, speed: "standard" });
    const ok: TransferIntent = { family: "solana", from: sol.address, to: BOB, amountBase: 25_000_000n, token: null };
    expect(() => checkSolanaIntent(nat.unsignedTx, { ...ok, amountBase: 1n })).toThrow(IntentMismatchError);
    expect(() => checkSolanaIntent(nat.unsignedTx, { ...ok, to: MINT })).toThrow(IntentMismatchError);
    expect(() => checkSolanaIntent(nat.unsignedTx, { ...ok, token: { contract: MINT, decimals: 6 } })).toThrow(IntentMismatchError);
    const spl = await adapter().prepareTransfer(DEVNET, { from: sol.address, to: BOB, asset: USDC, amount: 3_000_000n, speed: "standard" });
    const tok: TransferIntent = { ...ok, amountBase: 3_000_000n, token: { contract: MINT, decimals: 6 } };
    expect(() => checkSolanaIntent(spl.unsignedTx, { ...tok, token: { contract: MINT, decimals: 9 } })).toThrow(IntentMismatchError);
    expect(() => checkSolanaIntent(spl.unsignedTx, { ...tok, to: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB" })).toThrow(IntentMismatchError);
  });

  it("proves address ownership with an ed25519 signature (base58)", async () => {
    const msg = "PAYZEN ownership challenge 123";
    const sig = getBase58Encoder().encode(signSolanaMessage(sol.secret, msg)) as unknown as SignatureBytes;
    expect(await verifySignature(await getPublicKeyFromAddress(sol.address as never), sig, new TextEncoder().encode(msg))).toBe(true);
  });
});
