"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Info, ShieldAlert, TriangleAlert, X } from "lucide-react";
import { useToasts, type ToastTone } from "@/lib/store/toast";
import { cn } from "@/lib/utils";

const ICON: Record<ToastTone, typeof Info> = {
  success: CheckCircle2,
  info: Info,
  warning: TriangleAlert,
  danger: ShieldAlert,
};

const TINT: Record<ToastTone, string> = {
  success: "text-emerald",
  info: "text-[#8fc4e0]",
  warning: "text-[#e8b04b]",
  danger: "text-[#f0848a]",
};

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-24 z-[80] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end md:pr-6"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const Icon = ICON[t.tone];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
              role="status"
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl bg-obsidian px-4 py-3.5 text-paper ring-1 ring-white/10 shadow-[0_20px_50px_-20px_rgb(16_19_19/0.7)]"
            >
              <Icon className={cn("mt-0.5 size-[18px] shrink-0", TINT[t.tone])} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{t.title}</p>
                {t.description && <p className="mt-0.5 text-[13px] text-silver">{t.description}</p>}
              </div>
              <RippleButton
                type="button"
                onClick={() => dismiss(t.id)}
                className="-mr-1 grid size-7 place-items-center rounded-full text-silver hover:bg-white/10 hover:text-paper"
                aria-label="Dismiss notification"
              >
                <X className="size-4" />
              </RippleButton>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
