import { fromBaseUnits } from "../../common/amounts.js";
import type { BlockchainNetwork, SupportedAsset, Transaction, TransactionEvent } from "../../generated/prisma/client.js";
import { displayAddress } from "../wallets/wallets.service.js";

export type TxWithRelations = Transaction & {
  network: BlockchainNetwork;
  events?: TransactionEvent[];
};

/**
 * API shape for a transaction. Status values map to the frontend's
 * "pending" | "confirmed" | "failed": SUBMITTED/PENDING → pending, DROPPED → failed.
 */
export function presentTx(tx: TxWithRelations, asset: SupportedAsset | null, native: SupportedAsset | null) {
  const decimals = asset?.decimals ?? tx.network.nativeDecimals;
  const family = tx.network.family;
  const amountBase = BigInt(tx.amountBase.toFixed());
  return {
    id: tx.id,
    hash: tx.hash,
    explorerUrl: tx.network.explorerTxUrl ? tx.network.explorerTxUrl.replace("{hash}", tx.hash) : null,
    direction: tx.direction.toLowerCase(),
    status: tx.status.toLowerCase(),
    uiStatus: tx.status === "CONFIRMED" ? "confirmed" : tx.status === "FAILED" || tx.status === "DROPPED" ? "failed" : "pending",
    networkId: tx.networkId,
    networkName: tx.network.name,
    isTestnet: tx.network.isTestnet,
    accountId: tx.accountId,
    asset: asset ? { id: asset.id, symbol: asset.symbol, decimals: asset.decimals } : { id: null, symbol: tx.network.nativeSymbol, decimals },
    from: safeDisplay(family, tx.fromAddress),
    to: safeDisplay(family, tx.toAddress),
    amount: { base: amountBase.toString(), formatted: fromBaseUnits(amountBase, decimals) },
    fee:
      tx.feeBase !== null
        ? { base: tx.feeBase.toFixed(), formatted: fromBaseUnits(BigInt(tx.feeBase.toFixed()), native?.decimals ?? tx.network.nativeDecimals), symbol: tx.network.nativeSymbol }
        : null,
    confirmations: tx.confirmations,
    requiredConfirmations: tx.network.requiredConfirmations,
    blockNumber: tx.blockNumber?.toString() ?? null,
    intentVerified: tx.intentVerified,
    failure: tx.failureCode ? { code: tx.failureCode, reason: tx.failureReason } : null,
    note: tx.note,
    category: tx.category,
    paymentRequestId: tx.paymentRequestId,
    submittedAt: tx.submittedAt,
    confirmedAt: tx.confirmedAt,
    events: tx.events?.map((e) => ({ type: e.type, data: e.data, at: e.createdAt })),
  };
}

function safeDisplay(family: BlockchainNetwork["family"], address: string) {
  try {
    return displayAddress(family, address);
  } catch {
    return address;
  }
}
