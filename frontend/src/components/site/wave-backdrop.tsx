"use client";

import { useEffect, useRef } from "react";
import { usePrefs } from "@/lib/store/prefs";
import { cn } from "@/lib/utils";

/**
 * The flowing silk behind the closing card and footer: the template's own 12-second seamless loop
 * (white at the top, melting into black at the bottom), played muted and inline. It is re-encoded
 * to 1080p (about 400 KB). Plays only while on screen, and stays on its poster frame when the user
 * prefers reduced motion.
 */
export function WaveBackdrop({ className }: { className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const motionPref = usePrefs((s) => s.motion);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    // This is a slow, silent ambient loop, so only the in-app Motion = "Reduced" setting stops it
    // (the OS-level flag is ignored here: with Windows animations off it would never play).
    if (motionPref === "reduced") {
      video.pause();
      return;
    }
    let visible = false;
    const tryPlay = () => {
      if (visible && video.paused) void video.play().catch(() => {});
    };
    const io = new IntersectionObserver(
      ([e]) => {
        visible = e.isIntersecting;
        if (visible) tryPlay();
        else video.pause();
      },
      { rootMargin: "200px" },
    );
    io.observe(video);
    // Some browsers (power saver, blocked autoplay, tab switches) leave a visible video paused:
    // nudge it again on the next scroll / touch / click, when the tab returns, and if it stalls.
    const nudge = () => tryPlay();
    const events = ["scroll", "pointerdown", "touchstart", "keydown"] as const;
    events.forEach((n) => window.addEventListener(n, nudge, { passive: true }));
    document.addEventListener("visibilitychange", nudge);
    video.addEventListener("pause", nudge);
    video.addEventListener("canplay", nudge);
    return () => {
      io.disconnect();
      events.forEach((n) => window.removeEventListener(n, nudge));
      document.removeEventListener("visibilitychange", nudge);
      video.removeEventListener("pause", nudge);
      video.removeEventListener("canplay", nudge);
    };
  }, [motionPref]);

  return (
    <video
      ref={ref}
      aria-hidden
      tabIndex={-1}
      autoPlay
      muted
      loop
      playsInline
      preload="auto"
      poster="/media/footer-waves-poster.jpg"
      className={cn("pointer-events-none absolute inset-0 h-full w-full object-cover dark:brightness-[0.4]", className)}
    >
      <source src="/media/footer-waves.mp4" type="video/mp4" />
    </video>
  );
}
