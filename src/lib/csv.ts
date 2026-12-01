import type { Transaction } from "@/lib/types";
import { getNetwork } from "@/lib/data/catalog";

const esc = (v: string | number | undefined) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Transaction export (activity report). Runs entirely in the browser. */
export function transactionsToCsv(txs: Transaction[]) {
  const header = ["Date", "Type", "Status", "Network", "Asset", "Amount", "Received asset", "Received amount", "Counterparty", "Label", "USD value", "Fee USD", "Note", "Category", "Hash"];
  const rows = txs.map((t) => [
    t.timestamp,
    t.direction,
    t.status,
    getNetwork(t.network).name,
    t.symbol,
    t.amount,
    t.toSymbol,
    t.toAmount,
    t.counterparty,
    t.counterpartyLabel,
    t.usdValue.toFixed(2),
    t.feeUsd.toFixed(4),
    t.note,
    t.category,
    t.hash,
  ]);
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
}

export function downloadText(filename: string, text: string, type = "text/csv") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
