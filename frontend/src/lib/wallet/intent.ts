import { encodeFunctionData, getAddress, isAddress, isHex, parseAbi } from "viem";
import { checkAmount, toBaseUnits } from "@/lib/live/amounts";

/**
 * Signing-intent verification for the web wallet.
 *
 * The backend prepares every unsigned transaction. Before the wallet password unlocks the key,
 * this module checks the prepared transaction against what the user asked for on this device:
 * the recipient and amount they typed, the token they picked, the network's chain id (pinned in
 * this build, not taken from the API), and the fee ceiling they reviewed. A compromised or buggy
 * API can then no longer get a different recipient, amount, token, chain, approval or a larger fee
 * signed. Mirrors the mobile app's checks (mobile/src/lib/wallet/chains/evm.ts).
 */

/**
 * EVM networks this web build will sign for, with their chain ids. Taken from the chain specs, not
 * from the API, so a tampered network list can't redirect a signature to another chain. Testnets
 * only: mainnet signing needs a reviewed change here (and ALLOW_MAINNET on the server).
 */
export const SIGNABLE_EVM_CHAINS: Readonly<Record<string, number>> = Object.freeze({
  "ethereum-sepolia": 11155111,
  "base-sepolia": 84532,
  "arbitrum-sepolia": 421614,
  "optimism-sepolia": 11155420,
  "polygon-amoy": 80002,
  "bsc-testnet": 97,
  "avalanche-fuji": 43113,
});

/** Upper bound for a gas limit (above any current block gas limit on the supported networks). */
const MAX_GAS = BigInt(60_000_000);
const MIN_GAS = BigInt(21_000);
const ZERO = BigInt(0);
const ONE = BigInt(1);
const HUNDRED = BigInt(100);

interface Common {
  /** PAYZEN network id the user chose, e.g. "ethereum-sepolia". */
  networkId: string;
  /** The account in this browser that signs. */
  from: string;
  /** Worst-case network fee shown on the review screen, in the native asset's base units. */
  maxFeeBase?: bigint | null;
}

export type SigningIntent =
  /** A payment: recipient and amount as the user entered them; token null = native asset. */
  | (Common & { kind: "transfer"; to: string; amountBase: bigint; token: { contract: string } | null })
  /** A contract call whose calldata this device built or can rebuild (e.g. approve(spender, 0)). */
  | (Common & { kind: "call"; to: string; data: string; value: bigint })
  /** A provider-built swap: calldata can't be rebuilt here, so everything around it is pinned. */
  | (Common & { kind: "swap"; router: string | null; value: bigint });

export class IntentMismatchError extends Error {
  constructor(readonly reason: string) {
    super(`This transaction doesn't match what you reviewed: ${reason}. Nothing was signed.`);
    this.name = "IntentMismatchError";
  }
}

function must(cond: unknown, reason: string): asserts cond {
  if (!cond) throw new IntentMismatchError(reason);
}

const lower = (v: unknown) => String(v ?? "").toLowerCase();
const word = (v: bigint) => v.toString(16).padStart(64, "0");

/** A non-negative integer given as a decimal string or number; anything else fails. */
function uint(v: unknown, what: string): bigint {
  must(typeof v === "string" || typeof v === "number" || typeof v === "bigint", `the ${what} is missing`);
  const s = String(v);
  must(/^\d{1,78}$/.test(s), `the ${what} isn't a valid number`);
  return BigInt(s);
}

/** ERC-20 / BEP-20 `transfer(to, amount)` calldata. */
export const erc20TransferData = (to: string, amount: bigint) => `0xa9059cbb${word(BigInt(to))}${word(amount)}`;
/** ERC-20 `approve(spender, amount)` calldata (amount 0 = revoke). */
export const erc20ApproveData = (spender: string, amount: bigint) => `0x095ea7b3${word(BigInt(spender))}${word(amount)}`;
/** ERC-721 / ERC-1155 `setApprovalForAll(operator, approved)` calldata. */
export const setApprovalForAllData = (operator: string, approved: boolean) => `0xa22cb465${word(BigInt(operator))}${word(approved ? ONE : ZERO)}`;

/**
 * Throws IntentMismatchError unless the prepared transaction says exactly what the user asked for.
 * Pure: no key material is involved, so this runs before the vault is unlocked.
 */
/**
 * Contracts a swap may call, per chain id (P7-05): pinned here, never taken from the API. Same list
 * as the backend (backend/src/modules/swaps/swap-allowlist.ts) and the mobile app. LI.FI's Diamond
 * on the chains it shares with PAYZEN (docs.li.fi/smart-contracts/deployments, checked 2026-12-09).
 * Testnets have no entry: LI.FI doesn't route there, so the web wallet refuses every swap until
 * mainnet is enabled.
 */
const LIFI_DIAMOND = "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae";
export const SWAP_CONTRACTS: Readonly<Record<number, readonly string[]>> = Object.freeze({
  1: [LIFI_DIAMOND],
  10: [LIFI_DIAMOND],
  56: [LIFI_DIAMOND],
  137: [LIFI_DIAMOND],
  8453: [LIFI_DIAMOND],
  42161: [LIFI_DIAMOND],
  43114: [LIFI_DIAMOND],
});

