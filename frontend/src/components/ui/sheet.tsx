"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useHydrated } from "@/hooks/use-hydrated";
import { cn } from "@/lib/utils";

/**
 * Sheet: bottom sheet on mobile, centred dialog on desktop.
 * Focus is moved into the panel on open, Escape closes, focus is trapped
 * with Tab, and focus returns to the opener on close.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  dismissible = true,
  bare = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  dismissible?: boolean;
  /** Render children as-is (no header, background or padding), e.g. for a card. Title stays as an accessible label. */
  bare?: boolean;
}) {
  const hydrated = useHydrated();
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  // Callers usually pass an inline onClose. Reading it through a ref keeps the effect below from
  // re-running on every parent render, which would pull focus out of the field being typed in.
  const close = useRef({ onClose, dismissible });
  useEffect(() => {
    close.current = { onClose, dismissible };
  });

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = setTimeout(() => panel.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && close.current.dismissible) close.current.onClose();
      if (e.key === "Tab" && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [open]);

  if (!hydrated) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
          <motion.div
            className="absolute inset-0 bg-obsidian/35 backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={dismissible ? onClose : undefined}
            aria-hidden
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className={cn(
              "relative flex max-h-[92dvh] w-full flex-col outline-none",
              bare
                ? "max-w-[586px] overflow-y-auto rounded-[30px]"
                : "overflow-hidden rounded-t-[2rem] bg-canvas shadow-[var(--shadow-float)] sm:rounded-[2rem]",
              !bare && size === "sm" && "sm:max-w-md",
              !bare && size === "md" && "sm:max-w-lg",
              !bare && size === "lg" && "sm:max-w-2xl",
            )}
          >
            {bare ? (
              <>
                <h2 id={titleId} className="sr-only">
                  {title}
                </h2>
                {description && <p className="sr-only">{description}</p>}
                {dismissible && (
                  <RippleButton
                    type="button"
                    onClick={onClose}
                    aria-label="Close"
                    className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-full bg-black/45 text-white backdrop-blur hover:bg-black/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald"
                  >
                    <X className="size-5" />
                  </RippleButton>
                )}
                {children}
              </>
            ) : (
              <>
            <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-5">
              <span className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-ink/15 sm:hidden" aria-hidden />
              <div className="min-w-0 pt-2 sm:pt-0">
                <h2 id={titleId} className="text-[20px] font-medium tracking-snug text-ink">
                  {title}
                </h2>
                {description && <p className="mt-1 text-[14px] text-ink-muted">{description}</p>}
              </div>
              {dismissible && (
                <RippleButton type="button" onClick={onClose} aria-label="Close" className="-mr-2 mt-1 grid size-10 shrink-0 place-items-center rounded-full text-ink-soft hover:bg-ink/5">
                  <X className="size-5" />
                </RippleButton>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">{children}</div>
            {footer && <div className="border-t border-line bg-canvas px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">{footer}</div>}
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
