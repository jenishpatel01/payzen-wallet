"use client";

import { useEffect, useId, useRef, useState, type ClipboardEvent, type ReactNode, type Ref } from "react";
import { AnimatePresence, motion, useAnimationControls, useReducedMotionConfig } from "framer-motion";
import { Check, Clock3, TriangleAlert } from "lucide-react";
import { LiquidGlass } from "@/components/ui/glass-otp-utils/liquid-glass";
import { sanitizeOtp, type OtpCharset } from "@/components/ui/glass-otp-utils/sanitize";
import { useActiveIndicator } from "@/components/ui/glass-otp-utils/use-active-indicator";
import { cn } from "@/lib/utils";

export type GlassOTPStatus = "idle" | "verifying" | "success" | "error" | "expired";

export interface GlassOTPProps {
  /** Number of characters. Default 6. */
  length?: number;
  /** Controlled value. Leave out to let the field keep its own. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Called once each time the code becomes complete (typed or pasted). */
  onComplete?: (value: string) => void;
  /** What the server said. "verifying", "success" and "expired" lock the field. */
  status?: GlassOTPStatus;
  /** Shown under the slots and announced to screen readers (error, expiry, hint). */
  message?: ReactNode;
  disabled?: boolean;
  /** Show dots instead of the characters. */
  mask?: boolean;
  charset?: OtpCharset;
  /** Accessible name of the field. */
  label?: string;
  id?: string;
  name?: string;
  autoFocus?: boolean;
  tone?: "light" | "dark";
  className?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * PAYZEN's one-time-code field. One real <input> (so autofill from SMS or email, paste, password
 * managers and screen readers all work) drawn as glass slots with a lens that follows the caret.
 * It only collects the code: checking it, expiry, resend cooldowns and attempt limits stay on
 * the server, and the result comes back through `status`.
 */
export function GlassOTP({
  length = 6,
  value: controlled,
  defaultValue = "",
  onChange,
  onComplete,
  status = "idle",
  message,
  disabled = false,
  mask = false,
  charset = "numeric",
  label = "One-time code",
  id,
  name,
  autoFocus,
  tone = "light",
  className,
  ref,
}: GlassOTPProps) {
  const [own, setOwn] = useState(() => sanitizeOtp(defaultValue, charset, length));
  const value = controlled !== undefined ? sanitizeOtp(controlled, charset, length) : own;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const completed = useRef<string | null>(null);
  const reduce = useReducedMotionConfig();
  const shake = useAnimationControls();
  const locked = disabled || status === "verifying" || status === "success" || status === "expired";
  const { index: active, bind } = useActiveIndicator(length, value.length);
  const autoId = useId();
  const inputId = id ?? `otp-${autoId}`;
  const messageId = `${inputId}-message`;

  const set = (next: string) => {
    if (locked) return;
    const clean = sanitizeOtp(next, charset, length);
    if (controlled === undefined) setOwn(clean);
    onChange?.(clean);
    if (clean.length < length) completed.current = null;
    else if (completed.current !== clean) {
      completed.current = clean;
      onComplete?.(clean);
    }
  };

  // A wrong code: shake the row once (not with reduced motion) and allow the same code again.
  useEffect(() => {
    if (status !== "error") return;
    completed.current = null;
    if (!reduce) void shake.start({ x: [0, -8, 8, -5, 5, 0], transition: { duration: 0.38 } });
  }, [status, reduce, shake]);

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    set(e.clipboardData.getData("text"));
  };

  const keepCaretAtEnd = () => {
    const el = inputRef.current;
    if (el) el.setSelectionRange(el.value.length, el.value.length);
  };

  const icon = status === "success" ? <Check className="size-4" /> : status === "error" ? <TriangleAlert className="size-4" /> : status === "expired" ? <Clock3 className="size-4" /> : null;

  return (
    <div className={cn("w-full", className)} data-status={status}>
      <motion.div animate={shake} className="relative">
        <input
          ref={(el) => {
            inputRef.current = el;
            if (typeof ref === "function") ref(el);
            else if (ref) ref.current = el;
          }}
          id={inputId}
          name={name}
          value={value}
          type={mask ? "password" : "text"}
          inputMode={charset === "numeric" ? "numeric" : "text"}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          disabled={locked}
          aria-label={label}
          aria-invalid={status === "error" || undefined}
          aria-describedby={message ? messageId : undefined}
          onChange={(e) => set(e.target.value)}
          onPaste={onPaste}
          onSelect={keepCaretAtEnd}
          onFocus={bind.onFocus}
          onBlur={bind.onBlur}
          className="absolute inset-0 z-10 h-full w-full cursor-text rounded-2xl bg-transparent text-transparent caret-transparent opacity-0 outline-none disabled:cursor-not-allowed"
        />
        <div aria-hidden className="flex justify-between gap-2" data-testid="otp-slots">
          {Array.from({ length }, (_, i) => {
            const ch = value[i];
            const isActive = active === i && !locked;
            return (
              <LiquidGlass
                key={i}
                tone={tone}
                data-slot={i}
                data-filled={ch ? "true" : "false"}
                data-active={isActive ? "true" : "false"}
                className={cn(
                  "relative grid h-14 min-w-0 flex-1 place-items-center rounded-2xl text-[24px] font-medium tabular-nums transition-[box-shadow,opacity] duration-200",
                  tone === "dark" ? "text-paper" : "text-ink",
                  status === "error" && "pz-glass-error",
                  status === "success" && "pz-glass-success",
                  (status === "expired" || disabled) && "opacity-55",
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId={`${inputId}-lens`}
                    className="pz-glass-lens absolute inset-0 rounded-2xl"
                    transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38, mass: 0.6 }}
                  />
                )}
                <AnimatePresence initial={false} mode="popLayout">
                  {ch ? (
                    <motion.span
                      key={`${i}-${ch}`}
                      initial={reduce ? false : { y: 8, opacity: 0, filter: "blur(4px)" }}
                      animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
                      exit={reduce ? undefined : { opacity: 0 }}
                      transition={{ duration: 0.16 }}
                      className="relative"
                    >
                      {mask ? "•" : ch}
                    </motion.span>
                  ) : isActive ? (
                    <span className={cn("relative h-6 w-[2px] rounded-full bg-emerald", !reduce && "pz-otp-caret")} />
                  ) : null}
                </AnimatePresence>
                {status === "verifying" && <span className={cn("absolute inset-0 rounded-2xl", reduce ? "bg-mint/20" : "pz-otp-scan")} />}
              </LiquidGlass>
            );
          })}
        </div>
      </motion.div>
      <div id={messageId} aria-live="polite" className="mt-3 flex min-h-5 items-center gap-1.5 text-[13px]">
        {message ? (
          <span className={cn("inline-flex items-center gap-1.5", status === "error" ? "text-danger" : status === "success" ? "text-emerald-deep" : status === "expired" ? "text-warning" : "text-ink-muted")}>
            {icon}
            {message}
          </span>
        ) : null}
      </div>
    </div>
  );
}