export function checkEvmTransaction(u: Record<string, unknown>, intent: SigningIntent, swapContracts: Readonly<Record<number, readonly string[]>> = SWAP_CONTRACTS): void {
  // ── Envelope: account, chain, transaction shape ──
  must(u.family === undefined || u.family === "evm", "it isn't an EVM transaction");
  must(isAddress(intent.from, { strict: false }) && lower(u.from) === lower(intent.from), "it's from a different account");
  const chainId = SIGNABLE_EVM_CHAINS[intent.networkId];
  must(chainId !== undefined, "this network isn't enabled for signing in the web wallet");
  must(Number(u.chainId) === chainId && String(u.chainId) === String(chainId), "it's for a different network");
  const type = u.type === undefined ? "eip1559" : u.type;
  must(type === "eip1559" || type === "legacy", "unsupported transaction type");
  must(u.accessList === undefined || (Array.isArray(u.accessList) && u.accessList.length === 0), "it carries an access list");
  must(u.authorizationList === undefined, "it delegates the account (EIP-7702)");
  must(typeof u.to === "string" && isAddress(u.to, { strict: false }), "it has no valid destination (contract creation isn't allowed)");
  const data = u.data === undefined || u.data === null ? "0x" : u.data;
  must(typeof data === "string" && isHex(data) && data.length % 2 === 0, "its data is malformed");
  const nonce = uint(u.nonce, "nonce");
  must(nonce <= BigInt(Number.MAX_SAFE_INTEGER), "the nonce is out of range");
  const gas = uint(u.gas, "gas limit");
  must(gas >= MIN_GAS && gas <= MAX_GAS, "the gas limit is out of range");
  const value = uint(u.value ?? "0", "amount");
  let perGas: bigint;
  if (type === "legacy") {
    perGas = uint(u.gasPrice, "gas price");
  } else {
    perGas = uint(u.maxFeePerGas, "maximum fee");
    must(uint(u.maxPriorityFeePerGas, "priority fee") <= perGas, "the priority fee exceeds the maximum fee");
  }
  if (intent.maxFeeBase != null) {
    // The reviewed maximum may include an L2's L1 data fee, so this only ever catches a larger fee.
    must(gas * perGas <= intent.maxFeeBase + intent.maxFeeBase / HUNDRED, "the network fee is higher than reviewed");
  }

  // ── What the transaction does ──
  const to = lower(u.to);
  const calldata = lower(data);
  switch (intent.kind) {
    case "transfer":
      if (intent.token) {
        must(to === lower(intent.token.contract), "it calls a different token contract");
        must(value === ZERO, "it also sends native currency");
        must(calldata === erc20TransferData(intent.to, intent.amountBase), "the token recipient or amount differs");
      } else {
        must(to === lower(intent.to), "the recipient differs");
        must(value === intent.amountBase, "the amount differs");
        must(calldata === "0x", "it carries contract data");
      }
      return;
    case "call":
      must(to === lower(intent.to), "it calls a different contract");
      must(calldata === lower(intent.data), "the call differs");
      must(value === intent.value, "the amount differs");
      return;
    case "swap":
      must(!!intent.router, "the quote doesn't name the swap contract");
      must(to === lower(intent.router), "it calls a different contract than the quoted one");
      must((swapContracts[chainId] ?? []).includes(to), "it calls a swap contract PAYZEN doesn't recognise");
      must(value === intent.value, "it sends a different amount than quoted");
      must(calldata.length > 10, "it isn't a swap call");
      return;
  }
}

/** The amount the user typed, in base units; refuses anything `checkAmount` wouldn't accept. */
export function typedAmountBase(amount: string, decimals: number): bigint {
  const problem = checkAmount(amount, decimals);
  must(problem === null, "the amount isn't valid for this asset");
  return toBaseUnits(amount, decimals);
}

/** Every chain in SIGNABLE_EVM_CHAINS uses 18 decimals for its native currency. */
const NATIVE_DECIMALS = 18;

/** The worst-case fee of the fee option the user picked on the review screen, in base units. */
function reviewedMaxFee(fee: { chosen: string; options: { speed: string; max: string }[] }): bigint | null {
  const chosen = fee.options.find((o) => o.speed === fee.chosen);
  if (!chosen || checkAmount(chosen.max, NATIVE_DECIMALS) !== null) return null;
  return toBaseUnits(chosen.max, NATIVE_DECIMALS);
}

/**
 * The intent for a payment, from what the user entered on this screen. Refuses when the server's
 * review already differs from it: another network or asset, another typed address, another amount.
 * A `@username` is resolved by the server, so its reviewed address (shown in full on the review
 * screen) is used. Paying a payment request (`typed` null) has nothing typed to compare with: the
 * reviewed recipient and amount are pinned, so the signature can't differ from the review.
 */
