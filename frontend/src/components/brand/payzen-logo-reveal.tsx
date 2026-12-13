"use client";

import { useEffect, useId, useRef } from "react";
import { useReducedMotionConfig } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * PayzenLogoReveal
 * ----------------
 * React/TypeScript port of the supplied PAYZEN launch reveal
 * (`payzen_logo_reveal_code.txt`). Geometry, path data, dash lengths,
 * timing and colours are copied verbatim from the source:
 *
 *  1. Two 20px lines enter from opposite sides (white from the left,
 *     emerald from the right) and coil into ±45° rounded loops.
 *  2. The clipped "overpass" copy of the white loop fades in on the top and
 *     bottom crossings, producing the over-under weave.
 *  3. The PAYZEN wordmark and WALLET sub-line rise in.
 *  4. Two 60-unit particles then circle the loops in opposite directions.
 *
 * Differences from the standalone demo (intentional):
 *  - No Tailwind CDN, body styles or demo controls (replay/theme/auto-loop).
 *  - IDs are generated per instance so multiple logos can share a page.
 *  - The particle loop pauses when off-screen or when the tab is hidden, and
 *    is skipped entirely for reduced-motion users (final frame is shown).
 */

const LINE_LEN = 502.63;
const LOOP_LEN = 354.19;
const REVEAL_DUR = 2.45;
const PARTICLE_SPEED = 160; // svg units per second, from the source

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

const THEMES = {
  dark: { primary: "#F5F7F6", accent: "#00C987", particle: "#FFFFFF", title: "#F5F7F6", sub: "#A6B0AC" },
  light: { primary: "#101313", accent: "#00C987", particle: "#101313", title: "#101313", sub: "#58635F" },
  // Follows the page theme (ink / muted-ink variables)
  auto: { primary: "var(--color-ink)", accent: "#00C987", particle: "var(--color-ink)", title: "var(--color-ink)", sub: "var(--color-ink-muted)" },
} as const;

export interface PayzenLogoRevealProps {
  theme?: keyof typeof THEMES;
  /** Show the PAYZEN / WALLET wordmark below the mark. Default true. */
  wordmark?: boolean;
  /** Run the continuous particle loop after the reveal. Default true. */
  particles?: boolean;
  /** Skip the reveal and render the finished logo (particles may still loop). */
  skipReveal?: boolean;
  /** Change this value to replay the reveal. */
  replayKey?: number | string;
  /** Called once the reveal sequence has finished. */
  onComplete?: () => void;
  className?: string;
  /** Classes for the SVG element (controls rendered size). */
  markClassName?: string;
  wordmarkClassName?: string;
}

