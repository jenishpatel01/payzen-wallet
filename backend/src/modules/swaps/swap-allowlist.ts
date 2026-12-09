import { ErrorCode, unprocessable } from "../../common/errors.js";

/**
 * Contracts a swap may call or be approved to spend, per EVM chain id (P7-05). The swap
 * provider's quote names the router (`transactionRequest.to`) and the approval spender; both must
 * be on this list or the quote is refused. Pinned in code (reviewed like any other change), never
 * read from the provider or from configuration.
 *
 * LI.FI Diamond: 0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE on these chains, per LI.FI's
 * deployment list (docs.li.fi/smart-contracts/deployments, checked 2026-12-09). It differs on
 * zkSync, Linea, Taiko and Metis, which PAYZEN does not support. Testnets have no entry: LI.FI
 * doesn't route on them, so swaps there are refused.
 *
 * The mobile app and the web app pin the same list (mobile/src/lib/wallet/chains/evm.ts,
 * frontend/src/lib/wallet/intent.ts).
 */
const LIFI_DIAMOND = "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae";

export const SWAP_CONTRACTS: Readonly<Record<number, readonly string[]>> = {
  1: [LIFI_DIAMOND], // Ethereum
  10: [LIFI_DIAMOND], // OP Mainnet
  56: [LIFI_DIAMOND], // BNB Smart Chain
  137: [LIFI_DIAMOND], // Polygon PoS
  8453: [LIFI_DIAMOND], // Base
  42161: [LIFI_DIAMOND], // Arbitrum One
  43114: [LIFI_DIAMOND], // Avalanche C-Chain
};

/** True when `address` is an allowed swap router / approval spender on `chainId`. */
export function isAllowedSwapContract(chainId: number | null | undefined, address: string | null | undefined): boolean {
  if (chainId == null || !address) return false;
  return (SWAP_CONTRACTS[chainId] ?? []).includes(address.toLowerCase());
}

/** Refuses a quote whose router or approval spender isn't pinned for the chain. */
export function assertSwapContracts(chainId: number | null, router: string | null, spender: string | null) {
  if (!router || !isAllowedSwapContract(chainId, router))
    throw unprocessable(ErrorCode.SWAP_ROUTE_REFUSED, "This swap route uses a contract PAYZEN doesn't recognise, so it was refused.");
  if (spender && !isAllowedSwapContract(chainId, spender))
    throw unprocessable(ErrorCode.SWAP_ROUTE_REFUSED, "This swap asks to approve a contract PAYZEN doesn't recognise, so it was refused.");
}
