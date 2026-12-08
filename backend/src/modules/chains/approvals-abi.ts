import { encodeFunctionData, erc20Abi, getAddress, parseAbi, type Hex } from "viem";

/**
 * Approval kinds the Approval Firewall understands, with the contract calls to read and revoke
 * each one. Shared by discovery (EvmAdapter), the approval list and the post-revoke re-check.
 */

/**
 * Uniswap's Permit2: one canonical address on every chain it's deployed to (CREATE2). Tokens
 * approved to it can be spent by any spender that holds a Permit2 allowance or a signed permit.
 */
export const PERMIT2_ADDRESS = "0x000000000022d473030f116ddee9f6b43ac78ba3";

/** Unlimited in practice: max uint160 (Permit2's maximum, also common for ERC-20) or more. */
export const UNLIMITED_FLOOR = (BigInt(1) << BigInt(160)) - BigInt(1);

export const nftOperatorAbi = parseAbi([
  "event ApprovalForAll(address indexed owner, address indexed operator, bool approved)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function setApprovalForAll(address operator, bool approved)",
]);

export const permit2Abi = parseAbi([
  "event Approval(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration)",
  "event Permit(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration, uint48 nonce)",
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "struct TokenSpenderPair { address token; address spender; }",
  "function lockdown(TokenSpenderPair[] approvals)",
]);

export type ApprovalKindName = "ERC20_ALLOWANCE" | "NFT_OPERATOR" | "PERMIT2_ALLOWANCE";

/**
 * The transaction that revokes an approval: ERC-20 `approve(spender, 0)` on the token, NFT
 * `setApprovalForAll(operator, false)` on the collection, Permit2 `lockdown([(token, spender)])`.
 */
export function revokeCall(kind: ApprovalKindName, token: string, spender: string): { to: string; data: Hex } {
  switch (kind) {
    case "ERC20_ALLOWANCE":
      return { to: token.toLowerCase(), data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [getAddress(spender), BigInt(0)] }) };
    case "NFT_OPERATOR":
      return { to: token.toLowerCase(), data: encodeFunctionData({ abi: nftOperatorAbi, functionName: "setApprovalForAll", args: [getAddress(spender), false] }) };
    case "PERMIT2_ALLOWANCE":
      return { to: PERMIT2_ADDRESS, data: encodeFunctionData({ abi: permit2Abi, functionName: "lockdown", args: [[{ token: getAddress(token), spender: getAddress(spender) }]] }) };
  }
}
