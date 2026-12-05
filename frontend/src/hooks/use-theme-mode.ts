"use client";

import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  // The theme toggler flips the `dark` class on <html>; follow it live.
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

/**
 * Whether the dark theme is active. `null` during SSR and hydration (the server
 * can't know), then the real value, updated whenever the theme is toggled.
 * For canvas drawing, where colours can't come from CSS variables.
 */
export function useIsDark(): boolean | null {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.classList.contains("dark"),
    () => null,
  );
}
