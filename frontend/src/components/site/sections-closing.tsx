"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import type React from "react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useInView } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
  Eye,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { Reveal } from "@/components/motion/reveal";
import { Button } from "@/components/ui/button";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { PayzenLogoReveal } from "@/components/brand/payzen-logo-reveal";
import { TokenBadge } from "@/components/ui/token-badge";
import { FounderContact } from "./founder-contact";
import { CreateWalletCta, SendRequestCta } from "./chrome-cta";
import { WaveBackdrop } from "./wave-backdrop";
import { FOUNDER } from "@/lib/founder";
import { SectionHeading } from "./section-heading";
import { cn } from "@/lib/utils";

/* ──────────────────────── 007 · Scenarios (not testimonials) ──────────────────────── */

type Scenario =
  | { kind: "media"; title: string; caption: string; visual: "usdc" | "shield" }
  | { kind: "story"; persona: string; role: string; initials: string; body: string };

const SCENARIOS: Scenario[][] = [
  [
    { kind: "media", title: "Paid in USDC, settled in seconds", caption: "Freelance invoicing", visual: "usdc" },
    {
      kind: "story",
      persona: "A freelance designer",
      role: "Gets paid by clients abroad",
      initials: "FD",
      body: "Shares a payment link for each invoice. Clients pay in USDC on Base, she sees the fee upfront and gets a receipt the moment it confirms.",
    },
  ],
  [
    {
      kind: "story",
      persona: "A first-time crypto owner",
      role: "Bought ETH last month",
      initials: "FT",
      body: "Before signing anything, Copilot explains it: “This lets Uniswap spend up to 500 USDC. It costs about $0.96 in fees.” No guesswork.",
    },
    {
      kind: "story",
      persona: "A small studio",
      role: "Pays contractors monthly",
      initials: "SS",
      body: "Sets up recurring USDC payments to @handles instead of addresses, with a reminder before each run and one-tap cancellation.",
    },
  ],
  [
    {
      kind: "story",
      persona: "A long-term holder",
      role: "Keeps assets on three chains",
      initials: "LH",
      body: "Opens one portfolio for Bitcoin, Ethereum and Solana, then reviews a weekly summary of performance and activity.",
    },
    { kind: "media", title: "Revoked a risky approval in one tap", caption: "Approval Firewall", visual: "shield" },
  ],
];

