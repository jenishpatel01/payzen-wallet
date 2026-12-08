"use client";
import { RippleButton } from "@/components/ui/ripple-button";

import {
  Children,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useRef,
  type ChangeEvent,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { Inbox } from "lucide-react";
import type { RiskLevel, TxStatus } from "@/lib/types";
import { SelectMenu, type SelectMenuOption } from "@/components/ui/select-menu";
import { cn } from "@/lib/utils";

/* ─────────────── Card surfaces (template squircles) ─────────────── */

export function Card({ className, tone = "mist", ...props }: HTMLAttributes<HTMLDivElement> & { tone?: "mist" | "white" | "dark" }) {
  return (
    <div
      className={cn(
        "rounded-[var(--radius-card)]",
        tone === "mist" && "bg-mist",
        tone === "white" && "bg-card shadow-[var(--shadow-card)]",
        tone === "dark" && "pz-tile text-paper",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ title, subtitle, action, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4", className)}>
      <div className="min-w-0">
        <h2 className="text-[17px] font-medium tracking-snug text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[13px] text-ink-muted">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ─────────────── Form controls ─────────────── */

const fieldBase =
  "w-full rounded-2xl bg-card px-4 text-[15px] tracking-snug text-ink placeholder:text-ink-muted/80 outline-none ring-1 ring-ink/10 transition-shadow focus:ring-2 focus:ring-emerald/55 disabled:opacity-60 aria-[invalid=true]:ring-danger/60";

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  className,
  trailing,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
  className?: string;
  trailing?: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {(label || trailing) && (
        <div className="flex items-center justify-between gap-2">
          {label && (
            <label htmlFor={htmlFor} className="text-[13px] font-medium tracking-snug text-ink-soft">
              {label}
            </label>
          )}
          {trailing}
        </div>
      )}
      {children}
      {error ? (
        <p role="alert" className="text-[12.5px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[12.5px] text-ink-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(fieldBase, "h-12", className)} {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(fieldBase, "min-h-24 resize-none py-3", className)} {...props} />;
});

/** Collect <option> children (including inside fragments and arrays) as menu options. */
function collectOptions(children: ReactNode, out: SelectMenuOption[]) {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const el = c as ReactElement<{ value?: string | number; children?: ReactNode }>;
    if (el.type === "option") {
      const label = Children.toArray(el.props.children).join("");
      out.push({ value: String(el.props.value ?? label), label });
    } else if (el.props?.children) collectOptions(el.props.children, out);
  });
}

/**
 * Select keeps the familiar <select>/<option> API but renders the EasyUI Gooey Menu
 * (see ui/select-menu.tsx) instead of the browser's native dropdown.
 */
export function Select({ className, children, value, onChange, id, disabled, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  const options: SelectMenuOption[] = [];
  collectOptions(children, options);
  return (
    <SelectMenu
      id={id}
      label={props["aria-label"]}
      value={String(value ?? options[0]?.value ?? "")}
      options={options}
      disabled={disabled}
      className={className}
      onChange={(v) => onChange?.({ target: { value: v }, currentTarget: { value: v } } as unknown as ChangeEvent<HTMLSelectElement>)}
    />
  );
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  tone = "light",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  tone?: "light" | "dark";
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className={cn("text-[15px] font-medium tracking-snug", tone === "dark" ? "text-paper" : "text-ink")}>
          {label}
        </label>
        {description && <p className={cn("mt-0.5 text-[13px]", tone === "dark" ? "text-silver" : "text-ink-muted")}>{description}</p>}
      </div>
      <RippleButton
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50",
          checked ? (tone === "dark" ? "bg-white/15" : "bg-obsidian") : tone === "dark" ? "bg-white/10" : "bg-ink/15",
        )}
      >
        <motion.span
          className={cn("absolute top-1 left-1 size-5 rounded-full shadow-sm", checked ? "bg-emerald" : "bg-white")}
          animate={{ x: checked ? 20 : 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 34 }}
        />
      </RippleButton>
    </div>
  );
}

/** Segmented control (template pill toggles, e.g. Monthly / Annually). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = "md",
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly { value: T; label: ReactNode }[] | readonly T[];
  className?: string;
  size?: "sm" | "md";
  label: string;
}) {
  const id = useId();
  const items = (options as readonly (T | { value: T; label: ReactNode })[]).map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex rounded-full bg-mist p-1", className)}>
      {items.map((o) => {
        const active = o.value === value;
        return (
          <RippleButton
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "relative rounded-full font-medium tracking-snug transition-colors",
              size === "sm" ? "h-7 px-3 text-[12.5px]" : "h-9 px-4 text-[13.5px]",
              active ? "text-paper" : "text-ink-soft hover:text-ink",
            )}
          >
            {active && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-full bg-obsidian" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
            <span className="relative">{o.label}</span>
          </RippleButton>
        );
      })}
    </div>
  );
}

/* ─────────────── Status & badges ─────────────── */

export function Pill({ className, tone = "neutral", children }: { className?: string; tone?: "neutral" | "emerald" | "danger" | "warning" | "dark" | "info"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-medium tracking-snug",
        tone === "neutral" && "bg-ink/[0.06] text-ink-soft",
        // Tints mixed with the card colour, not see-through: on a grey surface a transparent tint
        // got darker and the text fell under 4.5:1 (WCAG AA).
        tone === "emerald" && "bg-[color-mix(in_srgb,var(--color-emerald)_12%,var(--color-card))] text-emerald-deep",
        tone === "danger" && "bg-[color-mix(in_srgb,var(--color-danger)_10%,var(--color-card))] text-danger",
        tone === "warning" && "bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-card))] text-warning",
        tone === "info" && "bg-[color-mix(in_srgb,var(--color-info)_10%,var(--color-card))] text-info",
        tone === "dark" && "bg-obsidian text-paper",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function RiskBadge({ risk, className }: { risk: RiskLevel | "critical"; className?: string }) {
  const map = { low: ["emerald", "Low risk"], medium: ["warning", "Review"], high: ["danger", "High risk"], critical: ["danger", "Critical risk"] } as const;
  return (
    <Pill tone={map[risk][0]} className={className}>
      <span className={cn("size-1.5 rounded-full", risk === "low" ? "bg-emerald" : risk === "medium" ? "bg-warning" : "bg-danger")} />
      {map[risk][1]}
    </Pill>
  );
}

export function StatusBadge({ status }: { status: TxStatus }) {
  if (status === "pending")
    return (
      <Pill tone="warning">
        <span className="size-1.5 animate-pulse rounded-full bg-warning" /> Pending
      </Pill>
    );
  if (status === "failed") return <Pill tone="danger">Failed</Pill>;
  return <Pill tone="emerald">Confirmed</Pill>;
}

export function Avatar({ initials, tone = "#8ff0c9", size = 40, className }: { initials: string; tone?: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-grid shrink-0 place-items-center rounded-full bg-obsidian font-semibold tracking-snug", className)}
      style={{ width: size, height: size, color: tone, fontSize: size * 0.34 }}
    >
      {initials}
    </span>
  );
}

/* ─────────────── Feedback states ─────────────── */

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("pz-skeleton rounded-xl", className)} />;
}

export function EmptyState({ icon: Icon = Inbox, title, body, action, className }: { icon?: typeof Inbox; title: string; body?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-[var(--radius-card)] px-6 py-12 text-center", className)}>
      <span className="pz-tile grid size-14 place-items-center rounded-2xl">
        <Icon className="size-6 text-paper" strokeWidth={1.6} />
      </span>
      <p className="mt-4 text-[16px] font-medium tracking-snug text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-[14px] text-ink-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ─────────────── Numbers ─────────────── */

/** Smoothly animates between numeric values (spring-like tween). */
export function AnimatedNumber({ value, format, className }: { value: number; format: (v: number) => string; className?: string }) {
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => format(v));
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      mv.set(value);
      return;
    }
    const c = animate(mv, value, { duration: 0.8, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [value, mv]);
  return <motion.span className={cn("tabular", className)}>{text}</motion.span>;
}

export function ChangeText({ value, className, suffix = "%" }: { value: number; className?: string; suffix?: string }) {
  const up = value >= 0;
  return (
    <span className={cn("tabular font-medium", up ? "text-emerald-deep" : "text-danger", className)}>
      {up ? "▲" : "▼"} {Math.abs(value).toFixed(2)}
      {suffix}
    </span>
  );
}
