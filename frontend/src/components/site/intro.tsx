"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { PayzenLogoReveal } from "@/components/brand/payzen-logo-reveal";
import { useHydrated } from "@/hooks/use-hydrated";
import { INTRO_KEY } from "@/lib/intro";

/**
 * First-visit brand intro for the website.
 * Plays the supplied PAYZEN logo reveal once per browser session, then hands
 * off to the hero (whose entrance animations wait for `ready`).
 * An inline script in <head> sets html[data-intro] before first paint, so
 * returning visitors never see a flash of the overlay.
 */

const IntroContext = createContext<{ ready: boolean }>({ ready: true });

export const useIntro = () => useContext(IntroContext);

export function IntroProvider({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  const [phase, setPhase] = useState<"pending" | "playing" | "done">("pending");

  useEffect(() => {
    if (!hydrated) return;
    const seen = document.documentElement.dataset.intro !== "play";
    // Defer the state change out of the effect body.
    const id = requestAnimationFrame(() => setPhase(seen ? "done" : "playing"));
    return () => cancelAnimationFrame(id);
  }, [hydrated]);

  const finish = useCallback(() => {
    try {
      sessionStorage.setItem(INTRO_KEY, "1");
    } catch {
      /* storage unavailable: the intro simply plays again next time */
    }
    document.documentElement.dataset.intro = "seen";
    setPhase("done");
  }, []);

  return (
    <IntroContext.Provider value={{ ready: phase === "done" }}>
      {children}
      {/* Static cover painted by SSR; hidden by CSS once data-intro="seen". */}
      <div className="pz-intro-cover fixed inset-0 z-[100] bg-canvas" aria-hidden />
      <AnimatePresence>{phase === "playing" && <IntroOverlay onDone={finish} />}</AnimatePresence>
    </IntroContext.Provider>
  );
}

function IntroOverlay({ onDone }: { onDone: () => void }) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(onDone, 900);
    return () => clearTimeout(t);
  }, [revealed, onDone]);

  return (
    <motion.div
      className="fixed inset-0 z-[101] flex flex-col items-center justify-center bg-canvas"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.7, ease: [0.44, 0, 0.56, 1] } }}
      role="dialog"
      aria-label="PAYZEN introduction"
    >
      <motion.div exit={{ scale: 0.92, y: -12, transition: { duration: 0.7, ease: [0.44, 0, 0.56, 1] } }}>
        <PayzenLogoReveal theme="auto" onComplete={() => setRevealed(true)} markClassName="h-44 sm:h-56" />
      </motion.div>
      <RippleButton
        type="button"
        onClick={onDone}
        className="absolute bottom-8 rounded-full px-4 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-ink/5 hover:text-ink"
      >
        Skip intro
      </RippleButton>
    </motion.div>
  );
}
