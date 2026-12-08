import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { PayzenLockup } from "@/components/brand/payzen-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";

/** Simple long-form page shell for support and legal content. */
export function ContentPage({ eyebrow, title, intro, children }: { eyebrow: string; title: string; intro: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" aria-label="PAYZEN Wallet home">
          <PayzenLockup />
        </Link>
        <div className="flex items-center gap-3">
          <Link href="/" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-soft hover:text-ink">
            <ArrowLeft className="size-4" /> Home
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-emerald-deep">{eyebrow}</p>
        <h1 className="mt-2 text-[clamp(2.2rem,5vw,3.5rem)] font-medium leading-[1.05] tracking-display text-ink">{title}</h1>
        <p className="mt-4 text-[17px] leading-relaxed text-ink-soft">{intro}</p>
        <div className="mt-10 space-y-8 text-[15px] leading-relaxed text-ink-soft [&_h2]:text-[20px] [&_h2]:font-medium [&_h2]:tracking-snug [&_h2]:text-ink">{children}</div>
      </main>
    </div>
  );
}
