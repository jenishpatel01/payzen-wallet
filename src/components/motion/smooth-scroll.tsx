"use client";

import { useEffect } from "react";
import { cancelFrame, frame } from "framer-motion";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { usePrefs } from "@/lib/store/prefs";

/**
 * Site-wide inertial scrolling (Lenis). It scrolls the real window, so framer-motion's useScroll,
 * sticky sections and the hero's scroll-driven portal keep working unchanged. Lenis is driven by
 * framer's frame loop so scroll position and scroll-linked animations update in the same tick.
 *
 * Off for reduced motion and on touch devices (native momentum scrolling is already smooth there).
 * Modals and any element marked data-lenis-prevent keep their own native scrolling.
 */
export function SmoothScroll() {
  const motion = usePrefs((s) => s.motion);

  useEffect(() => {
    const systemReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (motion === "reduced" || (motion !== "full" && systemReduced)) return;

    const lenis = new Lenis({
      autoRaf: false,
      lerp: 0.085,
      wheelMultiplier: 0.95,
      smoothWheel: true,
      anchors: true,
      allowNestedScroll: true,
      prevent: (node) => !!node.closest('[role="dialog"], [data-lenis-prevent]'),
    });

    const update = ({ timestamp }: { timestamp: number }) => lenis.raf(timestamp);
    frame.update(update, true);

    return () => {
      cancelFrame(update);
      lenis.destroy();
    };
  }, [motion]);

  return null;
}
