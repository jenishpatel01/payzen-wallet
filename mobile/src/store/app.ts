import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { prefsStorage } from "@/lib/storage";
import type { FiatCurrency as Currency } from "@/lib/currencies";

export type DataMode = "none" | "preview" | "live";
export type Appearance = "dark" | "system" | "light";
export type { FiatCurrency as Currency } from "@/lib/currencies";

interface AppState {
  hydrated: boolean;
  /** none = not onboarded · preview = labelled sample data, cannot sign · live = PAYZEN backend + on-device wallet */
  mode: DataMode;
  introSeen: boolean;
  appearance: Appearance;
  privacy: boolean;
  currency: Currency;
  haptics: boolean;
  biometricLock: boolean;
  safeMode: boolean;
  hideSmall: boolean;
  /** Live mode: the backend wallet id whose keys live on this device */
  activeWalletId: string | null;
  favorites: string[];
  hiddenAssets: string[];
  setMode: (m: DataMode) => void;
  setIntroSeen: () => void;
  setAppearance: (a: Appearance) => void;
  togglePrivacy: () => void;
  setCurrency: (c: Currency) => void;
  set: (patch: Partial<Pick<AppState, "haptics" | "biometricLock" | "safeMode" | "hideSmall" | "activeWalletId">>) => void;
  toggleFavorite: (key: string) => void;
  toggleHidden: (key: string) => void;
  reset: () => void;
}

const defaults = {
  mode: "none" as DataMode,
  introSeen: false,
  appearance: "dark" as Appearance,
  privacy: false,
  currency: "USD" as Currency,
  haptics: true,
  biometricLock: false,
  safeMode: false,
  hideSmall: false,
  activeWalletId: null,
  favorites: [] as string[],
  hiddenAssets: [] as string[],
};

const toggle = (list: string[], key: string) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);

export const useApp = create<AppState>()(
  persist(
    (set) => ({
      hydrated: false,
      ...defaults,
      setMode: (mode) => set({ mode }),
      setIntroSeen: () => set({ introSeen: true }),
      setAppearance: (appearance) => set({ appearance }),
      togglePrivacy: () => set((s) => ({ privacy: !s.privacy })),
      setCurrency: (currency) => set({ currency }),
      set: (patch) => set(patch),
      toggleFavorite: (key) => set((s) => ({ favorites: toggle(s.favorites, key) })),
      toggleHidden: (key) => set((s) => ({ hiddenAssets: toggle(s.hiddenAssets, key) })),
      reset: () => set({ ...defaults, introSeen: true }),
    }),
    {
      name: "pz.prefs",
      version: 1,
      storage: createJSONStorage(() => prefsStorage),
      partialize: ({ hydrated: _h, ...rest }) => Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v !== "function")),
      onRehydrateStorage: () => () => useApp.setState({ hydrated: true }),
    },
  ),
);
