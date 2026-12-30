"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useMotionTemplate, useMotionValueEvent, useScroll, useSpring, useTransform } from "framer-motion";
import { Sparkle } from "lucide-react";
import { SpeedWarp } from "@/components/ui/speed-warp";
import { Button } from "@/components/ui/button";
import { CoinLogo } from "@/components/ui/token-badge";
import { ScrollVelocityRow } from "@/components/ui/scroll-based-velocity";
import { GlyphMatrix } from "@/components/ui/glyph-matrix";
import { ASSET_LIST, NETWORKS } from "@/lib/data/catalog";
import { FRAMER_EASE, templateSpring } from "@/lib/motion";
import { useSafeReducedMotion } from "@/hooks/use-hydrated";
import { useIsDark } from "@/hooks/use-theme-mode";
import { useIntro } from "./intro";

/** Every coin plus Base (the one network that isn't also a coin), in one list. */
const MARQUEE_ITEMS = [
  ...ASSET_LIST.map((a) => ({ key: a.symbol, name: a.name, ticker: a.symbol, logo: a.logo })),
  { key: "base", name: NETWORKS.base.name, ticker: "BASE", logo: NETWORKS.base.logo },
];

/** The coins shown as logos in the "Explore PAYZEN" button. */
const PILL_COINS = (["ETH", "SOL", "BTC"] as const).map((symbol) => ASSET_LIST.find((a) => a.symbol === symbol)!);

/**
 * Glyph Matrix colours per theme (the canvas needs hex, not CSS variables), taken
 * from the PAYZEN palette: emerald rain with a bright head in dark mode; deep
 * emerald rain with obsidian heads on the pale-grey stage in light mode.
 */
const MATRIX = {
  dark: { color: "#00C987", headColor: "#D6F7E9", backgroundColor: "#000000", opacity: 0.9, fadeRate: 0.07 },
  // Fading toward a light colour leaves faint 8-bit residue, so light mode clears faster (shorter trails).
  light: { color: "#007F55", headColor: "#101313", backgroundColor: "#a3aba8", opacity: 0.95, fadeRate: 0.14 },
} as const;

/**
 * Hero
 * ----
 * Template composition (grey stage, dark centre-piece, iridescent 80px Outfit
 * headline, frosted badge, two pills, logo marquee along the bottom) with the
 * centre-piece reimagined as a PAYZEN portal holding the EasyUI Speed Warp.
 *
 * Scroll: the hero is pinned for a runway; as you scroll, the portal's clip
 * opens to full-bleed and the warp accelerates (you "enter" PAYZEN), then a
 * soft-white wash hands over to section 001.
 */
