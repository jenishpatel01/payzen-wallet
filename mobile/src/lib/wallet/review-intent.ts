import { toBaseUnits } from "./chains/bytes";
import { IntentMismatchError, mismatch, type TransferIntent } from "./chains/intent";
import type { AssetDto, Network, PreparedTransfer } from "@/lib/api/types";

/**
 * Builds the intent the phone signs against from what the user entered and
 * what the review screen shows, and refuses when the server's review differs
 * from the user's own input (recipient they typed, amount they typed).
 *
 * Token metadata (contract, decimals) comes from PAYZEN's token registry,
 * which the backend validates against the chain.
 */
export function buildTransferIntent(input: {
  prepared: PreparedTransfer;
  /** What the user entered: an address, or "@username" (then the reviewed, resolved address is used). */
  typedTo: string;
  typedAmount: string;
  asset: AssetDto;
  network: Network;
}): TransferIntent {
  const { prepared: p, asset, network } = input;
  const family = p.unsignedTransaction.family;
  mismatch(family === "evm" || family === "solana" || family === "tron", "unsupported network family");
  mismatch(network.family === family, "it's for a different kind of network");
  mismatch(asset.id === p.review.asset.id && asset.networkId === network.id && p.review.network.id === network.id, "the asset or network differs");

  const same = (a: string, b: string) => (family === "evm" ? a.trim().toLowerCase() === b.trim().toLowerCase() : a.trim() === b.trim());
  const typed = input.typedTo.trim();
  // Addresses the user typed or scanned must be exactly what's reviewed and signed.
  if (typed && !typed.startsWith("@")) mismatch(same(typed, p.review.to), "the recipient differs from the one you entered");

  let amountBase: bigint;
  try {
    amountBase = toBaseUnits(input.typedAmount, asset.decimals);
  } catch {
    throw new IntentMismatchError("the amount isn't valid for this asset");
  }
  mismatch(BigInt(p.review.amount.base) === amountBase, "the amount differs from the one you entered");

  const chosen = p.review.fee.options.find((o) => o.speed === p.review.fee.chosen) ?? p.review.fee.options[0];
  let maxFeeBase: bigint | null = null;
  if (chosen) {
    try {
      maxFeeBase = toBaseUnits(chosen.max, network.nativeDecimals);
    } catch {
      maxFeeBase = null;
    }
  }

  const token = asset.kind === "native" ? null : asset.contractAddress ? { contract: asset.contractAddress, decimals: asset.decimals } : null;
  mismatch(asset.kind === "native" || token !== null, "the token has no contract address");
  return { family, from: p.review.from, to: p.review.to, amountBase, token, chainId: family === "evm" ? network.chainId : null, maxFeeBase };
}
