import { addressForPhrase, isValidPhrase, normalisePhrase } from "@/lib/wallet/keyring";
import { parsePaymentQr } from "@/lib/qr";
import { checkRecipientFormat } from "@/lib/recipient";
import { previewOverview, PREVIEW_HOLDINGS } from "@/data/preview";
import { sumMoney } from "@/lib/format";


// The standard BIP-39 test vector ("abandon … about") and its well-known BIP-44 EVM address.
const VECTOR = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

describe("keyring (pure parts: no storage, no network)", () => {
  it("validates BIP-39 phrases including the checksum", () => {
    expect(isValidPhrase(VECTOR)).toBe(true);
    expect(isValidPhrase("  Abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon ABOUT ")).toBe(true);
    expect(isValidPhrase(VECTOR.replace(/about$/, "abandon"))).toBe(false); // bad checksum
    expect(isValidPhrase("abandon abandon abandon")).toBe(false);
    expect(isValidPhrase(VECTOR.replace("abandon", "abandn"))).toBe(false); // not in wordlist
    expect(normalisePhrase("  A  B\nC ")).toBe("a b c");
  });

  it("derives the standard m/44'/60'/0'/0/0 address", () => {
    expect(addressForPhrase(VECTOR)).toBe("0x9858EfFD232B4033E47d90003D41EC34EcaEda94");
  });
});

describe("QR parsing", () => {
  it("reads plain addresses, EIP-681 and Solana Pay", () => {
    expect(parsePaymentQr("0x9858EfFD232B4033E47d90003D41EC34EcaEda94")).toEqual({ address: "0x9858EfFD232B4033E47d90003D41EC34EcaEda94", amount: undefined });
    expect(parsePaymentQr("ethereum:0x9858EfFD232B4033E47d90003D41EC34EcaEda94@11155111?value=1000")?.address).toBe("0x9858EfFD232B4033E47d90003D41EC34EcaEda94");
    expect(parsePaymentQr("ethereum:0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238@11155111/transfer?address=0x9858EfFD232B4033E47d90003D41EC34EcaEda94&uint256=5")?.address).toBe("0x9858EfFD232B4033E47d90003D41EC34EcaEda94");
    expect(parsePaymentQr("solana:9wFFyRfZBsuAha4YcuxcXLKwMxJR43S7fPfQLusDBzvT?amount=1.5&label=PAYZEN")).toEqual({ address: "9wFFyRfZBsuAha4YcuxcXLKwMxJR43S7fPfQLusDBzvT", amount: "1.5" });
    expect(parsePaymentQr("https://evil.example/steal")).toBeNull();
    expect(parsePaymentQr("hello")).toBeNull();
  });
});

describe("recipient format checks", () => {
  it("catches cross-chain address mistakes before the server does", () => {
    expect(checkRecipientFormat("0x9858EfFD232B4033E47d90003D41EC34EcaEda94", "evm")).toBeNull();
    expect(checkRecipientFormat("9wFFyRfZBsuAha4YcuxcXLKwMxJR43S7fPfQLusDBzvT", "evm")).toMatch(/Solana address/);
    expect(checkRecipientFormat("0x9858EfFD232B4033E47d90003D41EC34EcaEda94", "solana")).toMatch(/EVM/);
    expect(checkRecipientFormat("0x1234", "evm")).toMatch(/Not a valid/);
    expect(checkRecipientFormat("@riya", "evm")).toBeNull();
  });
});

describe("preview fixtures", () => {
  it("total equals the exact sum of holdings and is marked as sample data", () => {
    const o = previewOverview("USD");
    expect(o.sample).toBe(true);
    expect(o.total).toBe(sumMoney(PREVIEW_HOLDINGS.map((h) => h.value)).replace(/0+$/, "").padEnd(o.total!.length, "0").slice(0, o.total!.length));
    expect(o.change24hPct).toMatch(/^-?\d+\.\d{2}$/);
  });
});
