"use client";

import { create } from "zustand";

/**
 * Onboarding state: memory only, never persisted.
 *
 * The recovery phrase generated here is a DEMO phrase (not BIP-39, not a real
 * wallet). It lives in memory for the backup/verify steps and is wiped as
 * soon as verification succeeds. A production build would generate the phrase
 * inside a secure enclave / native keystore and never expose it to JS storage.
 */

const DEMO_WORDS = [
  "anchor", "amber", "orbit", "velvet", "harbor", "canyon", "lantern", "meadow", "falcon", "ember", "glacier", "pepper",
  "quartz", "ripple", "saddle", "timber", "voyage", "willow", "zenith", "basil", "copper", "dune", "echo", "fern",
  "granite", "hollow", "island", "jasmine", "kernel", "lunar", "marble", "nectar", "olive", "prairie", "quiver", "raven",
  "summit", "tundra", "umber", "vivid", "wander", "yonder", "atlas", "breeze", "cedar", "delta", "ember", "forest",
  "garnet", "horizon", "ivory", "juniper", "kelp", "lagoon", "mosaic", "nimbus", "onyx", "pebble", "quill", "river",
  "sierra", "thistle", "unity", "valley", "walnut", "yarrow", "zephyr", "aurora", "birch", "cobalt", "drift", "elm",
];

export function generateDemoPhrase(length = 12) {
  // Sample without replacement so every word in the phrase is distinct.
  const pool = [...new Set(DEMO_WORDS)];
  const out: string[] = [];
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < length; i++) out.push(pool.splice(bytes[i] % pool.length, 1)[0]);
  return out;
}

export const DEMO_WORDLIST = [...new Set(DEMO_WORDS)];

interface OnboardingState {
  phrase: string[] | null;
  /** Live mode: true when the phrase came from Import (no backup quiz needed) */
  imported: boolean;
  walletName: string;
  pinSet: boolean;
  biometrics: boolean | null;
  setPhrase: (p: string[] | null) => void;
  setImported: (v: boolean) => void;
  setWalletName: (n: string) => void;
  setPinSet: (v: boolean) => void;
  setBiometrics: (v: boolean) => void;
  wipePhrase: () => void;
  reset: () => void;
}

export const useOnboarding = create<OnboardingState>()((set) => ({
  phrase: null,
  imported: false,
  walletName: "My PAYZEN Wallet",
  pinSet: false,
  biometrics: null,
  setPhrase: (phrase) => set({ phrase }),
  setImported: (imported) => set({ imported }),
  setWalletName: (walletName) => set({ walletName }),
  setPinSet: (pinSet) => set({ pinSet }),
  setBiometrics: (biometrics) => set({ biometrics }),
  wipePhrase: () => set({ phrase: null }),
  reset: () => set({ phrase: null, imported: false, walletName: "My PAYZEN Wallet", pinSet: false, biometrics: null }),
}));
