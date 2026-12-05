"use client";

import { useSyncExternalStore } from "react";
import { useReducedMotion } from "framer-motion";

const subscribe = () => () => {};

/** false during SSR and hydration, true afterwards. Avoids hydration mismatches. */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/**
 * Reduced-motion preference that is always `false` for the server render and
 * the hydration pass, so markup matches, and the real value afterwards.
 */
export function useSafeReducedMotion() {
  const reduced = useReducedMotion();
  const hydrated = useHydrated();
  return hydrated && !!reduced;
}
