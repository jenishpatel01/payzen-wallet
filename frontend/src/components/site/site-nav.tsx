"use client";
import { RippleLink } from "@/components/ui/ripple-button";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { motion } from "framer-motion";
import { Menu, X } from "lucide-react";
import { PayzenMark } from "@/components/brand/payzen-mark";
import { GooeyMenu } from "@/components/ui/gooey-menu";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { navEnter } from "@/lib/motion";
import { useIntro } from "./intro";

const LINKS: { label: string; href: string }[] = [
  { label: "Wallet", href: "/#capabilities" },
  { label: "How it works", href: "/#process" },
  { label: "Security", href: "/#protection" },
  { label: "Networks", href: "/#networks" },
  { label: "FAQ", href: "/#faq" },
  { label: "Sign in", href: "/login" },
];

/**
 * Template navigation: centred floating cluster: round logo button, a dark
 * "Menu" pill whose panel drops below (EasyUI GooeyMenu metaball morph), and a
 * light CTA pill. Drops in from −40px exactly like the template.
 */
export function SiteNav() {
  const router = useRouter();
  const { ready } = useIntro();
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Template blurs the page behind the open menu */}
      <motion.div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-40 bg-ink/10 backdrop-blur-md"
        initial={false}
        animate={{ opacity: open ? 1 : 0 }}
        transition={{ duration: 0.35 }}
      />
      <motion.header
        className="fixed inset-x-0 top-4 z-50 flex justify-center px-4 sm:top-6"
        initial={{ opacity: 0.001, y: -40 }}
        animate={ready ? { opacity: 1, y: 0 } : undefined}
        transition={navEnter}
      >
        <nav aria-label="Main" className="flex items-start gap-1.5">
          <RippleLink
            href="/"
            aria-label="PAYZEN home"
            className="grid size-12 shrink-0 place-items-center rounded-full bg-obsidian/85 shadow-[0_8px_24px_-12px_rgb(16_19_19/0.6)] ring-1 ring-white/10 backdrop-blur-md transition-transform duration-300 hover:scale-105"
          >
            <PayzenMark theme="dark" className="size-6" />
          </RippleLink>
          <div className="flex items-start rounded-full bg-obsidian/85 p-1 shadow-[0_8px_24px_-12px_rgb(16_19_19/0.6)] ring-1 ring-white/10 backdrop-blur-md">
            <GooeyMenu
              options={LINKS.map((l) => l.label)}
              open={open}
              onOpenChange={setOpen}
              onSelect={(label) => {
                const link = LINKS.find((l) => l.label === label);
                if (link) router.push(link.href);
              }}
              width={248}
              trigger={
                <span className="flex items-center gap-2 text-[15px] font-medium text-paper">
                  {open ? <X className="size-4" /> : <Menu className="size-4" />}
                  Menu
                </span>
              }
              triggerLabel="Site menu"
              triggerClassName="h-10 rounded-full px-4"
            />
            <RippleLink
              href="/onboarding/create"
              className="ml-1 flex h-10 items-center rounded-full bg-paper px-4 text-[15px] font-medium text-obsidian transition-colors hover:bg-white"
            >
              Create wallet
            </RippleLink>
            <ThemeToggle tone="pill" className="ml-0.5" />
          </div>
        </nav>
      </motion.header>
    </>
  );
}
