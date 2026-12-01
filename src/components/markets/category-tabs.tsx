"use client";

import { motion } from "framer-motion";
import { useId } from "react";
import { cn } from "@/lib/utils";

/** Horizontally scrolling category chips (Trending, Gainers, Meme, Layer 1, ...). */
export function MarketCategoryTabs<T extends string>({ value, onChange, tabs, label = "Market category", counts }: { value: T; onChange: (v: T) => void; tabs: readonly { value: T; label: string }[]; label?: string; counts?: Partial<Record<T, number>> }) {
  const id = useId();
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1 [mask-image:linear-gradient(to_right,black_calc(100%-40px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div role="tablist" aria-label={label} className="flex w-max gap-1.5 pr-8">
        {tabs.map((t) => {
          const active = t.value === value;
          const n = counts?.[t.value];
          return (
            <button
              key={t.value}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => onChange(t.value)}
              className={cn(
                "relative h-9 whitespace-nowrap rounded-full px-4 text-[13.5px] font-medium tracking-snug transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald/60",
                active ? "text-paper" : "bg-mist text-ink-soft hover:text-ink",
              )}
            >
              {active && <motion.span layoutId={`mtab-${id}`} className="absolute inset-0 rounded-full bg-obsidian" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
              <span className="relative">
                {t.label}
                {n != null && <span className={cn("ml-1.5 tabular text-[11.5px]", active ? "text-silver" : "text-ink-muted")}>{n}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