export function Hero() {
  const runway = useRef<HTMLElement>(null);
  const { ready } = useIntro();
  const reduced = useSafeReducedMotion();
  const [compact, setCompact] = useState(false);
  const [warpDone, setWarpDone] = useState(false);
  const [rainGone, setRainGone] = useState(false);
  const isDark = useIsDark();

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const apply = () => setCompact(mq.matches);
    const id = requestAnimationFrame(apply);
    mq.addEventListener("change", apply);
    return () => {
      cancelAnimationFrame(id);
      mq.removeEventListener("change", apply);
    };
  }, []);

  const { scrollYProgress } = useScroll({ target: runway, offset: ["start start", "end end"] });
  const p = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.6 });

  // Portal clip: rounded squircle → full bleed
  const insetY = useTransform(p, [0, 0.7], compact ? [17, 0] : [12, 0]);
  const insetX = useTransform(p, [0, 0.7], compact ? [4, 0] : [21, 0]);
  const radius = useTransform(p, [0, 0.7], [compact ? 36 : 56, 0]);
  const clipPath = useMotionTemplate`inset(${insetY}% ${insetX}% ${insetY}% ${insetX}% round ${radius}px)`;

  // Warp speed rides the scroll (cruise → hyperspace)
  const warpSpeed = useTransform(p, [0, 0.15, 0.85], [2.2, 6, 74]);

  const contentOpacity = useTransform(p, [0, 0.32], [1, 0]);
  const contentY = useTransform(p, [0, 0.32], [0, -70]);
  const contentScale = useTransform(p, [0, 0.32], [1, 0.94]);
  const marqueeOpacity = useTransform(p, [0, 0.12], [1, 0]);
  const gridOpacity = useTransform(p, [0, 0.22], [1, 0]);
  const exitWash = useTransform(p, [0.8, 0.98], [0, 1]);
  const tagline = useTransform(p, [0.38, 0.55, 0.72, 0.84], [0, 1, 1, 0]);
  const taglineScale = useTransform(p, [0.38, 0.84], [0.9, 1.08]);

  useMotionValueEvent(scrollYProgress, "change", (v) => {
    const done = v > 0.995;
    if (done !== warpDone) setWarpDone(done);
    // The rain is faded out by 22% scroll; stop drawing it once it is invisible.
    const gone = v > 0.25;
    if (gone !== rainGone) setRainGone(gone);
  });

  const enter = (delay: number, distance = 20) =>
    ({
      initial: { opacity: 0.001, y: distance },
      animate: ready ? { opacity: 1, y: 0 } : undefined,
      transition: { ...templateSpring, delay },
    }) as const;

  return (
    <section ref={runway} aria-label="PAYZEN WALLET" className={reduced ? "relative" : "relative h-[260vh]"}>
      <div className="sticky top-0 h-svh min-h-[640px] overflow-hidden pz-hero-bg">
        {/* Background: EasyUI Glyph Matrix (digital rain) in PAYZEN emerald, fading into the page
            colour at the bottom. It sits behind the portal (DOM order), reacts to the cursor in
            the margins either side of it, and fades out as the portal opens. Rendered only after
            hydration so the canvas starts with the correct theme colours. */}
        <motion.div
          aria-hidden
          className="absolute inset-0 [mask-image:linear-gradient(to_bottom,black_0%,black_52%,transparent_92%)]"
          style={reduced ? undefined : { opacity: gridOpacity }}
        >
          {isDark !== null && (
            <GlyphMatrix
              className="absolute inset-0 size-full min-h-0"
              fontSize={17}
              speed={0.9}
              interactive
              paused={reduced || rainGone || !ready}
              {...MATRIX[isDark ? "dark" : "light"]}
            />
          )}
        </motion.div>

        {/* Portal: obsidian space + Speed Warp, revealed through an animated clip */}
        <motion.div
          className="absolute inset-0"
          style={reduced ? { clipPath: compact ? "inset(17% 4% round 36px)" : "inset(12% 21% round 56px)" } : { clipPath }}
          initial={{ opacity: 0.001, y: 40 }}
          animate={ready ? { opacity: 1, y: 0 } : undefined}
          transition={{ duration: 1, ease: FRAMER_EASE, delay: 0.2 }}
        >
          <div className="absolute inset-0 bg-[radial-gradient(90%_70%_at_50%_110%,rgb(0_201_135/0.28),transparent_60%),radial-gradient(70%_60%_at_20%_0%,rgb(245_247_246/0.12),transparent_55%),linear-gradient(180deg,#141a19,#0b0e0e)]" />
          <SpeedWarp
            starCount={compact ? 320 : 640}
            speed={2.2}
            speedSource={reduced ? undefined : warpSpeed}
            paused={reduced || warpDone || !ready}
            accentRatio={0.12}
          />
          {/* glossy rim highlights, echoing the template's 3D centre-piece */}
          <div className="pointer-events-none absolute inset-0 shadow-[inset_0_1px_0_rgb(255_255_255/0.08),inset_0_-60px_120px_rgb(0_0_0/0.55)]" />
        </motion.div>

        {/* Mid-runway brand statement inside the warp */}
        {!reduced && (
          <motion.p
            aria-hidden
            style={{ opacity: tagline, scale: taglineScale }}
            className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-[clamp(2.25rem,6vw,5.5rem)] font-semibold leading-[0.95] tracking-display text-paper"
          >
            Entering your
            <br />
            financial universe.
          </motion.p>
        )}

        {/* Hero copy */}
        <motion.div
          style={reduced ? undefined : { opacity: contentOpacity, y: contentY, scale: contentScale }}
          className="relative z-10 mx-auto flex h-full max-w-4xl flex-col items-center justify-center px-6 text-center"
        >
          <motion.span
            {...enter(0.6)}
            className="mb-5 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[12px] font-medium uppercase tracking-eyebrow text-paper ring-1 ring-white/15 backdrop-blur-md"
          >
            <Sparkle className="size-3 text-mint" fill="currentColor" />
            Self-custody · Multi-chain
          </motion.span>

          <motion.h1
            {...enter(0.8)}
            className="pz-iridescent-text animate-[pz-iridescent_10s_linear_infinite] text-[clamp(3rem,7.4vw,5rem)] font-semibold leading-none tracking-display"
          >
            Your Money.
            <br />
            Your Control.
          </motion.h1>

          <motion.p {...enter(0.8)} className="mt-6 max-w-[38rem] text-balance text-[clamp(1rem,1.4vw,1.125rem)] leading-[1.35] tracking-snug text-paper/90">
            One intelligent wallet for your digital assets, payments and financial insight. Understand every transaction before you approve it.
          </motion.p>

          <motion.div {...enter(1.5, 40)} className="mt-9 flex flex-wrap items-center justify-center gap-2.5">
            <Button href="/onboarding/create" arrow>
              Create your wallet
            </Button>
            <Button href="/dashboard" variant="soft" className="!bg-white/15 !text-paper ring-1 ring-white/20 hover:!bg-white/25">
              <span className="-ml-2 flex -space-x-1.5" aria-hidden>
                {PILL_COINS.map((coin) => (
                  <CoinLogo key={coin.symbol} src={coin.logo} alt="" size={24} fallback={coin.symbol} className="ring-2 ring-white/30" />
                ))}
              </span>
              Explore PAYZEN
            </Button>
          </motion.div>
        </motion.div>

        {/* Coin marquee: one seamless line. ScrollVelocityRow repeats the block until it
            always overfills the screen, so there is never a gap before the loop restarts. */}
        <motion.div
          style={reduced ? undefined : { opacity: marqueeOpacity }}
          className="absolute inset-x-0 bottom-6 z-10 [mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]"
          aria-label="Supported coins and networks"
          role="group"
        >
          <ScrollVelocityRow baseVelocity={4} direction={1} scrollReactivity={false} className="py-1">
            {MARQUEE_ITEMS.map((it) => (
              <span key={it.key} className="mr-14 inline-flex items-center gap-3 text-[15px] font-medium tracking-snug text-ink/75">
                <CoinLogo src={it.logo} alt="" size={30} fallback={it.ticker} className="ring-1 ring-ink/10" />
                {it.name}
                <span className="font-mono text-[12px] text-ink/45">{it.ticker}</span>
              </span>
            ))}
          </ScrollVelocityRow>
        </motion.div>

        {/* Exit wash into the light page */}
        {!reduced && <motion.div aria-hidden style={{ opacity: exitWash }} className="pointer-events-none absolute inset-0 z-20 bg-canvas" />}
      </div>
    </section>
  );
}
