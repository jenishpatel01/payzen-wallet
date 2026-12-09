import { privateKeyToAccount } from "viem/accounts";
import { encodeFunctionData, getAddress, parseAbi, type Hex } from "viem";
import { toHex } from "./bytes";
import { mismatch, type TransferIntent } from "./intent";

const TRANSFER = "a9059cbb";
const word = (v: bigint) => v.toString(16).padStart(64, "0");
const lower = (s: unknown) => String(s ?? "").toLowerCase();

/**
 * Chain ids this build signs for: the supported testnets, fixed here rather than read from the API's
 * network list, so a tampered list can't turn a testnet signature into a mainnet one. Mainnet
 * signing needs a reviewed change here (and ALLOW_MAINNET on the server).
 */
export const SIGNABLE_EVM_CHAIN_IDS: ReadonlySet<number> = new Set([11155111, 84532, 421614, 11155420, 80002, 97, 43113]);

function checkChain(u: Record<string, unknown>, expected: number | null | undefined) {
  mismatch(SIGNABLE_EVM_CHAIN_IDS.has(Number(u.chainId)), "this network isn't enabled for signing in this app");
  if (expected != null) mismatch(Number(u.chainId) === expected, "it's for a different network");
}

/** ERC-20 / BEP-20 `transfer(to, amount)` calldata. */
export function erc20TransferData(to: string, amount: bigint) {
  return `0x${TRANSFER}${word(BigInt(to))}${word(amount)}`;
}

/** Checks the prepared EVM transaction says exactly what was reviewed. */
export function checkEvmIntent(u: Record<string, unknown>, intent: TransferIntent) {
  mismatch(lower(u.from) === lower(intent.from), "it's from a different account");
  checkChain(u, intent.chainId);
  const type = String(u.type ?? "eip1559");
  mismatch(type === "eip1559" || type === "legacy", "unsupported transaction type");
  mismatch(u.accessList === undefined || (Array.isArray(u.accessList) && u.accessList.length === 0), "it carries an access list");
  mismatch(u.authorizationList === undefined, "it delegates the account (EIP-7702)");
  const value = BigInt(String(u.value ?? "0"));
  const data = lower(u.data ?? "0x");
  if (intent.token) {
    mismatch(lower(u.to) === lower(intent.token.contract), "it calls a different token contract");
    mismatch(value === 0n, "it also sends native currency");
    mismatch(data === erc20TransferData(intent.to, intent.amountBase).toLowerCase(), "the token recipient or amount differs");
  } else {
    mismatch(lower(u.to) === lower(intent.to), "the recipient differs");
    mismatch(value === intent.amountBase, "the amount differs");
    mismatch(data === "0x" || data === "", "it carries contract data");
  }
  if (intent.maxFeeBase != null) {
    const perGas = BigInt(String(type === "legacy" ? u.gasPrice : u.maxFeePerGas));
    const worst = BigInt(String(u.gas)) * perGas;
    // The reviewed maximum may include an L2's L1 data fee, so this only ever catches a larger fee.
    mismatch(worst <= intent.maxFeeBase + intent.maxFeeBase / 100n, "the network fee is higher than reviewed");
  }
}

/** Signs exactly the prepared fields (after checkEvmIntent). Returns the serialized signed transaction. */
export async function signEvm(privateKey: Uint8Array, u: Record<string, unknown>): Promise<Hex> {
  const account = privateKeyToAccount(`0x${toHex(privateKey)}`);
  mismatch(lower(u.from) === account.address.toLowerCase(), "it's from a different account");
  const base = { chainId: Number(u.chainId), to: u.to as Hex, value: BigInt(String(u.value ?? "0")), data: ((u.data as Hex) || "0x") as Hex, nonce: Number(u.nonce), gas: BigInt(String(u.gas)) };
  return u.type === "legacy"
    ? account.signTransaction({ ...base, type: "legacy", gasPrice: BigInt(String(u.gasPrice)) })
    : account.signTransaction({ ...base, type: "eip1559", maxFeePerGas: BigInt(String(u.maxFeePerGas)), maxPriorityFeePerGas: BigInt(String(u.maxPriorityFeePerGas)) });
}

/** ERC-20 `approve(spender, amount)` calldata (amount 0 = revoke). */
export function erc20ApproveData(spender: string, amount: bigint) {
  return `0x095ea7b3${word(BigInt(spender))}${word(amount)}`;
}

/** Uniswap's Permit2, at the same address on every chain it's deployed to. Pinned here, not taken from the API. */
export const PERMIT2_ADDRESS = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const lockdownAbi = parseAbi(["struct TokenSpenderPair { address token; address spender; }", "function lockdown(TokenSpenderPair[] approvals)"]);

/**
 * The call that revokes an approval, built on the phone per kind; it can only take a permission away.
 * ERC-20: approve(spender, 0) on the token. NFT operator: setApprovalForAll(operator, false) on the
 * collection. Permit2: lockdown([(token, spender)]) on Permit2.
 */
