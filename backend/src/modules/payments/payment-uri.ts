import { getAddress } from "viem";
import { fromBaseUnits } from "../../common/amounts.js";
import type { BlockchainNetwork, SupportedAsset } from "../../generated/prisma/client.js";

/**
 * Standard payment URIs for QR codes.
 * - EVM: EIP-681 (`ethereum:<to>@<chainId>?value=` or `ethereum:<token>@<chainId>/transfer?address=&uint256=`)
 * - Solana: Solana Pay transfer request (`solana:<to>?amount=&spl-token=&label=&message=`)
 * - TRON: no ratified payment-URI standard exists and TRON wallets scan plain
 *   base58 addresses, so the QR payload is the address itself (amount and token
 *   are shown beside the QR instead).
 * Wallet support for EIP-681 varies; the plain address is always returned alongside.
 */
export function paymentUri(network: BlockchainNetwork, asset: SupportedAsset, to: string, amountBase: bigint | null, opts: { label?: string; message?: string } = {}) {
  if (network.family === "EVM") {
    const dest = getAddress(to);
    if (asset.kind === "NATIVE") return `ethereum:${dest}@${network.chainId}${amountBase !== null ? `?value=${amountBase}` : ""}`;
    const params = new URLSearchParams({ address: dest });
    if (amountBase !== null) params.set("uint256", amountBase.toString());
    return `ethereum:${getAddress(asset.contractAddress!)}@${network.chainId}/transfer?${params}`;
  }
  if (network.family === "TRON") return to;
  if (network.family !== "SOLANA") throw new Error(`No payment URI format for ${network.family}`);
  const params = new URLSearchParams();
  if (amountBase !== null) params.set("amount", fromBaseUnits(amountBase, asset.decimals));
  if (asset.kind === "SPL" && asset.contractAddress) params.set("spl-token", asset.contractAddress);
  if (opts.label) params.set("label", opts.label.slice(0, 60));
  if (opts.message) params.set("message", opts.message.slice(0, 140));
  const q = params.toString();
  return `solana:${to}${q ? `?${q}` : ""}`;
}
