import { describe, expect, it } from "vitest";
import { parseTransaction, recoverTransactionAddress, type Hex } from "viem";
import { checkVaultPassword, decryptPhrase, encryptPhrase, VaultError } from "../vault-crypto";
import { createPhrase, evmAddressForPhrase, isValidPhrase, normalisePhrase, signEvmWithPhrase, type UnsignedEvmTx } from "../keys";
import { IntentMismatchError, type SigningIntent } from "../intent";

// Standard BIP-39 test vector; never holds funds.
const VECTOR = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const VECTOR_ADDRESS = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94";
const PW = "Correct-Horse-9";
const FAST = 1_000; // low iteration count keeps unit tests fast; production uses 600k

describe("recovery phrases", () => {
  it("creates valid 12-word phrases and validates checksums", () => {
    const p = createPhrase();
    expect(p.split(" ")).toHaveLength(12);
    expect(isValidPhrase(p)).toBe(true);
    expect(isValidPhrase(VECTOR)).toBe(true);
    expect(isValidPhrase(VECTOR.replace(/about$/, "abandon"))).toBe(false);
    expect(isValidPhrase("abandon abandon")).toBe(false);
    expect(normalisePhrase("  A  b\nC ")).toBe("a b c");
  });

  it("derives the standard m/44'/60'/0'/0/0 address", () => {
    expect(evmAddressForPhrase(VECTOR)).toBe(VECTOR_ADDRESS);
  });
});

describe("vault encryption (WebCrypto PBKDF2 + AES-GCM)", () => {
  it("round-trips and never stores the phrase in clear", async () => {
    const rec = await encryptPhrase(VECTOR, PW, VECTOR_ADDRESS, FAST);
    expect(JSON.stringify(rec)).not.toContain("abandon");
    expect(rec.kdf).toMatchObject({ name: "PBKDF2", hash: "SHA-256", iterations: FAST });
    expect(await decryptPhrase(rec, PW)).toBe(VECTOR);
  });

  it("uses a fresh salt and IV every time", async () => {
    const a = await encryptPhrase(VECTOR, PW, VECTOR_ADDRESS, FAST);
    const b = await encryptPhrase(VECTOR, PW, VECTOR_ADDRESS, FAST);
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
    expect(a.data).not.toBe(b.data);
  });

  it("rejects a wrong password and a tampered record", async () => {
    const rec = await encryptPhrase(VECTOR, PW, VECTOR_ADDRESS, FAST);
    await expect(decryptPhrase(rec, "Wrong-Horse-9")).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
    const flipped = { ...rec, data: rec.data.slice(0, -4) + (rec.data.slice(-4) === "AAAA" ? "BBBB" : "AAAA") };
    await expect(decryptPhrase(flipped, PW)).rejects.toBeInstanceOf(VaultError);
  });

  it("refuses weak wallet passwords", async () => {
    expect(checkVaultPassword("short")).toMatch(/10 characters/);
    expect(checkVaultPassword("alllowercaseletters")).toMatch(/three/);
    expect(checkVaultPassword(PW)).toBeNull();
    await expect(encryptPhrase(VECTOR, "password", VECTOR_ADDRESS, FAST)).rejects.toMatchObject({ code: "WEAK_PASSWORD" });
  });
});

describe("EVM signing of backend-prepared transactions", () => {
  const unsigned = (over: Partial<UnsignedEvmTx> = {}): UnsignedEvmTx => ({
    family: "evm",
    chainId: 11155111,
    from: VECTOR_ADDRESS,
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
  const OTHER = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
  // What the user asked for: 0.001 Sepolia ETH to OTHER.
  const intent = (over: Partial<SigningIntent> = {}) => ({ kind: "transfer", networkId: "ethereum-sepolia", from: VECTOR_ADDRESS, to: OTHER, amountBase: BigInt("1000000000000000"), token: null, ...over }) as SigningIntent;

  it("signs exactly the prepared fields (what the backend verifies)", async () => {
    const signed = await signEvmWithPhrase(VECTOR, unsigned(), VECTOR_ADDRESS, intent());
    const tx = parseTransaction(signed as Hex);
    expect(await recoverTransactionAddress({ serializedTransaction: signed as never })).toBe(VECTOR_ADDRESS);
    expect(tx).toMatchObject({ chainId: 11155111, nonce: 7, value: BigInt(1000000000000000), gas: BigInt(21000), maxFeePerGas: BigInt(3000000000), type: "eip1559" });
    expect(tx.to?.toLowerCase()).toBe("0x1c7d4b196cb0c7b01d743fbc6116a902379c7238");
  });

  it("signs legacy-priced networks", async () => {
    const signed = await signEvmWithPhrase(VECTOR, unsigned({ type: "legacy", gasPrice: "5000000000", maxFeePerGas: undefined, maxPriorityFeePerGas: undefined, chainId: 97 }), VECTOR_ADDRESS, intent({ networkId: "bsc-testnet" }));
    expect(parseTransaction(signed as Hex)).toMatchObject({ type: "legacy", gasPrice: BigInt(5000000000), chainId: 97 });
  });

  it("refuses to sign for a different account", async () => {
    // Prepared for another account than the one the user is paying from: refused before any key use.
    await expect(signEvmWithPhrase(VECTOR, unsigned({ from: OTHER }), VECTOR_ADDRESS, intent())).rejects.toBeInstanceOf(IntentMismatchError);
    await expect(signEvmWithPhrase(VECTOR, unsigned(), OTHER, intent())).rejects.toMatchObject({ code: "ACCOUNT_MISMATCH" });
    // Consistent request, but the unlocked phrase holds a different key.
    await expect(signEvmWithPhrase(VECTOR, unsigned({ from: OTHER, to: VECTOR_ADDRESS }), OTHER, intent({ from: OTHER, to: VECTOR_ADDRESS }))).rejects.toMatchObject({ code: "ACCOUNT_MISMATCH" });
  });

  it("refuses to sign a transaction that differs from the user's intent", async () => {
    await expect(signEvmWithPhrase(VECTOR, unsigned({ to: VECTOR_ADDRESS }), VECTOR_ADDRESS, intent())).rejects.toThrow(/recipient differs/);
    await expect(signEvmWithPhrase(VECTOR, unsigned({ value: "2000000000000000" }), VECTOR_ADDRESS, intent())).rejects.toThrow(/amount differs/);
  });
});
