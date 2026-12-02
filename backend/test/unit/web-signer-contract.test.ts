import { describe, expect, it } from "vitest";
import { keccak256, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { SignedTxError, type NetworkRef } from "../../src/modules/chains/chain.types.js";
import { compareEvmTx, EvmAdapter } from "../../src/modules/chains/evm.adapter.js";

/**
 * Contract between the web wallet's signer (src/lib/wallet/keys.ts in the
 * web app) and the backend's signed-payload verification. The web signs the
 * prepared unsigned transaction field-for-field with a BIP-39/BIP-44 account
 * (m/44'/60'/0'/0/0); this test does the same with the standard BIP-39 test
 * vector and proves the backend accepts exactly that, and rejects anything
 * that differs from the reviewed intent. No RPC is involved: verification is
 * pure decoding + signer recovery + field comparison.
 */

const VECTOR = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const account = mnemonicToAccount(VECTOR);
const SEPOLIA: NetworkRef = { id: "ethereum-sepolia", family: "EVM", chainId: 11155111, isTestnet: true, nativeSymbol: "ETH", nativeDecimals: 18, requiredConfirmations: 3, avgBlockSeconds: 12 };
const adapter = new EvmAdapter({}, 1000);

const prepared = (over: Record<string, unknown> = {}) => ({
  chainId: 11155111,
  from: account.address,
  to: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  value: "1000000000000000",
  data: "0x",
  nonce: 7,
  gas: "21000",
  type: "eip1559",
  maxFeePerGas: "3000000000",
  maxPriorityFeePerGas: "1000000000",
  ...over,
});

/** Mirrors signEvmWithPhrase in the web app: every field taken from the prepared transaction. */
function webSign(u: Record<string, unknown>, tamper: Partial<{ to: Hex; value: bigint; chainId: number; nonce: number; maxFeePerGas: bigint }> = {}) {
  const base = {
    chainId: tamper.chainId ?? Number(u.chainId),
    to: tamper.to ?? (u.to as Hex),
    value: tamper.value ?? BigInt(String(u.value)),
    data: (u.data ?? "0x") as Hex,
    nonce: tamper.nonce ?? Number(u.nonce),
    gas: BigInt(String(u.gas)),
  };
  return u.type === "legacy"
    ? account.signTransaction({ ...base, type: "legacy", gasPrice: BigInt(String(u.gasPrice)) })
    : account.signTransaction({ ...base, type: "eip1559", maxFeePerGas: tamper.maxFeePerGas ?? BigInt(String(u.maxFeePerGas)), maxPriorityFeePerGas: BigInt(String(u.maxPriorityFeePerGas)) });
}

describe("web signer ↔ backend verification contract", () => {
  it("accepts an EIP-1559 transaction signed exactly as prepared", async () => {
    const u = prepared();
    const signed = await webSign(u);
    const v = await adapter.verifySigned(SEPOLIA, signed, u, account.address);
    expect(v.from).toBe(account.address.toLowerCase());
    expect(v.hash).toBe(keccak256(signed));
    expect(v.notes).toEqual([]);
  });

  it("accepts legacy-priced networks (BSC testnet style)", async () => {
    const u = prepared({ chainId: 97, type: "legacy", gasPrice: "5000000000", maxFeePerGas: undefined, maxPriorityFeePerGas: undefined });
    const signed = await webSign(u);
    const v = await adapter.verifySigned({ ...SEPOLIA, id: "bsc-testnet", chainId: 97 }, signed, u, account.address);
    expect(v.from).toBe(account.address.toLowerCase());
  });

  it.each([
    ["recipient", { to: "0x0000000000000000000000000000000000000001" as Hex }],
    ["amount", { value: 2n }],
    ["chain", { chainId: 1 }],
  ])("rejects a signature whose %s differs from the reviewed intent", async (_label, tamper) => {
    const u = prepared();
    const signed = await webSign(u, tamper);
    await expect(adapter.verifySigned(SEPOLIA, signed, u, account.address)).rejects.toBeInstanceOf(SignedTxError);
  });

  it("rejects a valid transaction signed by a different key", async () => {
    const u = prepared();
    const signed = await webSign(u);
    await expect(adapter.verifySigned(SEPOLIA, signed, u, "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238")).rejects.toMatchObject({ kind: "mismatch" });
  });

  it("rejects a fee cap more than double the reviewed one", async () => {
    const u = prepared();
    const signed = await webSign(u, { maxFeePerGas: 7_000_000_000n });
    await expect(adapter.verifySigned(SEPOLIA, signed, u, account.address)).rejects.toThrow(/fee/i);
  });

  it("rejects a different nonce (it could replace another pending transaction)", async () => {
    const u = prepared();
    const signed = await webSign(u, { nonce: 6 });
    await expect(adapter.verifySigned(SEPOLIA, signed, u, account.address)).rejects.toThrow(/nonce differs/);
  });

  it("rejects a gas limit raised by more than 50%", async () => {
    const u = prepared();
    const signed = await account.signTransaction({
      chainId: 11155111,
      to: u.to as Hex,
      value: BigInt(u.value),
      nonce: 7,
      gas: 40_000n,
      type: "eip1559",
      maxFeePerGas: 3_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
    });
    await expect(adapter.verifySigned(SEPOLIA, signed, u, account.address)).rejects.toThrow(/gas limit/);
  });

  it("rejects a worst-case fee above double the reviewed one even when each field is within bounds", async () => {
    const u = prepared();
    // gas +40% and fee cap +60%: 1.4 × 1.6 = 2.24x the reviewed maximum fee.
    const signed = await account.signTransaction({ chainId: 11155111, to: u.to as Hex, value: BigInt(u.value), nonce: 7, gas: 29_400n, type: "eip1559", maxFeePerGas: 4_800_000_000n, maxPriorityFeePerGas: 1_000_000_000n });
    await expect(adapter.verifySigned(SEPOLIA, signed, u, account.address)).rejects.toThrow(/maximum network fee/);
  });

  it("rejects an added access list", async () => {
    const u = prepared();
    const signed = await account.signTransaction({
      chainId: 11155111,
      to: u.to as Hex,
      value: BigInt(u.value),
      nonce: 7,
      gas: 21_000n,
      type: "eip1559",
      maxFeePerGas: 3_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
      accessList: [{ address: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", storageKeys: [] }],
    });
    await expect(adapter.verifySigned(SEPOLIA, signed, u, account.address)).rejects.toThrow(/access list/);
  });

  it("refuses an EIP-7702 transaction that would delegate the account to a contract", async () => {
    const u = prepared();
    const authorization = await account.signAuthorization!({ address: "0x000000000000000000000000000000000000dEaD", chainId: 11155111, nonce: 8 });
    const signed = await account.signTransaction({
      chainId: 11155111,
      to: u.to as Hex,
      value: BigInt(u.value),
      nonce: 7,
      gas: 21_000n,
      type: "eip7702",
      maxFeePerGas: 3_000_000_000n,
      maxPriorityFeePerGas: 1_000_000_000n,
      authorizationList: [authorization],
    });
    await expect(adapter.verifySigned(SEPOLIA, signed, u, account.address)).rejects.toThrow(/type eip7702 is not allowed/);
  });

  it("flags disallowed types on the wallet-broadcast path too", () => {
    const u = prepared();
    const same = { chainId: 11155111, to: u.to, value: BigInt(u.value), data: "0x" };
    expect(compareEvmTx(u, { ...same, type: "eip1559" })).toEqual([]);
    expect(compareEvmTx(u, { ...same, type: "eip7702" })).toEqual(["transaction type eip7702 is not allowed"]);
    expect(compareEvmTx(u, { ...same, type: "eip4844" })).toEqual(["transaction type eip4844 is not allowed"]);
  });

  it("rejects an unsigned or malformed payload", async () => {
    await expect(adapter.verifySigned(SEPOLIA, "0xdeadbeef", prepared(), account.address)).rejects.toBeInstanceOf(SignedTxError);
    await expect(adapter.verifySigned(SEPOLIA, "not-hex", prepared(), account.address)).rejects.toBeInstanceOf(SignedTxError);
  });
});
