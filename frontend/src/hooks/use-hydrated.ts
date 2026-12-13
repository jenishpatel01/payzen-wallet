"use client";

import { useSyncExternalStore } from "react";
import { useReducedMotionConfig } from "framer-motion";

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
 *
 * Follows the nearest <MotionConfig reducedMotion>, which the app sets from the
 * Motion preference, so "Reduced" and "Full" win over the OS setting.
 */
export function useSafeReducedMotion() {
  const reduced = useReducedMotionConfig();
  const hydrated = useHydrated();
  return hydrated && !!reduced;
}
