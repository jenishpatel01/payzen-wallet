"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Lock } from "lucide-react";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { PayzenLogoReveal } from "@/components/brand/payzen-logo-reveal";
import { PayzenLockup } from "@/components/brand/payzen-mark";
import { templateSpring } from "@/lib/motion";
import { BACKEND_ENABLED } from "@/lib/api/client";

/** Auth / onboarding frame: template squircle brand panel + form column. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden p-4 lg:block">
        <div className="pz-tile relative flex h-full flex-col overflow-hidden rounded-[2.5rem] p-10 text-paper">
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_110%,rgb(0_201_135/0.25),transparent_70%)]" />
          <Link href="/" className="relative w-fit" aria-label="PAYZEN Wallet home">
            <PayzenLockup theme="dark" />
          </Link>
          <div className="relative flex flex-1 items-center justify-center">
            <PayzenLogoReveal theme="dark" wordmark={false} skipReveal markClassName="h-auto w-[min(26rem,80%)] max-w-none sm:h-auto" />
          </div>
          <div className="relative">
            <p className="text-[clamp(2rem,3vw,2.75rem)] font-semibold leading-[1.02] tracking-display">
              <span className="pz-iridescent-text animate-[pz-iridescent_10s_linear_infinite]">Your Money.</span>
              <br />
              Your Control.
            </p>
            <p className="mt-3 flex items-center gap-2 text-[13px] text-silver">
              <Lock className="size-3.5" /> Keys are created and kept on your device. PAYZEN never sees them.
            </p>
          </div>
        </div>
      </aside>
      <main className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link href="/" className="lg:hidden" aria-label="PAYZEN Wallet home">
            <PayzenLockup compact />
          </Link>
          <div className="ml-auto flex items-center gap-3">
            <Link href="/" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft hover:text-ink">
              <ArrowLeft className="size-4" /> Back to site
            </Link>
            <ThemeToggle />
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center py-10">
          <motion.div initial={{ opacity: 0.001, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={templateSpring} className="w-full max-w-[420px]">
            {children}
          </motion.div>
        </div>
        <p className="text-center text-[12px] text-ink-muted">{BACKEND_ENABLED ? "Live build on testnets: real accounts and wallets, test tokens only. Mainnet is off." : "Demo build: no real accounts are created and nothing is sent."}</p>
      </main>
    </div>
  );
}

export function AuthHeading({ eyebrow, title, sub }: { eyebrow?: string; title: string; sub?: ReactNode }) {
  return (
    <div className="mb-7">
      {eyebrow && <p className="mb-2 text-[12px] font-medium uppercase tracking-[0.12em] text-emerald-deep">{eyebrow}</p>}
      <h1 className="text-[clamp(1.9rem,4vw,2.5rem)] font-medium leading-[1.05] tracking-display text-ink">{title}</h1>
      {sub && <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{sub}</p>}
    </div>
  );
}

/** Onboarding progress dots */
export function OnboardingSteps({ current, live = false }: { current: number; live?: boolean }) {
  const labels = live ? ["Create", "Back up", "Verify", "Secure"] : ["Create", "Back up", "Verify", "PIN", "Biometrics"];
  return (
    <ol className="mb-8 flex items-center gap-1.5" aria-label={`Step ${current + 1} of ${labels.length}`}>
      {labels.map((l, i) => (
        <li key={l} className="flex-1" aria-current={i === current ? "step" : undefined}>
          <span className={`block h-1 rounded-full ${i <= current ? "bg-obsidian" : "bg-ink/10"}`} />
          <span className={`mt-1.5 block text-[11px] ${i === current ? "font-medium text-ink" : "text-ink-muted"}`}>{l}</span>
        </li>
      ))}
    </ol>
  );
}