export function PayzenLogoReveal({
  theme = "dark",
  wordmark = true,
  particles = true,
  skipReveal = false,
  replayKey,
  onComplete,
  className,
  markClassName,
  wordmarkClassName,
}: PayzenLogoRevealProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const ids = { clip: `pz-weave-${uid}`, loop: `pz-loop-${uid}` };
  const colors = THEMES[theme];
  const reduced = useReducedMotionConfig();

  const rootRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<SVGPathElement>(null);
  const rightRef = useRef<SVGPathElement>(null);
  const weaveRef = useRef<SVGGElement>(null);
  const particlesRef = useRef<SVGGElement>(null);
  const underRef = useRef<SVGUseElement>(null);
  const overRef = useRef<SVGUseElement>(null);
  const emeraldRef = useRef<SVGUseElement>(null);
  const wordRef = useRef<HTMLDivElement>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    const left = leftRef.current;
    const right = rightRef.current;
    const weave = weaveRef.current;
    const group = particlesRef.current;
    const under = underRef.current;
    const over = overRef.current;
    const emerald = emeraldRef.current;
    const word = wordRef.current;
    const root = rootRef.current;
    if (!left || !right || !weave || !group || !under || !over || !emerald || !root) return;

    const instant = skipReveal || !!reduced;
    let raf = 0;
    let start: number | null = null;
    let completed = false;
    let visible = true;
    let pausedAt: number | null = null;

    const setReveal = (t: number) => {
      const eased = easeOutCubic(t);
      const offset = LOOP_LEN - (LOOP_LEN + LINE_LEN) * eased;
      left.setAttribute("stroke-dashoffset", offset.toFixed(2));
      right.setAttribute("stroke-dashoffset", offset.toFixed(2));
      const weaveOpacity = t < 0.72 ? 0 : Math.min((t - 0.72) / 0.22, 1);
      weave.setAttribute("opacity", weaveOpacity.toFixed(3));
      if (word) {
        const wm = t < 0.65 ? 0 : Math.min((t - 0.65) / 0.35, 1);
        word.style.opacity = wm.toFixed(3);
        word.style.transform = `translateY(${((1 - wm) * 12).toFixed(1)}px)`;
      }
    };

    const setParticles = (post: number) => {
      const alpha = Math.min(post / 0.45, 1);
      group.setAttribute("opacity", alpha.toFixed(3));
      over.setAttribute("opacity", alpha.toFixed(3));
      const flow = (post * PARTICLE_SPEED) % LOOP_LEN;
      emerald.setAttribute("stroke-dashoffset", flow.toFixed(2));
      under.setAttribute("stroke-dashoffset", (-flow).toFixed(2));
      over.setAttribute("stroke-dashoffset", (-flow).toFixed(2));
    };

    const finish = () => {
      if (completed) return;
      completed = true;
      onCompleteRef.current?.();
    };

    // Reduced motion: show the final frame once, never animate.
    if (reduced) {
      setReveal(1);
      if (particles) {
        group.setAttribute("opacity", "1");
        over.setAttribute("opacity", "1");
      }
      finish();
      return;
    }

    const offsetSeconds = instant ? REVEAL_DUR : 0;

    const tick = (ts: number) => {
      if (start === null) start = ts;
      const elapsed = (ts - start) / 1000 + offsetSeconds;
      setReveal(Math.min(elapsed / REVEAL_DUR, 1));
      if (elapsed >= REVEAL_DUR) {
        finish();
        if (!particles) {
          raf = 0;
          return;
        }
        setParticles(elapsed - REVEAL_DUR + (instant ? 0.45 : 0));
      }
      raf = visible && !document.hidden ? requestAnimationFrame(tick) : 0;
    };

    const resume = () => {
      if (raf || (completed && !particles)) return;
      if (pausedAt !== null && start !== null) start += performance.now() - pausedAt;
      pausedAt = null;
      raf = requestAnimationFrame(tick);
    };
    const pause = () => {
      if (!raf) return;
      cancelAnimationFrame(raf);
      raf = 0;
      pausedAt = performance.now();
    };

    const io = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      if (visible && !document.hidden) resume();
      else pause();
    });
    io.observe(root);
    const onVis = () => (document.hidden ? pause() : visible && resume());
    document.addEventListener("visibilitychange", onVis);

    setReveal(instant ? 1 : 0);
    raf = requestAnimationFrame(tick);

    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [replayKey, skipReveal, particles, reduced]);

  return (
    <div ref={rootRef} className={cn("flex flex-col items-center justify-center gap-6", className)}>
      <svg
        viewBox="-160 0 560 240"
        className={cn("h-52 w-full max-w-[540px] overflow-visible sm:h-60", markClassName)}
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="PAYZEN Wallet"
      >
        <defs>
          <clipPath id={ids.clip}>
            <polygon points="0,0 240,0 120,120" />
            <polygon points="0,240 240,240 120,120" />
          </clipPath>
          <rect id={ids.loop} x="52" y="84" width="136" height="72" rx="36" ry="36" />
        </defs>

        {/* Phase 1: left incoming straight line coiling into +45° loop */}
        <path
          ref={leftRef}
          d="M -405.26 61.37 L 97.37 61.37 A 36 36 0 0 1 122.83 71.92 L 168.08 117.17 A 36 36 0 0 1 117.17 168.08 L 71.92 122.83 A 36 36 0 0 1 97.37 61.37"
          fill="none"
          stroke={colors.primary}
          strokeWidth="20"
          strokeLinecap="round"
          strokeDasharray="354.19 1000"
          strokeDashoffset="354.19"
        />

        {/* Phase 1: right incoming straight emerald line coiling into -45° loop */}
        <path
          ref={rightRef}
          d="M 600 178.63 L 97.37 178.63 A 36 36 0 0 1 71.91 117.17 L 117.17 71.91 A 36 36 0 0 1 168.09 122.83 L 122.83 168.09 A 36 36 0 0 1 97.37 178.63"
          fill="none"
          stroke={colors.accent}
          strokeWidth="20"
          strokeLinecap="round"
          strokeDasharray="354.19 1000"
          strokeDashoffset="354.19"
        />

        {/* Phase 2: post-reveal particles (under at the left/right crossings) */}
        <g ref={particlesRef} opacity="0">
          <g transform="rotate(45 120 120)">
            <use
              ref={underRef}
              href={`#${ids.loop}`}
              fill="none"
              stroke={colors.accent}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray="60 294.19"
              strokeDashoffset="0"
            />
          </g>
          <g transform="rotate(-45 120 120)">
            <use
              ref={emeraldRef}
              href={`#${ids.loop}`}
              fill="none"
              stroke={colors.particle}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray="60 294.19"
              strokeDashoffset="0"
            />
          </g>
        </g>

        {/* Overpass weave + overpass particle (top/bottom crossings) */}
        <g ref={weaveRef} clipPath={`url(#${ids.clip})`} opacity="0">
          <g transform="rotate(45 120 120)">
            <use href={`#${ids.loop}`} fill="none" stroke={colors.primary} strokeWidth="20" />
            <use
              ref={overRef}
              href={`#${ids.loop}`}
              fill="none"
              stroke={colors.accent}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray="60 294.19"
              strokeDashoffset="0"
              opacity="0"
            />
          </g>
        </g>
      </svg>

      {wordmark && (
        <div ref={wordRef} className={cn("text-center", wordmarkClassName)} style={{ opacity: 0 }}>
          <div className="font-display text-3xl font-bold tracking-[0.12em] sm:text-4xl" style={{ color: colors.title }}>
            PAYZEN
          </div>
          <div className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.46em] sm:text-xs" style={{ color: colors.sub }}>
            WALLET
          </div>
        </div>
      )}
    </div>
  );
}

export default PayzenLogoReveal;
