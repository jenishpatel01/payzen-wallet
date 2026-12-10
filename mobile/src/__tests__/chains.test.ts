import { addressesFromPhrase, deriveKey, seedFromPhrase } from "@/lib/wallet/chains/derive";
import { checkEvmCall, checkEvmIntent, checkEvmSwap, erc20TransferData, PERMIT2_ADDRESS, revokeCall, SWAP_CONTRACTS } from "@/lib/wallet/chains/evm";
import { IntentMismatchError } from "@/lib/wallet/chains/intent";
import { associatedTokenAddress, parseMessage, signSolana } from "@/lib/wallet/chains/solana";
import { b64 } from "@/lib/wallet/chains/bytes";
import { signTronMessage } from "@/lib/wallet/chains/tron";
import { checkRecipientFormat, familyOfNetwork, isSolanaAddress, isTronAddress } from "@/lib/recipient";
import { buildTransferIntent } from "@/lib/wallet/review-intent";
import type { AssetDto, Network, PreparedTransfer } from "@/lib/api/types";

/**
 * Pure parts of the phone's multi-chain keyring. The full cross-check against
 * the backend's real verification lives in backend/test/unit/mobile-signer-contract.test.ts.
 */
const PHRASE = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

describe("derivation (standard BIP-39 test phrase)", () => {
  it("gives the reference addresses for every family", () => {
    expect(addressesFromPhrase(PHRASE)).toEqual({
      evm: "0x9858EfFD232B4033E47d90003D41EC34EcaEda94", // m/44'/60'/0'/0/0
      tron: "TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH", // m/44'/195'/0'/0/0 (TronWeb)
      solana: "HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk", // m/44'/501'/0'/0' (Phantom)
    });
  });

  it("rejects invalid phrases", () => {
    expect(() => seedFromPhrase("abandon abandon abandon")).toThrow();
    expect(() => seedFromPhrase(PHRASE.replace("about", "abandon"))).toThrow(); // bad checksum
  });
});

