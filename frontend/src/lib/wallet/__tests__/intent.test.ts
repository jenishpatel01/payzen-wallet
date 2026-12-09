import { describe, expect, it } from "vitest";
import { checkEvmTransaction, checkOwnershipMessage, erc20ApproveData, erc20TransferData, IntentMismatchError, PERMIT2_ADDRESS, permit2LockdownData, revokeIntent, setApprovalForAllData, SWAP_CONTRACTS, swapIntent, transferIntent, type SigningIntent } from "../intent";

/**
 * The web signer's last line of defence against a compromised or buggy API: every prepared
 * transaction is compared with what the user asked for before the vault is unlocked.
 */
const ME = "0x9858EfFD232B4033E47d90003D41EC34EcaEda94";
const BOB = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
const MALLORY = "0x000000000000000000000000000000000000dEaD";
const USDC = "0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8";
const ROUTER = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";

const base = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  family: "evm",
  chainId: 11155111,
  from: ME,
  to: BOB,
  value: "1000000000000000",
  data: "0x",
  nonce: 7,
  gas: "21000",
  type: "eip1559",
  maxFeePerGas: "3000000000",
  maxPriorityFeePerGas: "1000000000",
  ...over,
});
const native = (over: Partial<SigningIntent> = {}) => ({ kind: "transfer", networkId: "ethereum-sepolia", from: ME, to: BOB, amountBase: BigInt("1000000000000000"), token: null, ...over }) as SigningIntent;
const token = () => ({ kind: "transfer", networkId: "ethereum-sepolia", from: ME, to: BOB, amountBase: BigInt(25_000_000), token: { contract: USDC } }) as SigningIntent;
const tokenTx = (over: Record<string, unknown> = {}) => base({ to: USDC, value: "0", data: erc20TransferData(BOB, BigInt(25_000_000)), gas: "65000", ...over });

const refuses = (u: Record<string, unknown>, intent: SigningIntent, reason: RegExp) => {
  expect(() => checkEvmTransaction(u, intent)).toThrow(IntentMismatchError);
  expect(() => checkEvmTransaction(u, intent)).toThrow(reason);
};

describe("checkEvmTransaction: payments", () => {
  it("accepts a native transfer and a token transfer that match", () => {
    expect(() => checkEvmTransaction(base(), native())).not.toThrow();
    expect(() => checkEvmTransaction(base({ to: BOB.toLowerCase() }), native())).not.toThrow();
    expect(() => checkEvmTransaction(tokenTx(), token())).not.toThrow();
  });

  it("refuses a swapped recipient or amount (native)", () => {
    refuses(base({ to: MALLORY }), native(), /recipient differs/);
    refuses(base({ value: "1000000000000001" }), native(), /amount differs/);
    refuses(base({ data: "0xa9059cbb" }), native(), /contract data/);
  });

  it("refuses a swapped token contract, recipient or amount (ERC-20)", () => {
    refuses(tokenTx({ to: MALLORY }), token(), /different token contract/);
    refuses(tokenTx({ data: erc20TransferData(MALLORY, BigInt(25_000_000)) }), token(), /token recipient or amount/);
    refuses(tokenTx({ data: erc20TransferData(BOB, BigInt(25_000_001)) }), token(), /token recipient or amount/);
    refuses(tokenTx({ value: "1" }), token(), /native currency/);
    // An unlimited approval dressed up as a payment.
    refuses(tokenTx({ data: erc20ApproveData(MALLORY, (BigInt(1) << BigInt(256)) - BigInt(1)) }), token(), /token recipient or amount/);
  });
});

