"use client";

import { useRef } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import { Check, Eye, Fingerprint, KeyRound, Layers3, Lock, ScanEye, ShieldCheck, Sparkles } from "lucide-react";
import { ScrollText } from "@/components/motion/scroll-text";
import { Reveal } from "@/components/motion/reveal";
import { Button } from "@/components/ui/button";
import { WalletBalance, type WalletAccount } from "@/components/ui/wallet-balance";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { CoinLogo } from "@/components/ui/token-badge";
import { NETWORKS } from "@/lib/data/catalog";
import type { NetworkId } from "@/lib/types";
import { ScrollVelocityContainer, ScrollVelocityRow } from "@/components/ui/scroll-based-velocity";
import { SectionLabel } from "./section-label";
import { SectionHeading } from "./section-heading";
import { useSafeReducedMotion } from "@/hooks/use-hydrated";

/* ─────────────────────────── 001 · What is PAYZEN ─────────────────────────── */

const DEMO_CARDS: WalletAccount[] = [
  { id: "main", name: "Main Wallet", balance: 48210, logo: <CardMark label="Main" dark />, background: "linear-gradient(135deg,#00C987,#00A06C)", amountColor: "rgba(16,19,19,0.72)" },
  { id: "vault", name: "Solana Vault", balance: 17932, logo: <CardMark label="Vault" />, background: "linear-gradient(135deg,#2A3330,#1B2220)", amountColor: "#A6B0AC" },
  { id: "cold", name: "Cold Storage", balance: 91540, logo: <CardMark label="Cold" dark />, background: "linear-gradient(135deg,#F5F7F6,#C9D0CD)", amountColor: "#4F5754" },
];

function CardMark({ label, dark = false }: { label: string; dark?: boolean }) {
  return (
    <span className={`flex items-center gap-1.5 text-[16px] font-semibold tracking-snug ${dark ? "text-obsidian" : "text-paper"}`}>
      <PayzenMark theme={dark ? "light" : "dark"} className="size-4" />
      {label}
    </span>
  );
}

const TONE = { white: "text-ink/32", silver: "text-ink/22", emerald: "text-emerald/65" } as const;

/** Renders "A • B • C •" so each phrase can carry its own PAYZEN tone; bullets stay emerald. */
function VelocityPhrases({ text, tones }: { text: string; tones: (keyof typeof TONE)[] }) {
  const parts = text.split(" • ").map((p) => p.replace(/ •$/, ""));
  return (
    <>
      {parts.map((phrase, i) => (
        <span key={i} className="inline-flex shrink-0 items-center">
          <span className={TONE[tones[i] ?? "white"]}>{phrase}</span>
          <span className="mx-5 text-emerald/80 md:mx-8">•</span>
        </span>
      ))}
    </>
  );
}

