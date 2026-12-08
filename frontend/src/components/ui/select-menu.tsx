"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { GooeyMenu } from "@/components/ui/gooey-menu";
import { cn } from "@/lib/utils";

/**
 * SelectMenu: every dropdown choice in PAYZEN uses the EasyUI Gooey Menu
 * (liquid drop-down with spring physics) instead of the browser's native <select>.
 *
 *  - field: full-width form field (wallet, network, currency ...)
 *  - chip:  compact filter pill (Activity filters)
 *  - mini:  small pill inside a card (swap network)
 *  - token: asset picker pill with a leading badge (swap token)
 */
export interface SelectMenuOption<T extends string = string> {
  value: T;
  label: string;
}

const SIZES = {
  field: { trigger: "h-12 rounded-full px-5 text-[15px]", block: true, width: 0 },
  chip: { trigger: "h-9 rounded-full px-3.5 text-[13px]", block: false, width: 200 },
  mini: { trigger: "h-8 rounded-full px-3 text-[12.5px]", block: false, width: 176 },
  token: { trigger: "h-10 rounded-full pl-1.5 pr-3 text-[15px] font-semibold", block: false, width: 150 },
} as const;

export function SelectMenu<T extends string>({
  value,
  onChange,
  options,
  id,
  label,
  size = "field",
  leading,
  align,
  disabled,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectMenuOption<T>[];
  /** id for the trigger so a <label htmlFor> names the control */
  id?: string;
  /** accessible name when there is no visible <label> */
  label?: string;
  size?: keyof typeof SIZES;
  /** content before the label inside the trigger (e.g. a token badge) */
  leading?: ReactNode;
  align?: "start" | "center" | "end";
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const cfg = SIZES[size];
  const labels = useMemo(() => options.map((o) => o.label), [options]);
  const current = options.find((o) => o.value === value)?.label ?? labels[0] ?? "";

  return (
    <div className={cn(cfg.block ? "w-full" : "inline-flex", "relative", open ? "z-50" : "z-10", disabled && "pointer-events-none opacity-50", className)}>
      <GooeyMenu
        block={cfg.block}
        options={labels}
        value={current}
        width={cfg.width || 220}
        align={align ?? (cfg.block ? "start" : "end")}
        triggerId={id}
        // Without a visible <label>, the name starts with what the trigger shows (WCAG 2.5.3).
        triggerLabel={id || !label ? undefined : `${current} (${label})`}
        onOpenChange={setOpen}
        onSelect={(_, index) => {
          const next = options[index];
          if (next) onChange(next.value);
        }}
        trigger={
          <span className="flex w-full min-w-0 items-center justify-between gap-2 font-medium text-paper">
            <span className="flex min-w-0 items-center gap-2">
              {leading}
              <span className="truncate">{current}</span>
            </span>
            <ChevronDown className={cn("size-4 shrink-0 text-silver transition-transform duration-300", open && "rotate-180")} aria-hidden />
          </span>
        }
        triggerClassName={cn("w-full dark:ring-1 dark:ring-white/10", cfg.trigger)}
      />
    </div>
  );
}