function ScenarioCard({ s }: { s: Scenario }) {
  if (s.kind === "media") {
    return (
      <div className="pz-tile relative flex aspect-[4/4.4] flex-col justify-end overflow-hidden rounded-[1.75rem] p-6">
        <div aria-hidden className="absolute inset-0 grid place-items-center">
          {s.visual === "usdc" ? (
            <div className="relative">
              <span className="absolute -inset-10 rounded-full bg-emerald/20 blur-2xl" />
              <TokenBadge symbol="USDC" size={120} />
            </div>
          ) : (
            <div className="relative grid size-32 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_25%,#6d7a76,#2a3330_70%)] shadow-[inset_0_1px_0_rgb(255_255_255/0.3)]">
              <ShieldCheck className="size-14 text-mint" strokeWidth={1.4} />
            </div>
          )}
        </div>
        <div className="relative">
          <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-paper">
            <PayzenMark theme="dark" className="size-4" /> {s.caption}
          </span>
          <p className="mt-2 text-[clamp(1.4rem,2vw,1.75rem)] font-medium leading-[1.1] tracking-heading text-paper">{s.title}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="pz-card p-6">
      <div className="flex items-start justify-between">
        <span className="grid size-12 place-items-center rounded-full bg-obsidian text-[14px] font-semibold text-mint">{s.initials}</span>
        <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-medium text-ink-muted">Example scenario</span>
      </div>
      <p className="mt-4 text-[14px] font-semibold tracking-snug text-ink">{s.persona}</p>
      <p className="text-[12px] text-ink-muted">{s.role}</p>
      <p className="mt-5 text-[16px] leading-[1.4] tracking-snug text-ink">{s.body}</p>
    </div>
  );
}

export function ScenariosSection() {
  return (
    <section id="scenarios" className="bg-canvas py-24 sm:py-32">
      <SectionHeading
        index="007"
        label="In practice"
        title="Built for real money moments"
        sub="How people could use PAYZEN day to day. These are illustrative scenarios, not customer testimonials."
        className="px-6"
      />
      <div className="mx-auto mt-16 grid max-w-6xl gap-4 px-6 md:grid-cols-3">
        {SCENARIOS.map((col, ci) => (
          <div key={ci} className={cn("flex flex-col gap-4", ci === 1 && "md:pt-16")}>
            {col.map((s, si) => (
              <Reveal key={si} delay={ci * 0.08 + si * 0.06}>
                <ScenarioCard s={s} />
              </Reveal>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ─────────────────────────── 008 · Protection (pricing slot) ─────────────────────────── */

const STANDARD = ["Keys generated and stored on your device", "Transaction Copilot on every signature", "Approval Firewall and revoke controls", "Address-poisoning detection"];
const SAFE = ["Extra confirmation for large or first-time transfers", "24-hour delay option for new recipients", "Blocks unverified contract approvals", "Biometric check before every send"];

export function ProtectionSection() {
  return (
    <section id="protection" className="bg-canvas py-24 sm:py-32">
      <SectionHeading
        index="008"
        label="Protection"
        title="Security that works for you"
        sub="Strong protection is on from the start. Turn on Safe Mode when you want an extra layer."
        className="px-6"
      />
      <Reveal className="mx-auto mt-16 max-w-4xl px-6">
        <div className="pz-card grid gap-2 p-2 md:grid-cols-2">
          <div className="flex flex-col p-6">
            <span className="pz-tile grid size-11 place-items-center rounded-xl">
              <ShieldCheck className="size-5 text-paper" />
            </span>
            <h3 className="mt-5 text-[20px] font-medium tracking-snug text-ink">Every PAYZEN wallet</h3>
            <p className="text-[14px] text-ink-soft">Built in for everyone</p>
            <p className="mt-6 text-[clamp(2.5rem,4vw,3.5rem)] font-medium leading-none tracking-display text-ink">
              Included<span className="text-[15px] tracking-snug text-ink-muted"> by default</span>
            </p>
            <div className="my-6 h-px bg-ink/10" />
            <p className="text-[14px] font-medium text-ink">What&apos;s included:</p>
            <ul className="mt-3 space-y-2 text-[14px] text-ink-soft">
              {STANDARD.map((t) => (
                <li key={t} className="flex gap-2">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-ink" strokeWidth={2.6} /> {t}
                </li>
              ))}
            </ul>
            <Button href="/onboarding/create" block className="mt-8">
              Create a wallet
            </Button>
          </div>
          <div className="pz-raised flex flex-col p-6">
            <div className="flex items-start justify-between">
              <span className="grid size-11 place-items-center rounded-xl bg-[radial-gradient(circle_at_35%_30%,#ffffff,#d6f7e9_45%,#8ff0c9)] shadow-[0_0_24px_rgb(0_201_135/0.35)]">
                <BadgeCheck className="size-5 text-emerald-deep" />
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-mist px-2 py-0.5 text-[12px] text-ink ring-1 ring-ink/10">
                <Sparkles className="size-3" /> Recommended
              </span>
            </div>
            <h3 className="mt-5 text-[20px] font-medium tracking-snug text-ink">Safe Mode</h3>
            <p className="text-[14px] text-ink-soft">For larger balances and peace of mind</p>
            <p className="mt-6 text-[clamp(2.5rem,4vw,3.5rem)] font-medium leading-none tracking-display text-ink">
              One tap<span className="text-[15px] tracking-snug text-ink-muted"> to turn on</span>
            </p>
            <div className="my-6 h-px bg-ink/10" />
            <p className="text-[14px] font-medium text-ink">Everything included, plus:</p>
            <ul className="mt-3 space-y-2 text-[14px] text-ink-soft">
              {SAFE.map((t) => (
                <li key={t} className="flex gap-2">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-ink" strokeWidth={2.6} /> {t}
                </li>
              ))}
            </ul>
            <Button href="/security" block className="mt-8">
              Explore the Security Center
            </Button>
          </div>
        </div>
      </Reveal>

      <Reveal className="mx-auto mt-4 max-w-4xl px-6">
        <div className="relative overflow-hidden rounded-[var(--radius-card)] px-6 py-10 text-center">
          <div aria-hidden className="absolute inset-0 animate-[pz-iridescent_12s_linear_infinite] bg-[linear-gradient(110deg,#e9fbf3_0%,#8ff0c9_25%,#f5f7f6_45%,#c9d0cd_65%,#8ff0c9_85%,#e9fbf3_100%)] dark:bg-[linear-gradient(110deg,#0f2f25_0%,#17503c_25%,#141a18_45%,#1e2926_65%,#17503c_85%,#0f2f25_100%)] bg-[length:200%_100%]" />
          <div className="relative">
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-obsidian">
              <Sparkles className="size-5 text-mint" />
            </span>
            <h3 className="mt-4 text-[24px] font-medium tracking-heading text-ink">Not sure which setup fits you?</h3>
            <p className="mt-1 text-[15px] text-ink-soft">Ask Transaction Copilot. It looks at your wallet and suggests what to turn on.</p>
            <Button href="/copilot" arrow className="mt-6">
              Ask Copilot
            </Button>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

/* ─────────────────────────── 009 · Inside the app (team slot) ─────────────────────────── */

function Screen({ kind }: { kind: string }) {
  const frame = "flex h-full flex-col gap-2 rounded-[1.6rem] bg-canvas p-3.5 text-[10px] tracking-snug text-ink";
  switch (kind) {
    case "dashboard":
      return (
        <div className={frame}>
          <span className="text-ink-muted">Total balance</span>
          <span className="text-[22px] font-semibold tracking-display">$158,682.40</span>
          <span className="w-fit rounded-full bg-emerald/12 px-1.5 text-[9px] font-medium text-emerald-deep">+2.14% today</span>
          <svg viewBox="0 0 100 30" className="h-12 w-full" aria-hidden>
            <path d="M0 24 L12 20 L24 22 L36 14 L48 16 L60 9 L72 12 L84 5 L100 7" fill="none" stroke="var(--color-ink)" strokeWidth="1.6" />
          </svg>
          {["ETH", "BTC", "SOL"].map((s) => (
            <span key={s} className="flex items-center gap-2 rounded-xl bg-card p-1.5">
              <TokenBadge symbol={s} size={18} /> {s}
              <span className="ml-auto font-medium">${s === "ETH" ? "26.7k" : s === "BTC" ? "121.6k" : "15.8k"}</span>
            </span>
          ))}
        </div>
      );
    case "send":
      return (
        <div className={frame}>
          <span className="text-ink-muted">Send to</span>
          <span className="flex items-center gap-2 rounded-xl bg-card p-2">
            <span className="grid size-6 place-items-center rounded-full bg-obsidian text-[8px] text-mint">RK</span>@riya
            <BadgeCheck className="ml-auto size-3 text-emerald-deep" />
          </span>
          <span className="mt-2 text-center text-[26px] font-semibold tracking-display">250 USDC</span>
          <span className="text-center text-ink-muted">≈ $250.00 · Base</span>
          <span className="mt-auto rounded-xl bg-card p-2 text-ink-soft">
            <Sparkles className="mr-1 inline size-3 text-emerald-deep" />Routine transfer to a saved contact. Fee $0.01.
          </span>
          <span className="rounded-full bg-obsidian py-2 text-center font-medium text-paper">Review</span>
        </div>
      );
    case "swap":
      return (
        <div className={frame}>
          {[
            ["You pay", "1,500 USDC"],
            ["You receive", "0.4302 ETH"],
          ].map(([a, b]) => (
            <span key={a} className="rounded-xl bg-card p-2.5">
              <span className="block text-ink-muted">{a}</span>
              <span className="text-[16px] font-semibold tracking-snug">{b}</span>
            </span>
          ))}
          <span className="rounded-xl bg-card p-2">
            <span className="block font-medium">PAYZEN Smart Route</span>
            <span className="text-ink-muted">USDC → ETH · $0.42 · ~14s</span>
          </span>
          <span className="w-fit rounded-full bg-emerald/12 px-1.5 text-[9px] font-medium text-emerald-deep">Best return</span>
          <span className="mt-auto rounded-full bg-obsidian py-2 text-center font-medium text-paper">Swap</span>
        </div>
      );
    case "security":
      return (
        <div className={frame}>
          <span className="mx-auto mt-1 grid size-20 place-items-center rounded-full bg-[conic-gradient(#00c987_0_82%,#e2e6e4_82%_100%)]">
            <span className="grid size-16 place-items-center rounded-full bg-canvas text-[18px] font-semibold">82</span>
          </span>
          <span className="text-center text-ink-muted">Wallet health</span>
          {["Unknown sign-in · Frankfurt", "Unlimited USDT approval"].map((t) => (
            <span key={t} className="flex items-center gap-1.5 rounded-xl bg-card p-2">
              <span className="size-1.5 rounded-full bg-danger" /> {t}
            </span>
          ))}
          <span className="mt-auto rounded-full bg-obsidian py-2 text-center font-medium text-paper">Review 2 alerts</span>
        </div>
      );
    case "copilot":
      return (
        <div className={frame}>
          <span className="ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-obsidian p-2 text-paper">Explain my last transaction</span>
          <span className="max-w-[90%] rounded-2xl rounded-bl-md bg-card p-2 text-ink-soft">
            You sent 0.35 ETH to @kabir.eth on Ethereum, 3 hours ago. It&apos;s confirmed and final. Fee: $1.84.
          </span>
          <span className="ml-auto max-w-[80%] rounded-2xl rounded-br-md bg-obsidian p-2 text-paper">Any risky approvals?</span>
          <span className="max-w-[90%] rounded-2xl rounded-bl-md bg-card p-2 text-ink-soft">One: unlimited USDT for an unverified contract. Revoke it?</span>
        </div>
      );
    default:
      return (
        <div className={cn(frame, "items-center")}>
          <span className="mt-2 text-[14px] font-semibold">@aarav</span>
          <span className="grid size-24 grid-cols-6 gap-0.5 rounded-xl bg-white p-2" aria-hidden>
            {Array.from({ length: 36 }).map((_, i) => (
              <span key={i} className={(i * 7) % 3 ? "rounded-[2px] bg-obsidian" : ""} />
            ))}
          </span>
          <span className="text-ink-muted">Scan to pay me</span>
          <span className="mt-auto w-full rounded-xl bg-card p-2 text-center">Request 45 USDC · Book club</span>
        </div>
      );
  }
}

const SCREENS = [
  { kind: "dashboard", name: "Dashboard", role: "Portfolio overview", href: "/dashboard" },
  { kind: "send", name: "Send", role: "Pay anyone", href: "/send" },
  { kind: "swap", name: "Swap", role: "Cross-chain routes", href: "/swap" },
  { kind: "security", name: "Security Center", role: "Wallet health", href: "/security" },
  { kind: "copilot", name: "Copilot", role: "Plain-language answers", href: "/copilot" },
  { kind: "payments", name: "Payments", role: "@identity & QR", href: "/payments" },
];

export function AppScreensSection() {
  const rail = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const scrollBy = (d: number) => rail.current?.scrollBy({ left: d * 320, behavior: "smooth" });
  return (
    <section id="app" className="overflow-hidden bg-canvas py-24 sm:py-32">
      <SectionHeading index="009" label="The app" title="Inside PAYZEN WALLET" className="px-6" />
      <div
        ref={rail}
        onScroll={(e) => {
          const el = e.currentTarget;
          setProgress(el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth));
        }}
        className="mt-16 flex snap-x snap-mandatory gap-3 overflow-x-auto px-6 pb-2 [scrollbar-width:none] sm:px-[max(1.5rem,calc((100vw-72rem)/2))] [&::-webkit-scrollbar]:hidden"
      >
        {SCREENS.map((s, i) => (
          <Reveal key={s.kind} delay={Math.min(i, 3) * 0.06} className="w-[260px] shrink-0 snap-start sm:w-[280px]">
            <Link href={s.href} className="group block">
              <div className="pz-card aspect-[3/4] overflow-hidden rounded-[2.25rem] p-2.5 transition-transform duration-500 ease-[var(--ease-out-soft)] group-hover:-translate-y-1">
                <Screen kind={s.kind} />
              </div>
              <p className="mt-4 text-center text-[24px] font-medium tracking-heading text-ink">{s.name}</p>
              <p className="text-center text-[14px] text-ink-muted">({s.role})</p>
            </Link>
          </Reveal>
        ))}
      </div>
      <div className="mx-auto mt-8 flex max-w-6xl items-center gap-6 px-6">
        <div className="relative h-px flex-1 bg-ink/10">
          <div className="absolute inset-y-0 left-0 h-[2px] -translate-y-px bg-[linear-gradient(90deg,#00c987,#8ff0c9,#a6b0ac)]" style={{ width: `${Math.max(18, progress * 100)}%` }} />
        </div>
        <div className="flex gap-2">
          <RippleButton type="button" aria-label="Scroll left" onClick={() => scrollBy(-1)} className="grid size-9 place-items-center rounded-full bg-obsidian text-paper">
            <ArrowLeft className="size-4" />
          </RippleButton>
          <RippleButton type="button" aria-label="Scroll right" onClick={() => scrollBy(1)} className="grid size-9 place-items-center rounded-full bg-obsidian text-paper">
            <ArrowRight className="size-4" />
          </RippleButton>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────────────── 010 · FAQ ───────────────────────────────── */

const FAQS = [
  {
    q: "Is PAYZEN a custodial wallet?",
    a: "No. PAYZEN is self-custody. Your keys are generated and stored on your device, and PAYZEN never has access to them or to your recovery phrase. That also means only you can recover your wallet, so back up your phrase offline.",
  },
  {
    q: "Which networks and assets are supported?",
    a: "Ethereum, Base, Arbitrum, Polygon, Solana and Bitcoin, including stablecoins such as USDC and USDT and major assets on each network. More networks will be added over time.",
  },
  {
    q: "What happens if I lose my phone?",
    a: "Install PAYZEN on a new device and restore your wallet with your recovery phrase. From the Security Center on any signed-in device you can also end sessions on the lost one.",
  },
  {
    q: "How does Transaction Copilot work?",
    a: "Before you sign, Copilot reads the request's details (recipient, amounts, permissions and fees) and explains them in plain language, flagging anything unusual such as unlimited approvals or look-alike addresses.",
  },
  {
    q: "Does PAYZEN charge fees?",
    a: "Network fees go to the blockchain, not to PAYZEN, and are always shown in your currency before you confirm. Any swap or bridge provider fee is shown separately in the route details.",
  },
];

export function FaqSection() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="bg-canvas py-24 sm:py-32">
      <SectionHeading index="010" label="FAQs" title="Common questions" className="px-6" />
      <div className="mx-auto mt-14 max-w-3xl space-y-2.5 px-6">
        {FAQS.map((f, i) => {
          const isOpen = open === i;
          return (
            <Reveal key={f.q} delay={i * 0.04}>
              <div
                className={cn(
                  "rounded-[1.5rem] transition-[background-color,box-shadow] duration-300",
                  isOpen ? "bg-card shadow-[var(--shadow-card)] ring-1 ring-emerald/25" : "bg-mist-strong/70",
                )}
              >
                <RippleButton
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`faq-${i}`}
                  onClick={() => setOpen(isOpen ? -1 : i)}
                  className="flex w-full items-center gap-4 px-5 py-5 text-left"
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-card font-mono text-[11px] text-ink-muted ring-1 ring-ink/10">{i + 1}</span>
                  <span className="flex-1 text-[16px] font-medium tracking-snug text-ink">{f.q}</span>
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-full transition-colors", isOpen ? "bg-card text-ink ring-1 ring-ink/15" : "bg-obsidian text-paper")}>
                    {isOpen ? <X className="size-4" /> : <Plus className="size-4" />}
                  </span>
                </RippleButton>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={`faq-${i}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.35, ease: [0.44, 0, 0.56, 1] }}
                      className="overflow-hidden"
                    >
                      <p className="max-w-2xl px-5 pb-6 pl-[3.75rem] text-[14px] leading-[1.5] tracking-snug text-ink-soft">{f.a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </Reveal>
          );
        })}
        <p className="pt-6 text-center text-[15px] text-ink-soft">
          Have another question?{" "}
          <Link href="/support" className="group inline-flex items-center gap-1 font-semibold text-ink">
            Visit support <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </p>
      </div>
    </section>
  );
}

/* ───────────────────────────────── CTA + footer ───────────────────────────────── */

export function ClosingSection() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "");
    const message = String(data.get("message") ?? "").trim();
    if (!name) return setError("Tell us your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Enter a valid email address.");
    if (!message) return setError("Add a short message.");
    setError(null);
    setSent(true);
  };

  const field =
    "w-full rounded-[14px] bg-white/[0.12] px-4 text-[16px] text-paper placeholder:text-paper/65 outline-none ring-1 ring-white/15 transition-shadow focus:ring-2 focus:ring-emerald/70";

  return (
    <footer className="relative isolate overflow-hidden bg-[linear-gradient(180deg,var(--pz-footer-top)_0%,var(--pz-footer-mid)_30%,var(--pz-footer-low)_62%,var(--pz-footer-end)_80%)] text-paper">
      {/* One continuous backdrop for card AND footer: flowing silk that melts into black, so there is no seam */}
      <WaveBackdrop className="-z-20" />
      {/* join the previous section on top, and settle to solid dark under the footer text */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-32 bg-gradient-to-b from-canvas to-transparent" />

      {/* CTA: frosted card floating over the waves */}
      <div className="relative px-5 pt-6 md:pt-20">
        <Reveal className="pz-flow-border relative mx-auto w-full max-w-[42.5rem] overflow-hidden rounded-[4rem] border border-white/35 bg-[linear-gradient(165deg,rgb(16_19_19/0.5),rgb(16_19_19/0.36))] px-6 pb-14 pt-11 text-center shadow-[0_50px_120px_-40px_rgb(0_0_0/0.65),inset_0_1px_0_rgb(255_255_255/0.35)] backdrop-blur-2xl md:rounded-[7.5rem] md:px-[3.75rem] md:pb-[4.5rem]">
          <RingBadge />
          <h2 className="mx-auto mt-5 max-w-[35rem] text-balance text-[26px] font-medium leading-[1.1] md:text-[32px] tracking-heading text-paper">
            Your money is moving. Are you in control?
          </h2>
          <p className="mx-auto mt-4 max-w-[25rem] text-balance text-[16px] leading-[1.35] tracking-snug text-paper/75 md:text-[18px]">
            Create your PAYZEN wallet in minutes, or leave a note and we&apos;ll keep you posted on launch.
          </p>

          <AnimatePresence mode="wait" initial={false}>
            {sent ? (
              <motion.p
                key="sent"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                role="status"
                className="mx-auto mt-10 max-w-md rounded-2xl bg-obsidian/80 px-5 py-5 text-[15px] text-paper"
              >
                <Check className="mr-1.5 inline size-4 text-emerald" /> Thanks, you&apos;re on the list. (Frontend demo: nothing was sent or stored.)
              </motion.p>
            ) : (
              <motion.form key="form" onSubmit={submit} noValidate className="mt-10 space-y-2 text-left" exit={{ opacity: 0 }}>
                <label htmlFor="cta-name" className="sr-only">
                  Your name
                </label>
                <input id="cta-name" name="name" autoComplete="name" placeholder="Your name*" className={cn(field, "h-12")} />
                <label htmlFor="cta-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="cta-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="Your email address*"
                  aria-invalid={!!error}
                  aria-describedby={error ? "cta-error" : undefined}
                  className={cn(field, "h-12")}
                />
                <label htmlFor="cta-chains" className="sr-only">
                  Networks you use
                </label>
                <input id="cta-chains" name="chains" placeholder="Which networks do you use? (optional)" className={cn(field, "h-12")} />
                <label htmlFor="cta-message" className="sr-only">
                  Message
                </label>
                <textarea id="cta-message" name="message" rows={4} placeholder="What would you like PAYZEN to do for you?*" className={cn(field, "h-[7.5rem] resize-none py-3")} />
                {error && (
                  <p id="cta-error" role="alert" className="px-1 text-[14px] text-[#ffb4a8]">
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-6 pt-6">
                  <SendRequestCta />
                  <CreateWalletCta href="/onboarding/create" />
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </Reveal>
      </div>

      {/* Footer links sit on the same backdrop, already faded to black */}
      <div className="relative">
        <div className="relative mx-auto w-[min(100%-2.5rem,80rem)] pt-[79px]">
          <FounderContact />
          <nav aria-label="Footer" className="flex flex-wrap justify-between gap-x-8 gap-y-3 pt-6 text-[16px] tracking-snug text-paper">
            {[
              ["Wallet", "/dashboard"],
              ["Payments", "/payments"],
              ["Security", "/security"],
              ["Copilot", "/copilot"],
              ["Support", "/support"],
              ["Terms", "/legal/terms"],
              ["Privacy", "/legal/privacy"],
            ].map(([label, href]) => (
              <Link key={href} href={href} className="transition-colors hover:text-mint">
                {label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="relative mx-auto grid w-[min(100%-2.5rem,80rem)] items-center gap-8 pb-10 pt-16 text-[14px] text-paper/60 md:grid-cols-[1fr_auto_1fr] md:pt-28">
          <div className="order-2 space-y-1.5 md:order-1">
            <p>© PAYZEN 2026 · Your Money. Your Control.</p>
            <p className="inline-flex items-center gap-1.5 text-[13px] text-paper/45">
              <Eye className="size-3.5" /> Demo build: no real funds or accounts
            </p>
          </div>
          <div className="order-1 flex justify-center md:order-2">
            <FooterWordmark />
          </div>
          <p className="order-3 inline-flex items-center gap-2.5 md:justify-self-end">
            Created by
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/founder/jen.jpg" alt="" width={28} height={28} className="size-7 rounded-full object-cover ring-1 ring-white/25" />
            <span className="font-medium text-paper">{FOUNDER.name}</span>
          </p>
        </div>
      </div>
    </footer>
  );
}

/** Slowly turning text ring around the PAYZEN mark (the template's seal badge). */
function RingBadge() {
  return (
    <div className="relative mx-auto grid size-20 place-items-center">
      <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full animate-[spin_28s_linear_infinite] motion-reduce:animate-none">
        <defs>
          <path id="pz-ring" d="M50,50 m-40,0 a40,40 0 1,1 80,0 a40,40 0 1,1 -80,0" />
        </defs>
        <text fill="rgb(245 247 246 / 0.8)" fontSize="7.6" letterSpacing="2.2" fontWeight="500" style={{ fontFamily: "var(--font-sans)" }}>
          <textPath href="#pz-ring">PAYZEN · YOUR MONEY · YOUR CONTROL · </textPath>
        </text>
      </svg>
      <span className="relative grid size-[42px] place-items-center rounded-full bg-obsidian/85 ring-1 ring-white/25">
        <PayzenMark theme="dark" className="size-6" />
      </span>
    </div>
  );
}

/** Animated PAYZEN logo plus a wordmark with light flowing through (and glowing behind) the letters. */
function FooterWordmark() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -15% 0px" });
  return (
    <div
      ref={ref}
      className="relative flex items-center gap-[0.12em] text-[clamp(2.4rem,5.4vw,4.2rem)] font-semibold leading-none"
    >
      <PayzenLogoReveal
        theme="dark"
        wordmark={false}
        replayKey={inView ? "in" : "out"}
        className="relative size-[0.95em] shrink-0"
        markClassName="absolute left-1/2 top-1/2 h-[1.7em] w-[3.97em] max-w-none -translate-x-1/2 -translate-y-1/2 sm:h-[1.7em]"
      />
      <span className="relative tracking-[0.045em]">
        <span aria-hidden className="pz-wordmark-glow pointer-events-none absolute inset-0 select-none">
          PAYZEN
        </span>
        <span className="pz-wordmark-fill relative">PAYZEN</span>
      </span>
    </div>
  );
}
