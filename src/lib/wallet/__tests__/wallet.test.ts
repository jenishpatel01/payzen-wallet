import { describe, expect, it } from "vitest";
import { parseTransaction, recoverTransactionAddress, type Hex } from "viem";
import { checkVaultPassword, decryptPhrase, encryptPhrase, VaultError } from "../vault-crypto";
import { createPhrase, evmAddressForPhrase, isValidPhrase, normalisePhrase, signEvmWithPhrase, type UnsignedEvmTx } from "../keys";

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

  it("signs exactly the prepared fields (what the backend verifies)", async () => {
    const signed = await signEvmWithPhrase(VECTOR, unsigned(), VECTOR_ADDRESS);
    const tx = parseTransaction(signed as Hex);
    expect(await recoverTransactionAddress({ serializedTransaction: signed as never })).toBe(VECTOR_ADDRESS);
    expect(tx).toMatchObject({ chainId: 11155111, nonce: 7, value: BigInt(1000000000000000), gas: BigInt(21000), maxFeePerGas: BigInt(3000000000), type: "eip1559" });
    expect(tx.to?.toLowerCase()).toBe("0x1c7d4b196cb0c7b01d743fbc6116a902379c7238");
  });

  it("signs legacy-priced networks", async () => {
    const signed = await signEvmWithPhrase(VECTOR, unsigned({ type: "legacy", gasPrice: "5000000000", maxFeePerGas: undefined, maxPriorityFeePerGas: undefined, chainId: 97 }), VECTOR_ADDRESS);
    expect(parseTransaction(signed as Hex)).toMatchObject({ type: "legacy", gasPrice: BigInt(5000000000), chainId: 97 });
  });

  it("refuses to sign for a different account", async () => {
    await expect(signEvmWithPhrase(VECTOR, unsigned({ from: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" }), VECTOR_ADDRESS)).rejects.toMatchObject({ code: "ACCOUNT_MISMATCH" });
    await expect(signEvmWithPhrase(VECTOR, unsigned(), "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238")).rejects.toMatchObject({ code: "ACCOUNT_MISMATCH" });
  });
});
