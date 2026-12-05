"use client";

import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import { cn } from "@/lib/utils";

/**
 * Light / dark switch: the Magic UI AnimatedThemeToggler (circular reveal from the button).
 * It toggles the `dark` class on <html> and remembers the choice; a tiny boot script in the
 * layout re-applies it before first paint so there is no flash.
 *  - tone "surface": for light/dark page surfaces (cards, headers)
 *  - tone "pill": for the dark floating nav pill
 */
export function ThemeToggle({ tone = "surface", className }: { tone?: "surface" | "pill"; className?: string }) {
  return (
    <AnimatedThemeToggler
      aria-label="Toggle light or dark theme"
      title="Toggle theme"
      duration={500}
      className={cn(
        "grid size-10 shrink-0 cursor-pointer place-items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-emerald/60 [&_svg]:size-[18px]",
        tone === "pill" ? "text-paper hover:bg-white/10" : "bg-card text-ink ring-1 ring-ink/10 hover:bg-mist",
        className,
      )}
    />
  );
}
