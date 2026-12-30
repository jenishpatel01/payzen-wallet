"use client";

import { useEffect, type ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { usePrefs } from "@/lib/store/prefs";
import { useProfile } from "@/lib/store/profile";
import { Toaster } from "@/components/ui/toaster";
import { SmoothScroll } from "@/components/motion/smooth-scroll";

export function Providers({ children }: { children: ReactNode }) {
  const motion = usePrefs((s) => s.motion);

  useEffect(() => {
    // Preferences are persisted, but only rehydrated after mount so the first
    // client render matches the server render.
    void usePrefs.persist.rehydrate();
    void useProfile.persist.rehydrate();
  }, []);

  useEffect(() => {
    // CSS animations read the setting from <html data-motion>; see globals.css.
    document.documentElement.dataset.motion = motion;
  }, [motion]);

  return (
    <MotionConfig reducedMotion={motion === "reduced" ? "always" : motion === "full" ? "never" : "user"}>
      <SmoothScroll />
      {children}
      <Toaster />
    </MotionConfig>
  );
}