export function revokeCall(kind: "erc20" | "nft_operator" | "permit2", token: string, spender: string): { to: string; data: string } {
  if (kind === "nft_operator") return { to: token, data: `0xa22cb465${word(BigInt(spender))}${word(0n)}` };
  if (kind === "permit2") return { to: PERMIT2_ADDRESS, data: encodeFunctionData({ abi: lockdownAbi, functionName: "lockdown", args: [[{ token: getAddress(token), spender: getAddress(spender) }]] }) };
  return { to: token, data: erc20ApproveData(spender, 0n) };
}

/** A contract call the user reviewed: exact target, calldata and value. */
export interface EvmCallIntent {
  from: string;
  to: string;
  data: string;
  value: bigint;
  chainId?: number | null;
}

export function checkEvmCall(u: Record<string, unknown>, intent: EvmCallIntent) {
  mismatch(lower(u.from) === lower(intent.from), "it's from a different account");
  checkChain(u, intent.chainId);
  mismatch(String(u.type ?? "eip1559") === "eip1559" || u.type === "legacy", "unsupported transaction type");
  mismatch(u.authorizationList === undefined, "it delegates the account (EIP-7702)");
  mismatch(lower(u.to) === lower(intent.to), "it calls a different contract");
  mismatch(lower(u.data) === lower(intent.data), "the call differs");
  mismatch(BigInt(String(u.value ?? "0")) === intent.value, "the amount differs");
}

/**
 * Contracts a swap may call, per chain id (P7-05): pinned here, never taken from the API. Same list
 * as the backend (backend/src/modules/swaps/swap-allowlist.ts). LI.FI's Diamond on the chains it
 * shares with PAYZEN (docs.li.fi/smart-contracts/deployments, checked 2026-12-09). Testnets have no
 * entry: LI.FI doesn't route there, so this app refuses every swap until mainnet is enabled.
 */
const LIFI_DIAMOND = "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae";
export const SWAP_CONTRACTS: Readonly<Record<number, readonly string[]>> = {
  1: [LIFI_DIAMOND],
  10: [LIFI_DIAMOND],
  56: [LIFI_DIAMOND],
  137: [LIFI_DIAMOND],
  8453: [LIFI_DIAMOND],
  42161: [LIFI_DIAMOND],
  43114: [LIFI_DIAMOND],
};

/**
 * A provider-built swap call. Its calldata can't be re-derived on the phone, so
 * the check pins everything else: account, chain, the provider's contract (which
 * must also be on the pinned list), the exact native value (the swap amount for
 * native assets, zero for tokens), and no account delegation.
 */
export function checkEvmSwap(
  u: Record<string, unknown>,
  intent: { from: string; chainId: number | null; value: bigint; router: string | null },
  allowed: Readonly<Record<number, readonly string[]>> = SWAP_CONTRACTS,
) {
  mismatch(lower(u.from) === lower(intent.from), "it's from a different account");
  checkChain(u, intent.chainId);
  mismatch(String(u.type ?? "eip1559") === "eip1559" || u.type === "legacy", "unsupported transaction type");
  mismatch(u.authorizationList === undefined, "it delegates the account (EIP-7702)");
  mismatch(!!intent.router, "the quote doesn't name the swap contract");
  mismatch(lower(u.to) === lower(intent.router), "it calls a different contract than the quoted one");
  mismatch((allowed[Number(u.chainId)] ?? []).includes(lower(u.to)), "it calls a swap contract PAYZEN doesn't recognise");
  mismatch(BigInt(String(u.value ?? "0")) === intent.value, "it sends a different amount than quoted");
  mismatch(lower(u.data).length > 10, "it isn't a swap call");
}

/** EIP-191 personal message: text, or raw bytes as hex (WalletConnect personal_sign). */
export async function signEvmMessage(privateKey: Uint8Array, message: string | { raw: Hex }) {
  return privateKeyToAccount(`0x${toHex(privateKey)}`).signMessage({ message });
}

/** EIP-712 typed data (WalletConnect eth_signTypedData_v4), after the user reviewed domain and message. */
export async function signEvmTypedData(privateKey: Uint8Array, data: { domain: Record<string, unknown>; types: Record<string, unknown>; primaryType: string; message: Record<string, unknown> }) {
  const types = { ...data.types } as Record<string, unknown>;
  delete types.EIP712Domain; // viem derives the domain type itself
  const account = privateKeyToAccount(`0x${toHex(privateKey)}`);
  // Arbitrary (runtime) typed data: viem's generics need a concrete schema, so the parameters are passed untyped.
  const sign = account.signTypedData as (p: Record<string, unknown>) => Promise<Hex>;
  return sign({ domain: data.domain, types, primaryType: data.primaryType, message: data.message });
}
