"use client";

import { useMemo } from "react";
import { usePrefs } from "@/lib/store/prefs";
import { useWallet } from "@/lib/store/wallet";
import { portfolioSummary } from "@/lib/portfolio";

/** Wallets, holdings and transactions filtered by the wallet + network selectors. */
export function usePortfolio() {
  const wallets = useWallet((s) => s.wallets);
  const transactions = useWallet((s) => s.transactions);
  const activeWalletId = usePrefs((s) => s.activeWalletId);
  const activeNetwork = usePrefs((s) => s.activeNetwork);
  const hideDust = usePrefs((s) => s.hideDust);

  return useMemo(() => {
    const scopedWallets = (activeWalletId === "all" ? wallets : wallets.filter((w) => w.id === activeWalletId)).map((w) => ({
      ...w,
      holdings: w.holdings.filter((h) => activeNetwork === "all" || h.network === activeNetwork),
    }));
    const walletIds = new Set(scopedWallets.map((w) => w.id));
    const txs = transactions.filter((t) => walletIds.has(t.walletId) && (activeNetwork === "all" || t.network === activeNetwork));
    const summary = portfolioSummary(scopedWallets);
    const rows = hideDust ? summary.rows.filter((r) => r.valueUsd >= 1) : summary.rows;
    return { wallets: scopedWallets, allWallets: wallets, transactions: txs, summary: { ...summary, rows }, activeWalletId, activeNetwork };
  }, [wallets, transactions, activeWalletId, activeNetwork, hideDust]);
}