export function IntroSection() {
  const band = useRef<HTMLDivElement>(null);
  const reduced = useSafeReducedMotion();
  const { scrollYProgress } = useScroll({ target: band, offset: ["start end", "end start"] });
  const cardScale = useTransform(scrollYProgress, [0.05, 0.5], [0.78, 1]);
  const cardRadius = useTransform(scrollYProgress, [0.05, 0.5], [76, 56]);

  return (
    <section id="about" className="relative overflow-hidden bg-[linear-gradient(180deg,var(--color-canvas)_0%,#e3e7e5_45%,var(--color-canvas)_100%)] pb-28 pt-28 dark:bg-[linear-gradient(180deg,var(--color-canvas)_0%,#0f1412_45%,var(--color-canvas)_100%)] sm:pb-36 sm:pt-36">
      <div className="mx-auto flex max-w-4xl flex-col items-center px-6 text-center">
        <Reveal distance={12}>
          <SectionLabel index="001" label="What is PAYZEN" />
        </Reveal>
        <ScrollText
          text="PAYZEN brings your digital assets, payments and financial insight into one self-custody wallet, so you always know what you own, where it moves, and why."
          className="mt-6 text-[clamp(1.75rem,3.6vw,3rem)] leading-[1.1] tracking-heading text-ink"
          dimOpacity={0.16}
          offset={["start 0.8", "end 0.45"]}
        />
      </div>

      {/* Facts band: no box. Giant grey words drift behind the Wallet Overview card on the section's
          own soft grey-to-white gradient, fading out toward both screen edges. */}
      <div ref={band} className="relative mt-20 flex min-h-[640px] items-center sm:mt-28">
        <div aria-hidden className="pointer-events-none absolute inset-0 z-0 flex flex-col justify-between overflow-hidden py-8 [mask-image:linear-gradient(90deg,transparent,#000_16%,#000_84%,transparent)] sm:py-10">
          <ScrollVelocityContainer className="flex flex-col gap-0 text-[clamp(3.5rem,11vw,9rem)] font-extrabold leading-[0.95] tracking-display">
            <ScrollVelocityRow baseVelocity={reduced ? 0 : 5} direction={1}>
              <VelocityPhrases text="PAYZEN WALLET • DIGITAL ASSETS • COMPLETE CONTROL • SMART PAYMENTS • FINANCIAL FREEDOM •" tones={["white", "silver", "emerald", "silver", "white"]} />
            </ScrollVelocityRow>
          </ScrollVelocityContainer>
          <ScrollVelocityContainer className="flex flex-col gap-0 text-[clamp(3.5rem,11vw,9rem)] font-extrabold leading-[0.95] tracking-display">
            <ScrollVelocityRow baseVelocity={reduced ? 0 : 5} direction={-1}>
              <VelocityPhrases text="BITCOIN • ETHEREUM • SOLANA • USDC • SEND • RECEIVE • SWAP • MANAGE •" tones={["white", "silver", "white", "emerald", "silver", "silver", "silver", "silver"]} />
            </ScrollVelocityRow>
          </ScrollVelocityContainer>
        </div>
        <ul className="sr-only">
          <li>Six supported networks</li>
          <li>One payment identity</li>
          <li>Zero keys visible to PAYZEN: wallets are self-custody</li>
        </ul>

        <motion.div
          style={reduced ? undefined : { scale: cardScale, borderRadius: cardRadius }}
          className="relative z-20 mx-auto my-16 w-[min(88vw,440px)] overflow-hidden border border-white/55 bg-[linear-gradient(155deg,rgb(255_255_255/0.5),rgb(255_255_255/0.12)_55%,rgb(255_255_255/0.22))] p-7 shadow-[0_40px_90px_-30px_rgb(16_19_19/0.35),inset_0_1px_0_rgb(255_255_255/0.8),inset_0_-1px_0_rgb(255_255_255/0.25)] backdrop-blur-2xl backdrop-saturate-150 dark:border-white/15 dark:bg-[linear-gradient(155deg,rgb(255_255_255/0.12),rgb(255_255_255/0.03)_55%,rgb(255_255_255/0.07))] dark:shadow-[0_40px_90px_-30px_rgb(0_0_0/0.8),inset_0_1px_0_rgb(255_255_255/0.22),inset_0_-1px_0_rgb(255_255_255/0.05)]"
        >
          <div className="mb-2 flex items-center justify-between text-[13px] font-medium tracking-snug text-ink-soft">
            <span>Wallet overview</span>
            <span className="flex items-center gap-1.5 rounded-full bg-white/70 px-2 py-0.5 text-[11px] text-obsidian shadow-sm backdrop-blur-md dark:bg-white/15 dark:text-paper">
              <span className="size-1.5 rounded-full bg-emerald" /> Live preview
            </span>
          </div>
          <WalletBalance accounts={DEMO_CARDS} totalLabel="Total balance · demo" className="max-w-[360px]" />
          <p className="mt-1 text-center text-[12px] text-ink-muted">Tap the eye to hide balances with Privacy Mode.</p>
        </motion.div>
      </div>
    </section>
  );
}

/* ─────────────────────────────── 002 · Why PAYZEN ─────────────────────────────── */

const WHY = [
  { icon: KeyRound, title: "Self-custody by default", body: "Your keys are created and kept on your device. PAYZEN never sees them." },
  { icon: ScanEye, title: "Understand before you approve", body: "Transaction Copilot explains every request in plain language before you sign." },
  { icon: Fingerprint, title: "One identity for payments", body: "Get paid at @yourname instead of a 42-character address." },
];