describe("checkEvmTransaction: envelope", () => {
  it("pins the chain id per network in this build", () => {
    refuses(base({ chainId: 1 }), native(), /different network/);
    refuses(base({ chainId: "0xaa36a7" }), native(), /different network/); // same number, ambiguous encoding
    refuses(base({ chainId: 84532 }), native(), /different network/);
    expect(() => checkEvmTransaction(base({ chainId: 84532 }), native({ networkId: "base-sepolia" }))).not.toThrow();
    // A network id the build doesn't know (including mainnets) is never signed.
    refuses(base({ chainId: 1 }), native({ networkId: "ethereum" }), /isn't enabled for signing/);
  });

  it("refuses another account", () => {
    refuses(base({ from: MALLORY }), native(), /different account/);
    refuses(base(), native({ from: "not-an-address" }), /different account/);
  });

  it("refuses EIP-7702 delegation, access lists, unknown types and contract creation", () => {
    refuses(base({ authorizationList: [] }), native(), /EIP-7702/);
    refuses(base({ accessList: [{ address: MALLORY, storageKeys: [] }] }), native(), /access list/);
    expect(() => checkEvmTransaction(base({ accessList: [] }), native())).not.toThrow();
    refuses(base({ type: "eip7702" }), native(), /unsupported transaction type/);
    refuses(base({ type: "eip4844" }), native(), /unsupported transaction type/);
    refuses(base({ to: undefined }), native(), /contract creation/);
    refuses(base({ to: null }), native(), /contract creation/);
    refuses(base({ to: "0x1234" }), native(), /contract creation/);
    refuses(base({ family: "solana" }), native(), /isn't an EVM transaction/);
  });

  it("refuses malformed fields", () => {
    refuses(base({ data: "0xzz" }), native(), /data is malformed/);
    refuses(base({ data: "0xabc" }), native(), /data is malformed/);
    refuses(base({ nonce: -1 }), native(), /nonce isn't a valid number/);
    refuses(base({ nonce: 1.5 }), native(), /nonce isn't a valid number/);
    refuses(base({ nonce: "9007199254740993" }), native(), /nonce is out of range/);
    refuses(base({ gas: "20999" }), native(), /gas limit is out of range/);
    refuses(base({ gas: "60000001" }), native(), /gas limit is out of range/);
    refuses(base({ gas: "0x5208" }), native(), /gas limit isn't a valid number/);
    refuses(base({ gas: undefined }), native(), /gas limit is missing/);
    refuses(base({ value: "-1" }), native(), /amount isn't a valid number/);
    refuses(base({ maxFeePerGas: "1e9" }), native(), /maximum fee isn't a valid number/);
    refuses(base({ maxPriorityFeePerGas: "4000000000" }), native(), /priority fee exceeds/);
    refuses(base({ type: "legacy", gasPrice: undefined }), native(), /gas price is missing/);
  });

  it("refuses a fee above the reviewed maximum", () => {
    const reviewed = BigInt(21000) * BigInt(3000000000); // gas × maxFeePerGas the review showed
    expect(() => checkEvmTransaction(base(), native({ maxFeeBase: reviewed }))).not.toThrow();
    refuses(base({ maxFeePerGas: "300000000000" }), native({ maxFeeBase: reviewed }), /network fee is higher/);
    refuses(base({ gas: "2100000" }), native({ maxFeeBase: reviewed }), /network fee is higher/);
    refuses(base({ type: "legacy", gasPrice: "300000000000" }), native({ maxFeeBase: reviewed }), /network fee is higher/);
  });
});

describe("checkEvmTransaction: contract calls and swaps", () => {
  const revoke = revokeIntent({ from: ME, networkId: "ethereum-sepolia", token: USDC, spender: ROUTER });
  const revokeTx = (over: Record<string, unknown> = {}) => base({ to: USDC, value: "0", data: erc20ApproveData(ROUTER, BigInt(0)), gas: "50000", ...over });

  it("accepts exactly approve(spender, 0) on the token", () => {
    expect(() => checkEvmTransaction(revokeTx(), revoke)).not.toThrow();
  });

  it("refuses a revoke turned into a new approval or a call elsewhere", () => {
    refuses(revokeTx({ data: erc20ApproveData(MALLORY, (BigInt(1) << BigInt(256)) - BigInt(1)) }), revoke, /call differs/);
    refuses(revokeTx({ data: setApprovalForAllData(MALLORY, true) }), revoke, /call differs/);
    refuses(revokeTx({ to: MALLORY }), revoke, /different contract/);
    refuses(revokeTx({ value: "5" }), revoke, /amount differs/);
  });

  it("revokes NFT operators with setApprovalForAll(operator, false) and Permit2 allowances with lockdown", () => {
    const COLLECTION = "0x00000000000000000000000000000000000c0113";
    const nft = revokeIntent({ from: ME, networkId: "ethereum-sepolia", kind: "nft_operator", token: COLLECTION, spender: ROUTER });
    const nftTx = (over: Record<string, unknown> = {}) => base({ to: COLLECTION, value: "0", data: setApprovalForAllData(ROUTER, false), gas: "50000", ...over });
    expect(() => checkEvmTransaction(nftTx(), nft)).not.toThrow();
    refuses(nftTx({ data: setApprovalForAllData(ROUTER, true) }), nft, /call differs/);
    refuses(nftTx({ data: setApprovalForAllData(MALLORY, false) }), nft, /call differs/);

    const p2 = revokeIntent({ from: ME, networkId: "ethereum-sepolia", kind: "permit2", token: USDC, spender: ROUTER });
    const p2Tx = (over: Record<string, unknown> = {}) => base({ to: PERMIT2_ADDRESS, value: "0", data: permit2LockdownData(USDC, ROUTER), gas: "60000", ...over });
    expect(permit2LockdownData(USDC, ROUTER).slice(0, 10)).toBe("0xcc53287f"); // lockdown((address,address)[])
    expect(() => checkEvmTransaction(p2Tx(), p2)).not.toThrow();
    // The Permit2 address is pinned in the build: a lookalike contract isn't accepted.
    refuses(p2Tx({ to: MALLORY }), p2, /different contract/);
    refuses(p2Tx({ data: permit2LockdownData(USDC, MALLORY) }), p2, /call differs/);
  });

  // LI.FI doesn't route on testnets, so the pinned list has no Sepolia entry; these checks run
  // against a test list that does, to exercise everything else.
  const testList = { 11155111: [ROUTER.toLowerCase()] };

  it("pins the router and the native amount of a swap", () => {
    const swap = swapIntent({ from: ME, networkId: "ethereum-sepolia", router: ROUTER, fromAsset: { kind: "native", decimals: 18 }, amount: "0.01" });
    const swapTx = (over: Record<string, unknown> = {}) => base({ to: ROUTER, value: "10000000000000000", data: "0x4630a0d8" + "00".repeat(64), gas: "300000", ...over });
    expect(() => checkEvmTransaction(swapTx(), swap, testList)).not.toThrow();
    expect(() => checkEvmTransaction(swapTx({ to: MALLORY }), swap, testList)).toThrow(/different contract than the quoted one/);
    expect(() => checkEvmTransaction(swapTx({ value: "20000000000000000" }), swap, testList)).toThrow(/different amount than quoted/);
    expect(() => checkEvmTransaction(swapTx({ data: "0x" }), swap, testList)).toThrow(/isn't a swap call/);
    // Token-in swaps send no native currency.
    const tokenSwap = swapIntent({ from: ME, networkId: "ethereum-sepolia", router: ROUTER, fromAsset: { kind: "erc20", decimals: 6 }, amount: "25" });
    expect(() => checkEvmTransaction(swapTx({ value: "1" }), tokenSwap, testList)).toThrow(/different amount than quoted/);
    expect(() => checkEvmTransaction(swapTx({ value: "0" }), tokenSwap, testList)).not.toThrow();
  });

  it("refuses a swap router that isn't pinned, even when the quote names it (P7-05)", () => {
    const swapTx = (over: Record<string, unknown> = {}) => base({ to: ROUTER, value: "0", data: "0x4630a0d8" + "00".repeat(64), gas: "300000", ...over });
    const quotedEvil = swapIntent({ from: ME, networkId: "ethereum-sepolia", router: MALLORY, fromAsset: { kind: "erc20", decimals: 6 }, amount: "25" });
    expect(() => checkEvmTransaction(swapTx({ to: MALLORY }), quotedEvil, testList)).toThrow(/doesn't recognise/);
    const noRouter = swapIntent({ from: ME, networkId: "ethereum-sepolia", router: null, fromAsset: { kind: "erc20", decimals: 6 }, amount: "25" });
    expect(() => checkEvmTransaction(swapTx(), noRouter, testList)).toThrow(/doesn't name/);
    // The built-in list has no testnet routers: swaps on Sepolia are refused.
    const swap = swapIntent({ from: ME, networkId: "ethereum-sepolia", router: ROUTER, fromAsset: { kind: "erc20", decimals: 6 }, amount: "25" });
    expect(() => checkEvmTransaction(swapTx(), swap)).toThrow(/doesn't recognise/);
    expect(SWAP_CONTRACTS[1]).toEqual(["0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae"]);
  });
});

describe("transferIntent: the review must match what the user entered", () => {
  const asset = { id: "a-eth", networkId: "ethereum-sepolia", kind: "native", decimals: 18, contractAddress: null };
  const usdc = { id: "a-usdc", networkId: "ethereum-sepolia", kind: "erc20", decimals: 6, contractAddress: USDC };
  const review = (over: Record<string, unknown> = {}) => ({
    network: { id: "ethereum-sepolia" },
    asset: { id: "a-eth", decimals: 18 },
    to: BOB,
    amount: { base: "1000000000000000" },
    fee: { chosen: "standard", options: [{ speed: "standard", max: "0.000063" }, { speed: "fast", max: "0.0001" }] },
    ...over,
  });
  const build = (over: Partial<Parameters<typeof transferIntent>[0]> = {}) => transferIntent({ from: ME, networkId: "ethereum-sepolia", typed: { to: BOB, amount: "0.001" }, asset, review: review(), ...over });

  it("builds the intent, with the reviewed maximum fee of the chosen speed", () => {
    expect(build()).toEqual({ kind: "transfer", networkId: "ethereum-sepolia", from: ME, to: BOB, amountBase: BigInt("1000000000000000"), token: null, maxFeeBase: BigInt("63000000000000") });
    const t = build({ asset: usdc, typed: { to: BOB, amount: "25" }, review: review({ asset: { id: "a-usdc", decimals: 6 }, amount: { base: "25000000" } }) });
    expect(t).toMatchObject({ token: { contract: USDC }, amountBase: BigInt(25_000_000) });
  });

  it("refuses a review for another recipient, amount, asset or network", () => {
    expect(() => build({ review: review({ to: MALLORY }) })).toThrow(/recipient differs/);
    expect(() => build({ review: review({ amount: { base: "1000000000000001" } }) })).toThrow(/amount differs/);
    expect(() => build({ review: review({ asset: { id: "a-usdc", decimals: 6 } }) })).toThrow(/asset or network differs/);
    expect(() => build({ review: review({ network: { id: "base-sepolia" } }) })).toThrow(/asset or network differs/);
    expect(() => build({ asset: null })).toThrow(/asset or network differs/);
    expect(() => build({ asset: { ...usdc, id: "a-eth", contractAddress: null } })).toThrow(/asset or network differs/);
  });

  it("uses the reviewed address for a @username and for a payment request", () => {
    expect(build({ typed: { to: "@bob", amount: "0.001" } })).toMatchObject({ to: BOB });
    expect(build({ typed: null })).toMatchObject({ to: BOB });
    expect(() => build({ typed: null, review: review({ to: "not-an-address" }) })).toThrow(/isn't a valid address/);
  });

  it("refuses a token without a contract address", () => {
    expect(() => build({ asset: { ...usdc, contractAddress: null }, typed: { to: BOB, amount: "25" }, review: review({ asset: { id: "a-usdc", decimals: 6 }, amount: { base: "25000000" } }) })).toThrow(/no contract address/);
  });
});

describe("checkOwnershipMessage: the only message the web wallet signs", () => {
  const ACCOUNT = "3f1c2a7e-9b1d-4c55-8f0e-2d6b7a9c1e44";
  // Same layout as backend/src/modules/wallets/wallets.service.ts ownershipChallenge().
  const challenge = (address = ME, account = ACCOUNT) =>
    [
      "PAYZEN wants you to confirm you control this address:",
      address,
      "",
      "Signing proves ownership only. It does not authorise any transaction, approval or spending.",
      "",
      `Account: ${account}`,
      "Nonce: q8Zk3vN1cX0aP4mT7sR2wQ",
      "Issued At: 2026-12-08T09:00:00.000Z",
      "Expiration Time: 2026-12-08T09:10:00.000Z",
    ].join("\n");
  const expected = { address: ME, accountId: ACCOUNT };

  it("accepts PAYZEN's challenge for this account", () => {
    expect(() => checkOwnershipMessage(challenge(), expected)).not.toThrow();
    expect(() => checkOwnershipMessage(challenge(ME.toLowerCase()), expected)).not.toThrow();
  });

  it("refuses another address, another account, or any other text", () => {
    expect(() => checkOwnershipMessage(challenge(BOB), expected)).toThrow(/different address/);
    expect(() => checkOwnershipMessage(challenge(ME, "another-account"), expected)).toThrow(/different account/);
    expect(() => checkOwnershipMessage("example.com wants you to sign in with your Ethereum account:\n" + ME, expected)).toThrow(/isn't a PAYZEN ownership challenge/);
    expect(() => checkOwnershipMessage(challenge() + "\nI approve transferring all my tokens.", expected)).toThrow(IntentMismatchError);
    expect(() => checkOwnershipMessage(challenge().replace("It does not authorise", "It authorises"), expected)).toThrow(IntentMismatchError);
  });
});
