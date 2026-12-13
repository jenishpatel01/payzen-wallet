"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { FiatCurrency, NetworkId } from "@/lib/types";
import type { TradeCurrency } from "@/lib/market/types";
import { PREFS_KEY } from "@/lib/intro";

export type MotionPreference = "system" | "reduced" | "full";

export interface NotificationPrefs {
  transactions: boolean;
  security: boolean;
  payments: boolean;
  market: boolean;
  productNews: boolean;
}

interface PrefsState {
  /** Privacy Mode: hides balances, asset values and amounts in public-facing views */
  privacyMode: boolean;
  currency: FiatCurrency;
  /** "all" shows every network */
  activeNetwork: NetworkId | "all";
  /** "all" aggregates every wallet */
  activeWalletId: string | "all";
  safeMode: boolean;
  motion: MotionPreference;
  /** Hide tiny "dust" balances under $1 */
  hideDust: boolean;
  /** Ask the Copilot to explain every transaction before review */
  copilotAutoExplain: boolean;
  notifications: NotificationPrefs;
  defaultNetwork: NetworkId;
  testnets: boolean;
  /** Display currency for Markets, Buy and Sell (INR first, USD second) */
  tradeCurrency: TradeCurrency;
  /** Favourite market assets (CoinGecko ids). Not sensitive, safe to persist. */
  favoriteCoins: string[];
  /** Hide assets with a zero balance in the by-network wallet view */
  hideZeroBalances: boolean;
  setPrivacyMode: (v: boolean) => void;
  togglePrivacy: () => void;
  setCurrency: (c: FiatCurrency) => void;
  setActiveNetwork: (n: NetworkId | "all") => void;
  setActiveWallet: (id: string | "all") => void;
  setSafeMode: (v: boolean) => void;
  setMotion: (m: MotionPreference) => void;
  setHideDust: (v: boolean) => void;
  setCopilotAutoExplain: (v: boolean) => void;
  setNotification: (key: keyof NotificationPrefs, v: boolean) => void;
  setDefaultNetwork: (n: NetworkId) => void;
  setTestnets: (v: boolean) => void;
  setTradeCurrency: (c: TradeCurrency) => void;
  toggleFavoriteCoin: (id: string) => void;
  setHideZeroBalances: (v: boolean) => void;
}

export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      privacyMode: false,
      currency: "USD",
      activeNetwork: "all",
      activeWalletId: "all",
      safeMode: false,
      motion: "system",
      hideDust: false,
      copilotAutoExplain: true,
      notifications: { transactions: true, security: true, payments: true, market: false, productNews: false },
      defaultNetwork: "base",
      testnets: false,
      tradeCurrency: "INR",
      favoriteCoins: ["bitcoin", "ethereum", "solana"],
      hideZeroBalances: true,
      setPrivacyMode: (privacyMode) => set({ privacyMode }),
      togglePrivacy: () => set((s) => ({ privacyMode: !s.privacyMode })),
      setCurrency: (currency) => set({ currency }),
      setActiveNetwork: (activeNetwork) => set({ activeNetwork }),
      setActiveWallet: (activeWalletId) => set({ activeWalletId }),
      setSafeMode: (safeMode) => set({ safeMode }),
      setMotion: (motion) => set({ motion }),
      setHideDust: (hideDust) => set({ hideDust }),
      setCopilotAutoExplain: (copilotAutoExplain) => set({ copilotAutoExplain }),
      setNotification: (key, v) => set((s) => ({ notifications: { ...s.notifications, [key]: v } })),
      setDefaultNetwork: (defaultNetwork) => set({ defaultNetwork }),
      setTestnets: (testnets) => set({ testnets }),
      setTradeCurrency: (tradeCurrency) => set({ tradeCurrency }),
      toggleFavoriteCoin: (id) =>
        set((s) => ({ favoriteCoins: s.favoriteCoins.includes(id) ? s.favoriteCoins.filter((f) => f !== id) : [...s.favoriteCoins, id] })),
      setHideZeroBalances: (hideZeroBalances) => set({ hideZeroBalances }),
    }),
    {
      name: PREFS_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      // Rehydrated manually after mount (see <Providers />) so the first client
      // render matches the server render and never causes a hydration mismatch.
      skipHydration: true,
    },
  ),
);
