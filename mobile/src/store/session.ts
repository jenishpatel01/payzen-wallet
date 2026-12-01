import { create } from "zustand";
import type { Holding, TxItem } from "@/data/types";
import type { PreparedTransfer } from "@/lib/api/types";

/** Backend account session (memory only; the session cookie lives in the OS cookie store). */
interface SessionState {
  status: "unknown" | "signed-in" | "signed-out";
  email: string | null;
  setSignedIn: (email: string) => void;
  setSignedOut: () => void;
}
export const useSession = create<SessionState>()((set) => ({
  status: "unknown",
  email: null,
  setSignedIn: (email) => set({ status: "signed-in", email }),
  setSignedOut: () => set({ status: "signed-out", email: null }),
}));

/**
 * Onboarding draft. The recovery phrase lives here ONLY between generation
 * and the moment it's written to the secure store, then it is wiped.
 * Never persisted, never logged.
 */
interface OnboardingState {
  walletName: string;
  words: string[] | null;
  imported: boolean;
  setName: (n: string) => void;
  setWords: (w: string[] | null, imported?: boolean) => void;
  wipe: () => void;
}
export const useOnboarding = create<OnboardingState>()((set) => ({
  walletName: "Main Wallet",
  words: null,
  imported: false,
  setName: (walletName) => set({ walletName }),
  setWords: (words, imported = false) => set({ words, imported }),
  wipe: () => set({ words: null, imported: false }),
}));

/** Send flow draft shared by the step screens. */
interface SendState {
  holding: Holding | null;
  to: string;
  toLabel: string | null;
  amount: string;
  speed: "slow" | "standard" | "fast";
  prepared: PreparedTransfer | null;
  /** Reused for retries of the same submission */
  idempotencyKey: string | null;
  submitted: TxItem | null;
  patch: (p: Partial<Omit<SendState, "patch" | "reset">>) => void;
  reset: (p?: Partial<Omit<SendState, "patch" | "reset">>) => void;
}
const sendDefaults = { holding: null, to: "", toLabel: null, amount: "", speed: "standard" as const, prepared: null, idempotencyKey: null, submitted: null };
export const useSend = create<SendState>()((set) => ({
  ...sendDefaults,
  patch: (p) => set(p),
  reset: (p) => set({ ...sendDefaults, ...p }),
}));