export function transferIntent(input: {
  from: string;
  networkId: string;
  typed: { to: string; amount: string } | null;
  asset: { id: string; networkId: string; kind: string; decimals: number; contractAddress: string | null } | null;
  review: { network: { id: string }; asset: { id: string; decimals: number }; to: string; amount: { base: string }; fee: { chosen: string; options: { speed: string; max: string }[] } };
}): SigningIntent {
  const { asset, review } = input;
  must(asset && asset.networkId === input.networkId && review.network.id === input.networkId && review.asset.id === asset.id && review.asset.decimals === asset.decimals, "the asset or network differs");
  must(isAddress(review.to, { strict: false }), "the recipient isn't a valid address");
  must(/^\d{1,78}$/.test(review.amount.base) && BigInt(review.amount.base) > ZERO, "the amount isn't valid");
  const amountBase = BigInt(review.amount.base);
  if (input.typed) {
    const typedTo = input.typed.to.trim();
    if (!typedTo.startsWith("@")) must(lower(typedTo) === lower(review.to), "the recipient differs from the one you entered");
    must(typedAmountBase(input.typed.amount, asset.decimals) === amountBase, "the amount differs from the one you entered");
  }
  let token: { contract: string } | null = null;
  if (asset.kind !== "native") {
    must(asset.contractAddress && isAddress(asset.contractAddress, { strict: false }), "the token has no contract address");
    token = { contract: asset.contractAddress };
  }
  return { kind: "transfer", networkId: input.networkId, from: input.from, to: review.to, amountBase, token, maxFeeBase: reviewedMaxFee(review.fee) };
}

/**
 * The intent for a provider-built swap. The calldata comes from the swap provider and can't be
 * rebuilt here, so the account, chain, contract (the quoted router, which must also be on the pinned
 * list), the native amount and the fee are pinned instead.
 */
export function swapIntent(input: { from: string; networkId: string; router: string | null; fromAsset: { kind: string; decimals: number }; amount: string }): SigningIntent {
  const value = input.fromAsset.kind === "native" ? typedAmountBase(input.amount, input.fromAsset.decimals) : ZERO;
  if (input.router) must(isAddress(input.router, { strict: false }), "the quoted contract isn't a valid address");
  return { kind: "swap", networkId: input.networkId, from: input.from, router: input.router, value };
}

/** Uniswap's Permit2, at the same address on every chain it's deployed to. Pinned here, not taken from the API. */
export const PERMIT2_ADDRESS = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const lockdownAbi = parseAbi(["struct TokenSpenderPair { address token; address spender; }", "function lockdown(TokenSpenderPair[] approvals)"]);
/** Permit2 `lockdown([(token, spender)])`: sets that Permit2 allowance to zero. */
export const permit2LockdownData = (token: string, spender: string) =>
  encodeFunctionData({ abi: lockdownAbi, functionName: "lockdown", args: [[{ token: getAddress(token), spender: getAddress(spender) }]] });

/**
 * The intent for revoking an approval, built on this device per kind; the call can only ever take
 * a permission away:
 * - ERC-20 allowance: `approve(spender, 0)` on the token
 * - NFT operator: `setApprovalForAll(operator, false)` on the collection
 * - Permit2 allowance: `lockdown([(token, spender)])` on the Permit2 contract
 */
export function revokeIntent(input: { from: string; networkId: string; kind?: "erc20" | "nft_operator" | "permit2"; token: string; spender: string; maxFee?: string | null }): SigningIntent {
  must(isAddress(input.token, { strict: false }) && isAddress(input.spender, { strict: false }), "the approval's addresses aren't valid");
  const maxFeeBase = input.maxFee && checkAmount(input.maxFee, NATIVE_DECIMALS) === null ? toBaseUnits(input.maxFee, NATIVE_DECIMALS) : null;
  const common = { kind: "call" as const, networkId: input.networkId, from: input.from, value: ZERO, maxFeeBase };
  switch (input.kind ?? "erc20") {
    case "nft_operator":
      return { ...common, to: input.token, data: setApprovalForAllData(input.spender, false) };
    case "permit2":
      return { ...common, to: PERMIT2_ADDRESS, data: permit2LockdownData(input.token, input.spender) };
    default:
      return { ...common, to: input.token, data: erc20ApproveData(input.spender, ZERO) };
  }
}

/** The only message the web wallet signs: PAYZEN's ownership challenge (wallets.service.ts). */
const OWNERSHIP_MESSAGE =
  /^PAYZEN wants you to confirm you control this address:\n(0x[0-9a-fA-F]{40})\n\nSigning proves ownership only\. It does not authorise any transaction, approval or spending\.\n\nAccount: ([0-9A-Za-z_-]{1,64})\nNonce: [0-9A-Za-z_-]{16,64}\nIssued At: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z\nExpiration Time: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/**
 * Refuses any message but an ownership challenge for this account and address, so an API response
 * can't get a signature over other text (a sign-in message for another site, an off-chain order).
 */
export function checkOwnershipMessage(message: string, expected: { address: string; accountId: string }): void {
  const m = OWNERSHIP_MESSAGE.exec(message);
  must(m, "it isn't a PAYZEN ownership challenge");
  must(lower(m[1]) === lower(expected.address), "it names a different address");
  must(m[2] === expected.accountId, "it names a different account");
}
