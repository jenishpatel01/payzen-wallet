"use client";

import React, { forwardRef, useRef } from "react";

import { cn } from "@/lib/utils";
import { AnimatedBeam } from "@/components/ui/animated-beam";
import { CoinLogo } from "@/components/ui/token-badge";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { SectionHeading } from "./section-heading";
import { Reveal } from "@/components/motion/reveal";
import { useSafeReducedMotion } from "@/hooks/use-hydrated";

/*
 * Animated Beam: built from the supplied Magic UI demo (same ref structure, same six
 * beams, same curvatures / offsets / reverse directions). Changes for PAYZEN:
 *  - centre icon: OpenAI mark → the PAYZEN mark (same component as the nav / footer)
 *  - outer icons: Drive, Docs, Notion, Zapier, WhatsApp, Messenger → BTC, ETH, SOL, USDC, XRP, USD
 *  - beams use a restrained emerald → mint gradient; circles get a thin emerald edge
 */

const Circle = forwardRef<HTMLDivElement, { className?: string; children?: React.ReactNode }>(({ className, children }, ref) => {
  return (
    <div
      ref={ref}
      className={cn(
        "z-10 flex size-12 items-center justify-center rounded-full border-2 border-emerald/25 bg-card p-1 shadow-[0_0_20px_-12px_rgba(0,0,0,0.8)] sm:size-14",
        className,
      )}
    >
      {children}
    </div>
  );
});

Circle.displayName = "Circle";

export function AnimatedBeamAssets() {
  const reduced = useSafeReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const div1Ref = useRef<HTMLDivElement>(null);
  const div2Ref = useRef<HTMLDivElement>(null);
  const div3Ref = useRef<HTMLDivElement>(null);
  const div4Ref = useRef<HTMLDivElement>(null);
  const div5Ref = useRef<HTMLDivElement>(null);
  const div6Ref = useRef<HTMLDivElement>(null);
  const div7Ref = useRef<HTMLDivElement>(null);

  // Shared beam look (PAYZEN emerald → mint on a faint obsidian track).
  const beam = {
    containerRef,
    toRef: div4Ref,
    pathColor: "var(--color-ink)",
    pathOpacity: 0.12,
    gradientStartColor: "#00C987",
    gradientStopColor: "#8FF0C9",
    repeat: reduced ? 0 : Infinity,
    repeatDelay: 0,
    ease: "linear" as const,
  };

  return (
    <div className="relative flex h-[340px] w-full items-center justify-center overflow-hidden p-6 sm:p-10" ref={containerRef}>
      <div className="flex size-full max-h-[250px] max-w-lg flex-col items-stretch justify-between gap-10">
        <div className="flex flex-row items-center justify-between">
          <Circle ref={div1Ref}>
            <Icons.btc />
          </Circle>
          <Circle ref={div5Ref}>
            <Icons.eth />
          </Circle>
        </div>
        <div className="flex flex-row items-center justify-between">
          <Circle ref={div2Ref}>
            <Icons.sol />
          </Circle>
          {/* PAYZEN: larger centre circle, clean white container */}
          <Circle ref={div4Ref} className="size-[4.5rem] border-emerald/40 p-0 shadow-[0_0_0_6px_rgb(0_201_135/0.08),0_0_20px_-12px_rgba(0,0,0,0.8)] sm:size-24">
            <PayzenMark className="size-10 sm:size-14" title="PAYZEN WALLET" />
          </Circle>
          <Circle ref={div6Ref}>
            <Icons.usdc />
          </Circle>
        </div>
        <div className="flex flex-row items-center justify-between">
          <Circle ref={div3Ref}>
            <Icons.xrp />
          </Circle>
          <Circle ref={div7Ref}>
            <Icons.usd />
          </Circle>
        </div>
      </div>

      <AnimatedBeam {...beam} fromRef={div1Ref} curvature={-75} endYOffset={-10} duration={2.1} />
      <AnimatedBeam {...beam} fromRef={div2Ref} duration={1.8} />
      <AnimatedBeam {...beam} fromRef={div3Ref} curvature={75} endYOffset={10} duration={2.3} />
      <AnimatedBeam {...beam} fromRef={div5Ref} curvature={-75} endYOffset={-10} reverse duration={2.0} />
      <AnimatedBeam {...beam} fromRef={div6Ref} reverse duration={1.7} />
      <AnimatedBeam {...beam} fromRef={div7Ref} curvature={75} endYOffset={10} reverse duration={2.2} />
    </div>
  );
}

/** Real coin logos (Trust Wallet assets) fill the circle; USD is a simple dollar mark. */
const Icons = {
  btc: () => <CoinLogo src="/logos/btc.png" alt="Bitcoin" size={44} fallback="BTC" className="size-full" fluid />,
  eth: () => <CoinLogo src="/logos/eth.png" alt="Ethereum" size={44} fallback="ETH" className="size-full" fluid />,
  sol: () => <CoinLogo src="/logos/sol.png" alt="Solana" size={44} fallback="SOL" className="size-full" fluid />,
  usdc: () => <CoinLogo src="/logos/usdc.png" alt="USDC" size={44} fallback="USDC" className="size-full" fluid />,
  xrp: () => <CoinLogo src="/logos/xrp.png" alt="XRP" size={44} fallback="XRP" className="size-full" fluid />,
  usd: () => (
    <svg viewBox="0 0 48 48" className="size-full" role="img" aria-label="US Dollar">
      <circle cx="24" cy="24" r="24" fill="#2E9E5B" />
      <circle cx="24" cy="24" r="19.5" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.5" />
      <text x="24" y="24" textAnchor="middle" dominantBaseline="central" fontSize="27" fontWeight="700" fill="#fff" fontFamily="var(--font-sans)">
        $
      </text>
    </svg>
  ),
};

export function AssetBeamSection() {
  return (
    <section id="assets" className="bg-canvas py-24 sm:py-32">
      <SectionHeading
        label="Digital assets"
        title="One Wallet. Multiple Digital Assets."
        sub="Bring your digital assets together in one place. Manage, monitor, and move your crypto with greater visibility and control."
        className="px-6"
      />
      <Reveal className="mx-auto mt-14 max-w-3xl px-6">
        <div className="pz-card" role="img" aria-label="Bitcoin, Ethereum, Solana, USDC, XRP and US Dollar connected to the PAYZEN wallet">
          <AnimatedBeamAssets />
        </div>
      </Reveal>
    </section>
  );
}
