"use client";
import { RippleLink } from "@/components/ui/ripple-button";
import { RippleButton } from "@/components/ui/ripple-button";

import Link from "next/link";
import { useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useTransform } from "framer-motion";
import { ArrowLeft, ArrowRight, CircleDollarSign, KeyRound, Rocket, ShieldHalf, Wallet } from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { Button } from "@/components/ui/button";
import { CoinLogo, TokenBadge } from "@/components/ui/token-badge";
import { ScrollVelocityRow } from "@/components/ui/scroll-based-velocity";
import { PayzenLogoReveal } from "@/components/brand/payzen-logo-reveal";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { ASSET_LIST, NETWORK_LIST } from "@/lib/data/catalog";
import { SectionHeading } from "./section-heading";
import { cn } from "@/lib/utils";

/* ─────────────────────────────── 004 · Process ─────────────────────────────── */

const STEPS = [
  { icon: Wallet, title: "Create your wallet", body: "Generate a self-custody wallet on your device in under two minutes." },
  { icon: KeyRound, title: "Back it up safely", body: "Write your recovery phrase down offline. PAYZEN checks you got it right." },
  { icon: CircleDollarSign, title: "Add funds", body: "Receive from any wallet or exchange using your address or @username." },
  { icon: Rocket, title: "Pay, swap and move", body: "Send, swap and bridge with fees and risks explained before you confirm." },
  { icon: ShieldHalf, title: "Stay in control", body: "Review approvals, devices and activity anytime from the Security Center." },
];