describe("EVM intent check", () => {
  const TO = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
  const from = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94";
  const u = { chainId: 11155111, from, to: TO, value: "1000", data: "0x", nonce: 1, gas: "21000", type: "eip1559", maxFeePerGas: "10", maxPriorityFeePerGas: "1" };
  const intent = { family: "evm" as const, from, to: TO, amountBase: 1000n, token: null, chainId: 11155111, maxFeeBase: 210000n };

  it("accepts the reviewed transfer and rejects any change", () => {
    expect(() => checkEvmIntent(u, intent)).not.toThrow();
    expect(() => checkEvmIntent({ ...u, value: "1001" }, intent)).toThrow(IntentMismatchError);
    expect(() => checkEvmIntent({ ...u, to: from }, intent)).toThrow(IntentMismatchError);
    expect(() => checkEvmIntent({ ...u, gas: "50000" }, intent)).toThrow(/fee/);
    expect(() => checkEvmIntent({ ...u, chainId: 1 }, { ...intent, chainId: 1 })).toThrow(/isn't enabled for signing/);
    expect(() => checkEvmIntent({ ...u, chainId: 1 }, { ...intent, chainId: null })).toThrow(/isn't enabled for signing/);
  });

  it("checks token transfers by their calldata", () => {
    const USDC = "0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8";
    const t = { ...u, to: USDC, value: "0", data: erc20TransferData(TO, 5n) };
    expect(() => checkEvmIntent(t, { ...intent, amountBase: 5n, token: { contract: USDC, decimals: 6 } })).not.toThrow();
    expect(() => checkEvmIntent(t, { ...intent, amountBase: 6n, token: { contract: USDC, decimals: 6 } })).toThrow(IntentMismatchError);
  });
});

describe("EVM swap check", () => {
  const from = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94";
  const ROUTER = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";
  const u = { chainId: 11155111, from, to: ROUTER, value: "5000", data: "0x4630a0d8" + "00".repeat(64), nonce: 2, gas: "300000", type: "eip1559", maxFeePerGas: "10", maxPriorityFeePerGas: "1" };
  const intent = { from, chainId: 11155111, value: 5000n, router: ROUTER };
  // LI.FI doesn't route on testnets, so the pinned list has no Sepolia entry; these checks run
  // against a test list that does, to exercise everything else.
  const testList = { 11155111: [ROUTER.toLowerCase()] };
  it("pins account, chain, provider contract and value", () => {
    expect(() => checkEvmSwap(u, intent, testList)).not.toThrow();
    expect(() => checkEvmSwap({ ...u, to: "0x000000000000000000000000000000000000dEaD" }, intent, testList)).toThrow(/different contract/);
    expect(() => checkEvmSwap({ ...u, value: "9000" }, intent, testList)).toThrow(/different amount/);
    expect(() => checkEvmSwap({ ...u, chainId: 84532 }, intent, testList)).toThrow(/different network/);
    expect(() => checkEvmSwap({ ...u, chainId: 1 }, intent, testList)).toThrow(IntentMismatchError);
    // A network list that claims mainnet's chain id for a testnet doesn't get a mainnet signature.
    expect(() => checkEvmSwap({ ...u, chainId: 1 }, { ...intent, chainId: 1 }, testList)).toThrow(/isn't enabled for signing/);
    expect(() => checkEvmSwap({ ...u, authorizationList: [] }, intent, testList)).toThrow(/7702/);
    expect(() => checkEvmSwap({ ...u, data: "0x" }, intent, testList)).toThrow(/swap call/);
  });

  it("refuses a router that isn't pinned, even when the quote names it (P7-05)", () => {
    const evil = "0x000000000000000000000000000000000000dEaD";
    // The quote and the transaction agree, but the contract isn't on the list.
    expect(() => checkEvmSwap({ ...u, to: evil }, { ...intent, router: evil }, testList)).toThrow(/doesn't recognise/);
    // A quote that names no contract is refused.
    expect(() => checkEvmSwap(u, { ...intent, router: null }, testList)).toThrow(/doesn't name/);
    // The built-in list has no testnet routers: swaps on Sepolia are refused.
    expect(() => checkEvmSwap(u, intent)).toThrow(/doesn't recognise/);
    expect(SWAP_CONTRACTS[1]).toEqual(["0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae"]);
  });
});

describe("approval revoke calls", () => {
  const from = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94";
  const TOKEN = "0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8";
  const SPENDER = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";
  const u = (call: { to: string; data: string }) => ({ chainId: 11155111, from, to: call.to, value: "0", data: call.data, nonce: 3, gas: "60000", type: "eip1559", maxFeePerGas: "10", maxPriorityFeePerGas: "1" });

  it("builds a removal for each kind and refuses anything else", () => {
    const erc20 = revokeCall("erc20", TOKEN, SPENDER);
    expect(erc20.data.startsWith("0x095ea7b3") && erc20.data.endsWith("0".repeat(64))).toBe(true);
    const nft = revokeCall("nft_operator", TOKEN, SPENDER);
    expect(nft.to).toBe(TOKEN);
    expect(nft.data.startsWith("0xa22cb465") && nft.data.endsWith("0".repeat(64))).toBe(true);
    const p2 = revokeCall("permit2", TOKEN, SPENDER);
    expect(p2.to).toBe(PERMIT2_ADDRESS);
    expect(p2.data.slice(0, 10)).toBe("0xcc53287f");

    for (const call of [erc20, nft, p2]) {
      const intent = { from, to: call.to, data: call.data, value: 0n, chainId: 11155111 };
      expect(() => checkEvmCall(u(call), intent)).not.toThrow();
      // A server that swaps the revoke for an approval, or points it elsewhere, is refused.
      expect(() => checkEvmCall(u({ to: call.to, data: call.data.slice(0, -1) + "1" }), intent)).toThrow(IntentMismatchError);
      expect(() => checkEvmCall(u({ to: "0x000000000000000000000000000000000000dEaD", data: call.data }), intent)).toThrow(/different contract/);
    }
  });
});

describe("TRON signing", () => {
  it("signs a message digest as given, with the recovery id (value from @noble/curves 1.9.1)", () => {
    // Guards the noble-curves 2 upgrade: v2 hashes the message again unless told not to.
    const priv = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
    expect(signTronMessage(priv, "PAYZEN ownership proof")).toBe(
      "0x0685847fcb5950382e8b3bac96006de68d6de3946dd705d748142e466c6b87572eca49a98b679cb6d0eea6fb4ac2a16f624fa806f8e727f4f87ca1c735d20e561c",
    );
  });
});

describe("Solana message handling", () => {
  it("derives the recipient's associated token account", () => {
    // Known pair: owner + devnet USDC mint → ATA (checked against @solana-program/token in the backend contract test).
    const ata = associatedTokenAddress("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
    expect(isSolanaAddress(ata)).toBe(true);
  });

  it("refuses to sign a message whose fee payer isn't this account", () => {
    const seed = seedFromPhrase(PHRASE);
    const k = deriveKey(seed, "solana");
    // legacy message: header (1,0,1), 2 accounts (other, system), blockhash, 0 instructions
    const other = new Uint8Array(32).fill(7);
    const msg = new Uint8Array([1, 0, 1, 2, ...other, ...new Uint8Array(32), ...new Uint8Array(32).fill(1), 0]);
    expect(parseMessage(msg).accounts).toHaveLength(2);
    expect(() => signSolana(k.secret, { messageBase64: b64.encode(msg) })).toThrow(IntentMismatchError);
  });
});

describe("recipient formats", () => {
  it("maps network ids to families", () => {
    expect(familyOfNetwork("tron-nile")).toBe("tron");
    expect(familyOfNetwork("solana-devnet")).toBe("solana");
    expect(familyOfNetwork("bsc-testnet")).toBe("evm");
    expect(familyOfNetwork("avalanche-fuji")).toBe("evm");
  });

  it("validates TRON addresses with their checksum", () => {
    expect(isTronAddress("TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH")).toBe(true);
    expect(isTronAddress("TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdJ")).toBe(false);
    expect(checkRecipientFormat("TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH", "tron")).toBeNull();
    expect(checkRecipientFormat("TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdJ", "tron")).toMatch(/checksum/);
  });

  it("explains cross-chain mistakes", () => {
    expect(checkRecipientFormat("TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH", "evm")).toMatch(/TRON address/);
    expect(checkRecipientFormat("TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH", "solana")).toMatch(/TRON address/);
    expect(checkRecipientFormat("0x9858EfFD232B4033E47d90003D41EC34EcaEda94", "tron")).toMatch(/EVM/);
    expect(checkRecipientFormat("HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk", "tron")).toMatch(/Solana/);
  });
});

describe("review intent", () => {
  const network: Network = { id: "ethereum-sepolia", key: "ethereum-sepolia", name: "Sepolia", family: "evm", chainId: 11155111, isTestnet: true, nativeSymbol: "ETH", nativeDecimals: 18, integrationStatus: "implemented", readable: true, transactable: true, requiredConfirmations: 3, explorerTxUrl: null };
  const asset: AssetDto = { id: "a1", networkId: "ethereum-sepolia", symbol: "USDC", name: "USD Coin", decimals: 6, kind: "erc20", contractAddress: "0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8", hasMarketPrice: false };
  const TO = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
  const prepared = (over: Partial<PreparedTransfer["review"]> = {}) =>
    ({
      intentId: "i",
      expiresAt: "",
      review: { network: { id: network.id, name: "Sepolia", isTestnet: true }, asset: { id: "a1", symbol: "USDC", decimals: 6 }, from: "0x9858EfFD232B4033E47d90003D41EC34EcaEda94", to: TO, recipient: { kind: "address", label: null }, amount: { base: "1500000", formatted: "1.5" }, balance: { before: "9", afterAmount: "7.5" }, fee: { estimate: true, symbol: "ETH", method: "", chosen: "standard", options: [{ speed: "standard", expected: "0.0001", max: "0.0002" }], extras: [] }, ...over },
      unsignedTransaction: { family: "evm" },
      analysis: {} as never,
    }) as PreparedTransfer;

  it("builds the intent from the user's input and the review", () => {
    const i = buildTransferIntent({ prepared: prepared(), typedTo: TO.toLowerCase(), typedAmount: "1.5", asset, network });
    expect(i).toMatchObject({ family: "evm", to: TO, amountBase: 1_500_000n, token: { contract: asset.contractAddress, decimals: 6 }, chainId: 11155111, maxFeeBase: 200_000_000_000_000n });
  });

  it("refuses when the review differs from what the user entered", () => {
    expect(() => buildTransferIntent({ prepared: prepared({ to: "0x000000000000000000000000000000000000dEaD" }), typedTo: TO, typedAmount: "1.5", asset, network })).toThrow(/recipient/);
    expect(() => buildTransferIntent({ prepared: prepared({ amount: { base: "15000000", formatted: "15" } }), typedTo: TO, typedAmount: "1.5", asset, network })).toThrow(/amount/);
    // @username: the resolved address shown in the review is what gets signed.
    expect(buildTransferIntent({ prepared: prepared(), typedTo: "@ada", typedAmount: "1.5", asset, network }).to).toBe(TO);
  });
});