export function GlossyTile({ icon: Icon, index, className }: { icon: typeof KeyRound; index?: string; className?: string }) {
  return (
    <div className={`pz-tile pz-dots relative grid aspect-[1.12] place-items-center overflow-hidden rounded-[1.6rem] ${className ?? ""}`}>
      <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.07] to-transparent" aria-hidden />
      <span className="relative grid size-[4.5rem] place-items-center rounded-full bg-[radial-gradient(circle_at_35%_25%,#6d7a76,#2a3330_70%)] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_10px_24px_-8px_rgb(0_0_0/0.8)]">
        <Icon className="size-7 text-paper" strokeWidth={1.6} />
      </span>
      {index && (
        <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[11px] text-paper/80">{index}</span>
      )}
    </div>
  );
}

export function WhySection() {
  return (
    <section id="why" className="bg-canvas py-24 sm:py-32">
      <SectionHeading
        index="002"
        label="Why PAYZEN"
        title="Your assets deserve more than a wallet."
        sub="Most wallets store tokens. PAYZEN helps you understand, protect and move your money with confidence."
        className="px-6"
      />
      <div className="mx-auto mt-16 grid max-w-5xl gap-4 px-6 sm:grid-cols-3">
        {WHY.map((w, i) => (
          <Reveal key={w.title} delay={i * 0.12} blur={i === 2} className="pz-card p-2 text-center">
            <GlossyTile icon={w.icon} index={`0${i + 1}`} />
            <div className="px-4 pb-5 pt-5">
              <h3 className="text-[20px] font-medium tracking-snug text-ink">{w.title}</h3>
              <p className="mt-2 text-[15px] leading-[1.35] tracking-snug text-ink-soft">{w.body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ───────────────────────────── 003 · Capabilities ───────────────────────────── */

function NetworkTree() {
  const nodes: NetworkId[] = ["ethereum", "base", "arbitrum", "polygon", "solana", "bitcoin"];
  return (
    <div className="relative mt-6 flex flex-1 flex-col items-center justify-end pb-2">
      <div className="relative grid size-24 place-items-center rounded-full bg-card shadow-[0_0_0_10px_rgb(255_255_255/0.6),0_0_60px_rgb(0_201_135/0.35)]">
        <div className="absolute inset-0 animate-[spin_14s_linear_infinite] rounded-full bg-[conic-gradient(from_0deg,#00c987,#8ff0c9,#f5f7f6,#a6b0ac,#00c987)] p-[2px]">
          <div className="size-full rounded-full bg-card" />
        </div>
        <PayzenMark className="relative size-10" />
      </div>
      <svg aria-hidden viewBox="0 0 300 70" className="h-16 w-full max-w-[18rem] text-ink/20" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M150 0v30M25 30h250M25 30v40M75 30v40M125 30v40M175 30v40M225 30v40M275 30v40" />
      </svg>
      <div className="grid w-full max-w-[19rem] grid-cols-6 gap-1.5">
        {nodes.map((id) => {
          const n = NETWORKS[id];
          return (
            <span key={id} title={n.name} className="pz-tile grid aspect-square place-items-center rounded-xl">
              <CoinLogo src={n.logo} alt={n.name} size={28} fallback={n.shortName} className="ring-1 ring-white/15" />
            </span>
          );
        })}
      </div>
    </div>
  );
}

function CopilotMock() {
  return (
    <div className="mt-5 space-y-2.5 text-[12.5px] tracking-snug">
      <div className="flex items-center gap-2">
        <span className="grid size-6 place-items-center rounded-full bg-obsidian">
          <Sparkles className="size-3 text-mint" />
        </span>
        <span className="rounded-full bg-obsidian/85 px-3 py-1.5 text-paper">What does this approval do?</span>
      </div>
      <div className="ml-8 rounded-2xl rounded-tl-md bg-card p-3 text-ink-soft shadow-sm">
        <span className="font-medium text-ink">Unlimited USDC spending</span> for an unverified contract. I&apos;d set a limit of 250 USDC instead.
        <span className="mt-2 flex gap-1.5">
          <span className="rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger">High risk</span>
          <span className="rounded-full bg-emerald/12 px-2 py-0.5 text-[11px] font-medium text-emerald-deep">Fee $0.96</span>
        </span>
      </div>
    </div>
  );
}

function IdentityMock() {
  return (
    <div className="relative mt-6 flex items-center justify-center">
      {["@kabir.eth", "@mira"].map((h, i) => (
        <span
          key={h}
          className="absolute rounded-2xl bg-card/70 px-3 py-2 text-[11px] text-ink-muted shadow-sm"
          style={{ transform: `translateX(${i ? 92 : -92}px) scale(0.86)` }}
        >
          {h}
        </span>
      ))}
      <div className="relative z-10 flex w-40 flex-col items-center rounded-2xl bg-card p-3 text-center shadow-[var(--shadow-card)] ring-1 ring-emerald/30">
        <span className="grid size-10 place-items-center rounded-full bg-obsidian text-[13px] font-semibold text-mint">RK</span>
        <span className="mt-1.5 text-[13px] font-medium text-ink">@riya</span>
        <span className="font-mono text-[10px] text-ink-muted">0x8f2c…a91e</span>
        <span className="mt-1.5 rounded-full bg-emerald/12 px-2 py-0.5 text-[10.5px] font-medium text-emerald-deep">• Verified identity</span>
      </div>
    </div>
  );
}

function InsightMock() {
  const pts = [38, 44, 36, 52, 48, 61, 55, 70, 64, 78, 72, 86];
  const path = pts.map((v, i) => `${(i / (pts.length - 1)) * 300},${100 - v}`).join(" L");
  return (
    <div className="relative mt-5">
      <span className="absolute right-2 top-0 rounded-lg bg-card px-2 py-1 text-[10.5px] text-ink shadow-sm">Net inflow +$3,990</span>
      <svg viewBox="0 0 300 100" className="h-28 w-full" aria-hidden>
        <defs>
          <linearGradient id="pz-ins" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-ink)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--color-ink)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`M${path} L300,100 L0,100Z`} fill="url(#pz-ins)" />
        <path d={`M${path}`} fill="none" stroke="var(--color-ink)" strokeWidth="2" />
        <circle cx="272.7" cy="28" r="4" fill="#00C987" stroke="#fff" strokeWidth="2" />
      </svg>
    </div>
  );
}

function RouteMock() {
  return (
    <div className="relative mt-4 h-32">
      <svg viewBox="0 0 300 130" className="absolute inset-0 size-full" aria-hidden fill="none">
        <path d="M30 120 C 80 10, 220 10, 270 120" stroke="var(--color-ink)" strokeOpacity="0.15" strokeWidth="14" />
        <path d="M30 120 C 80 10, 220 10, 270 120" stroke="url(#pz-route)" strokeWidth="3" strokeDasharray="6 8" />
        <defs>
          <linearGradient id="pz-route" x1="0" x2="1">
            <stop offset="0%" stopColor="#00C987" />
            <stop offset="100%" stopColor="#8FF0C9" />
          </linearGradient>
        </defs>
      </svg>
      <span className="pz-tile absolute bottom-0 left-2 grid size-10 place-items-center rounded-full font-mono text-[9px] font-bold text-mint">BASE</span>
      <span className="pz-tile absolute bottom-0 right-2 grid size-10 place-items-center rounded-full font-mono text-[9px] font-bold text-mint">ARB</span>
      <span className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-card px-2.5 py-1 text-[10.5px] font-medium text-ink shadow-sm">~75s · $1.42</span>
    </div>
  );
}

const PROTECT = [
  { icon: Lock, label: "On-device keys" },
  { icon: ShieldCheck, label: "Approval Firewall" },
  { icon: Layers3, label: "Safe Mode" },
  { icon: Eye, label: "Privacy Mode" },
];

export function CapabilitiesSection() {
  return (
    <section id="capabilities" className="bg-canvas py-24 sm:py-32">
      <SectionHeading
        index="003"
        label="Capabilities"
        title="Everything your money needs"
        sub="Digital assets, payments and insight in one place, with nothing to piece together."
        className="px-6"
      />

      <div className="mx-auto mt-16 grid max-w-6xl gap-4 px-6 md:grid-cols-3 md:grid-rows-[auto_auto]">
        <Reveal className="pz-card flex flex-col p-6 md:row-span-2">
          <p className="text-[15px] leading-[1.35] tracking-snug text-ink-soft">
            <span className="font-medium text-ink">Multi-chain wallet.</span> Hold and manage assets across six networks from one secure home.
          </p>
          <ul className="mt-4 space-y-1.5 text-[14px] text-ink-soft">
            {["Ethereum, Base, Arbitrum & Polygon", "Solana and Bitcoin", "One portfolio, every chain"].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <Check className="size-3.5 text-emerald-deep" strokeWidth={2.6} /> {t}
              </li>
            ))}
          </ul>
          <NetworkTree />
        </Reveal>

        <Reveal delay={0.08} className="pz-card p-6">
          <p className="text-[15px] leading-[1.35] tracking-snug text-ink-soft">
            <span className="font-medium text-ink">Transaction Copilot.</span> Plain-language previews of what you&apos;re signing, with fees and risks up front.
          </p>
          <CopilotMock />
        </Reveal>

        <Reveal delay={0.16} className="pz-card p-6">
          <p className="text-[15px] leading-[1.35] tracking-snug text-ink-soft">
            <span className="font-medium text-ink">Payment identity.</span> Send to @riya, not 0x8f2c…a91e. Requests, links and QR included.
          </p>
          <IdentityMock />
        </Reveal>

        <Reveal delay={0.08} className="pz-card p-6">
          <p className="text-[15px] leading-[1.35] tracking-snug text-ink-soft">
            <span className="font-medium text-ink">Financial intelligence.</span> Spending patterns, allocation and performance at a glance.
          </p>
          <InsightMock />
        </Reveal>

        <Reveal delay={0.16} className="pz-card p-6">
          <p className="text-[15px] leading-[1.35] tracking-snug text-ink-soft">
            <span className="font-medium text-ink">Cross-chain intelligence.</span> Compare fees, time and risk before you bridge.
          </p>
          <RouteMock />
        </Reveal>
      </div>

      {/* CTA card + protection strip (template "Not sure what to automate first?" row) */}
      <div className="mx-auto mt-4 grid max-w-6xl gap-4 px-6 lg:grid-cols-[1fr_1.5fr]">
        <Reveal className="relative overflow-hidden rounded-[var(--radius-card)] p-7">
          <div aria-hidden className="absolute inset-0 animate-[pz-iridescent_12s_linear_infinite] bg-[linear-gradient(110deg,#f5f7f6_0%,#c9f2df_25%,#8ff0c9_45%,#e9fbf3_60%,#cfd6d3_80%,#f5f7f6_100%)] dark:bg-[linear-gradient(110deg,#141a18_0%,#0f3a2b_25%,#17503c_45%,#102a22_60%,#1e2926_80%,#141a18_100%)] bg-[length:200%_100%]" />
          <div className="relative">
            <h3 className="text-[24px] font-medium leading-[1.1] tracking-heading text-ink">New to self-custody?</h3>
            <p className="mt-3 max-w-sm text-[15px] leading-[1.35] tracking-snug text-ink-soft">
              Create a wallet in about two minutes. We&apos;ll walk you through backing it up safely, step by step.
            </p>
            <Button href="/onboarding/create" arrow className="mt-8">
              Create your wallet
            </Button>
          </div>
        </Reveal>
        <Reveal delay={0.1} className="pz-card p-2">
          <p className="px-4 pt-4 text-[15px] font-medium tracking-snug text-ink">Your wallet. Protected. Always.</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PROTECT.map((p) => (
              <div key={p.label} className="pz-tile pz-dots flex aspect-square flex-col items-center justify-center gap-3 rounded-[1.4rem] p-3 text-center">
                <span className="grid size-12 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_25%,#6d7a76,#2a3330_70%)] shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]">
                  <p.icon className="size-5 text-paper" strokeWidth={1.7} />
                </span>
                <span className="text-[13px] font-medium leading-tight text-paper">{p.label}</span>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