export function ProcessSection() {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.65", "end 0.55"] });
  const lineScale = useTransform(scrollYProgress, [0, 1], [0, 1]);
  useMotionValueEvent(scrollYProgress, "change", (v) => {
    const next = Math.min(STEPS.length - 1, Math.floor(v * STEPS.length + 0.15));
    if (next !== active) setActive(v <= 0 ? -1 : next);
  });

  return (
    <section id="process" className="bg-canvas py-24 sm:py-32">
      <SectionHeading
        index="004"
        label="How it works"
        title="From first wallet to full control"
        sub="Five steps that turn a new wallet into a secure, everyday financial home."
        className="px-6"
      />
      <div ref={ref} className="relative mx-auto mt-16 max-w-3xl px-6">
        {/* centre rail + scroll progress */}
        <div aria-hidden className="pointer-events-none absolute bottom-8 left-[39px] top-8 z-10 w-[3px] -translate-x-1/2 rounded-full bg-ink/10 md:left-1/2">
          <motion.div style={{ scaleY: lineScale }} className="h-full w-full origin-top rounded-full bg-gradient-to-b from-emerald via-mint to-emerald shadow-[0_0_14px_rgb(0_201_135/0.55)]" />
        </div>
        <ol className="space-y-3">
          {STEPS.map((s, i) => {
            const on = i <= active;
            const right = i % 2 === 1;
            return (
              <li
                key={s.title}
                className={cn(
                  "relative grid grid-cols-[48px_1fr] items-center gap-5 rounded-[1.75rem] px-4 py-6 transition-colors duration-500 md:grid-cols-[1fr_48px_1fr] md:gap-8",
                  on ? "bg-mist" : "bg-transparent",
                )}
              >
                <div className={cn("hidden md:block", right ? "order-1 text-right" : "order-3")}>
                  <span className={cn("inline-flex items-center gap-3", right && "flex-row-reverse")}>
                    <span className={cn("grid size-12 place-items-center rounded-2xl transition-all duration-500", on ? "pz-tile text-paper" : "bg-card text-ink shadow-sm")}>
                      <s.icon className="size-5" strokeWidth={1.8} />
                    </span>
                    <span className="font-mono text-[12px] text-ink-muted">0{i + 1}</span>
                  </span>
                </div>
                <span className="relative z-20 order-1 grid place-items-center md:order-2">
                  <span
                    className={cn(
                      "grid size-[22px] place-items-center rounded-[8px] p-[3px] transition-all duration-500",
                      on ? "bg-[image:var(--pz-iridescent)] shadow-[0_0_0_4px_rgb(0_201_135/0.14)]" : "bg-mist-strong",
                    )}
                  >
                    <span className={cn("grid size-full place-items-center rounded-[5px] transition-colors duration-500", on ? "bg-card" : "bg-canvas")}>
                      <span className={cn("size-[7px] rounded-full transition-colors duration-500", on ? "bg-obsidian" : "bg-transparent")} />
                    </span>
                  </span>
                </span>
                <div className={cn("order-2", right ? "md:order-3" : "md:order-1 md:text-right")}>
                  <h3 className="text-[18px] font-medium tracking-snug text-ink">{s.title}</h3>
                  <p className="mt-1 text-[14px] leading-[1.35] tracking-snug text-ink-soft">{s.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

/* ───────────────────────────── 005 · Ecosystem ───────────────────────────── */

const SLIDES = [
  {
    key: "copilot",
    eyebrow: "Transaction Copilot",
    title: "Understand every transaction before you approve it",
    body: "Copilot reads what a request will actually do (who gets paid, what permissions it asks for, what it costs) and explains it in plain language.",
    href: "/copilot",
    stats: [
      ["Before", "you sign"],
      ["Fees", "in your currency"],
      ["Risks", "flagged clearly"],
    ],
    visual: "logo" as const,
  },
  {
    key: "payments",
    eyebrow: "Payment Center",
    title: "One identity for all your digital payments",
    body: "Claim @yourname, share a QR or payment link, send requests and set up recurring payments without copying a single address.",
    href: "/payments",
    stats: [
      ["@you", "payment identity"],
      ["QR", "and links"],
      ["Auto", "recurring"],
    ],
    visual: "qr" as const,
  },
  {
    key: "security",
    eyebrow: "Security Center",
    title: "Complete visibility. Intelligent control.",
    body: "See every approval, connected app and device in one place. Revoke risky permissions in a tap and turn on Safe Mode for extra checks.",
    href: "/security",
    stats: [
      ["Approvals", "firewall"],
      ["Devices", "and sessions"],
      ["Safe", "Mode"],
    ],
    visual: "shield" as const,
  },
];

function SlideVisual({ kind }: { kind: (typeof SLIDES)[number]["visual"] }) {
  return (
    <div className="pz-tile relative grid aspect-square w-full place-items-center overflow-hidden rounded-[2.25rem]">
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(60%_60%_at_50%_55%,rgb(0_201_135/0.22),transparent_70%)]" />
      {kind === "logo" && <PayzenLogoReveal theme="dark" wordmark={false} skipReveal markClassName="h-auto w-[78%] max-w-none sm:h-auto" />}
      {kind === "qr" && (
        <div className="relative grid grid-cols-9 gap-1.5 p-10" aria-hidden>
          {Array.from({ length: 81 }).map((_, i) => {
            const on = (i * 37 + (i % 7) * 11) % 5 < 2 || [0, 1, 2, 9, 11, 18, 19, 20, 6, 7, 8, 15, 17, 24, 25, 26, 54, 55, 56, 63, 65, 72, 73, 74].includes(i);
            return <span key={i} className={cn("aspect-square rounded-[3px]", on ? "bg-paper/85" : "bg-white/5")} />;
          })}
          <span className="absolute inset-0 m-auto grid size-14 place-items-center rounded-2xl bg-obsidian ring-4 ring-obsidian">
            <PayzenMark theme="dark" className="size-9" />
          </span>
        </div>
      )}
      {kind === "shield" && (
        <div className="relative grid place-items-center" aria-hidden>
          {[1, 2, 3].map((r) => (
            <motion.span
              key={r}
              className="absolute rounded-full border border-mint/30"
              style={{ width: r * 90, height: r * 90 }}
              animate={{ opacity: [0.2, 0.7, 0.2], scale: [0.96, 1.04, 0.96] }}
              transition={{ duration: 3.6, repeat: Infinity, delay: r * 0.5, ease: "easeInOut" }}
            />
          ))}
          <span className="relative grid size-20 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_25%,#6d7a76,#2a3330_70%)] shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]">
            <ShieldHalf className="size-9 text-mint" strokeWidth={1.6} />
          </span>
        </div>
      )}
    </div>
  );
}

export function EcosystemSection() {
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const go = (d: number) => {
    setDir(d);
    setI((v) => (v + d + SLIDES.length) % SLIDES.length);
  };
  const s = SLIDES[i];

  return (
    <section id="ecosystem" className="bg-canvas py-24 sm:py-32">
      <SectionHeading index="005" label="Ecosystem" title="One platform. Every money moment." className="px-6" />
      <Reveal className="relative mx-auto mt-16 max-w-5xl px-6 sm:px-14">
        <div className="pz-card overflow-hidden p-3 sm:p-4" aria-roledescription="carousel" aria-label="PAYZEN product areas">
          <AnimatePresence mode="wait" custom={dir} initial={false}>
            <motion.div
              key={s.key}
              custom={dir}
              initial={{ opacity: 0, x: dir * 40 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: dir * -40 }}
              transition={{ duration: 0.45, ease: [0.44, 0, 0.56, 1] }}
              className="grid items-center gap-6 md:grid-cols-[0.9fr_1fr] md:gap-10"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${SLIDES.length}: ${s.eyebrow}`}
            >
              <SlideVisual kind={s.visual} />
              <div className="px-3 pb-4 md:px-0 md:pr-6">
                <span className="inline-flex items-center gap-2 text-[15px] font-semibold tracking-snug text-ink">
                  <PayzenMark className="size-5" /> {s.eyebrow}
                </span>
                <h3 className="mt-4 text-[clamp(1.6rem,2.6vw,2rem)] font-medium leading-[1.2] tracking-heading text-ink">{s.title}</h3>
                <p className="mt-3 text-[15px] leading-[1.4] tracking-snug text-ink-soft">{s.body}</p>
                <Link href={s.href} className="group mt-5 inline-flex items-center gap-2 text-[15px] font-semibold text-ink">
                  Open {s.eyebrow}
                  <span className="grid size-5 place-items-center rounded-full bg-ink/10 transition-transform group-hover:translate-x-0.5">
                    <ArrowRight className="size-3" />
                  </span>
                </Link>
                <dl className="mt-10 grid grid-cols-3 gap-4">
                  {s.stats.map(([a, b]) => (
                    <div key={a}>
                      <dt className="text-[26px] font-medium tracking-display text-ink">{a}</dt>
                      <dd className="text-[13px] tracking-snug text-ink-soft">{b}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
        <RippleButton
          type="button"
          onClick={() => go(-1)}
          aria-label="Previous"
          className="absolute left-0 top-1/2 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-obsidian text-paper shadow-lg transition-transform hover:scale-105 sm:grid"
        >
          <ArrowLeft className="size-4" />
        </RippleButton>
        <RippleButton
          type="button"
          onClick={() => go(1)}
          aria-label="Next"
          className="absolute right-0 top-1/2 hidden size-10 -translate-y-1/2 place-items-center rounded-full bg-obsidian text-paper shadow-lg transition-transform hover:scale-105 sm:grid"
        >
          <ArrowRight className="size-4" />
        </RippleButton>
        {/* Each dot sits in a 24 px tap target (WCAG 2.5.8); the dot itself is unchanged. */}
        <div className="mt-4 flex justify-center sm:hidden">
          {SLIDES.map((sl, k) => (
            <RippleButton
              key={sl.key}
              type="button"
              aria-label={`Show ${sl.eyebrow}`}
              aria-current={k === i}
              onClick={() => {
                setDir(k > i ? 1 : -1);
                setI(k);
              }}
              className="grid h-6 min-w-6 place-items-center rounded-full px-0.5"
            >
              <span aria-hidden className={cn("block h-1.5 rounded-full transition-all", k === i ? "w-6 bg-obsidian" : "w-1.5 bg-ink/20")} />
            </RippleButton>
          ))}
        </div>
      </Reveal>
      <div className="mt-10 flex justify-center">
        <Button href="/dashboard" arrow>
          Explore the app
        </Button>
      </div>
    </section>
  );
}

/* ───────────────────────────── 006 · Networks ───────────────────────────── */

/** Three marquee layers: tickers (left), full network names (right), tickers again offset by half a loop (left). */
function Row({ kind }: { kind: "tickers" | "networks" | "tickers-offset" }) {
  const half = Math.floor(ASSET_LIST.length / 2);
  const items =
    kind === "networks"
      ? NETWORK_LIST.map((n) => ({ key: n.id, label: n.name, badge: <CoinLogo src={n.logo} alt="" size={30} fallback={n.shortName} className="ring-1 ring-ink/10" /> }))
      : (kind === "tickers-offset" ? [...ASSET_LIST.slice(half), ...ASSET_LIST.slice(0, half)] : ASSET_LIST).map((a) => ({
          key: a.symbol,
          label: a.symbol,
          badge: <TokenBadge symbol={a.symbol} size={30} />,
        }));
  return (
    <div className="[mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
      <ScrollVelocityRow baseVelocity={kind === "tickers-offset" ? 4.5 : 3.5} direction={kind === "networks" ? -1 : 1} scrollReactivity={false}>
        {items.map((it) => (
          <span key={it.key} className="mr-2 flex h-14 items-center gap-6 rounded-2xl bg-mist pl-5 pr-3 text-[17px] font-medium tracking-snug text-ink-soft">
            {it.label}
            {it.badge}
          </span>
        ))}
      </ScrollVelocityRow>
    </div>
  );
}

export function NetworksSection() {
  return (
    <section id="networks" className="bg-canvas py-24 sm:py-32">
      <SectionHeading index="006" label="Networks & assets" title="Every chain you use, in one wallet" className="px-6" />
      <div className="relative mt-16">
        <div className="space-y-2">
          <Row kind="tickers" />
          <Row kind="networks" />
          <Row kind="tickers-offset" />
        </div>
        {/* Logo sits ON the two rows. A soft radial blur (strongest at the logo, gone by ~15rem)
            pushes the coins behind it into the background so the logo reads as the hub they all
            feed into, while everything outside the radius stays crisp and legible. */}
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div
            aria-hidden
            className="absolute h-[16rem] w-[min(28rem,100vw)] backdrop-blur-[2.5px] [mask-image:radial-gradient(closest-side,#000_30%,rgb(0_0_0/0.4)_65%,transparent_100%)]"
          />
          <div
            aria-hidden
            className="absolute h-[18rem] w-[min(28rem,100vw)] bg-[radial-gradient(closest-side,rgb(0_201_135/0.32),rgb(0_201_135/0.1)_55%,transparent_100%)]"
          />
          {/* Frosted-glass disc: translucent, no outline, so the coins stay visible through it */}
          <RippleLink
            href="/dashboard"
            className="pointer-events-auto relative grid size-28 place-items-center rounded-full bg-white/30 text-center text-[12px] font-medium text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.95),inset_0_-10px_22px_rgb(255_255_255/0.18),0_0_50px_6px_rgb(0_201_135/0.3)] ring-1 ring-white/70 backdrop-blur-md backdrop-saturate-150 transition-transform duration-300 hover:scale-105 dark:bg-white/[0.07] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_0_50px_6px_rgb(0_201_135/0.3)] dark:ring-0 sm:size-32"
          >
            <span className="flex flex-col items-center gap-1.5">
              <PayzenMark className="size-8" />
              Open PAYZEN
            </span>
          </RippleLink>
        </div>
      </div>
      <Reveal>
        <div className="mx-auto mt-10 max-w-3xl px-6 text-center">
          <p className="text-[clamp(1.1rem,2.4vw,1.6rem)] font-medium tracking-snug text-ink-soft">Six chains. One wallet. Zero guesswork.</p>
          <p className="mt-5 flex items-center justify-center gap-3 text-[12px] font-medium uppercase tracking-[0.22em] text-ink-muted">
            <span className="h-px w-8 bg-ink/20" aria-hidden />
            Your Money. Your Control.
            <span className="h-px w-8 bg-ink/20" aria-hidden />
          </p>
        </div>
      </Reveal>
      <p className="sr-only">Ethereum, Base, Arbitrum, Polygon, Solana and Bitcoin, with stablecoins and major assets on each. Supported assets: {ASSET_LIST.map((a) => a.name).join(", ")}.</p>
    </section>
  );
}
