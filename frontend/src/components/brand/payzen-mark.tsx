import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Static PAYZEN mark: the finished frame of the supplied reveal, with the
 * same geometry (136×72 r36 loop at ±45°, 20-unit stroke) and the same
 * over-under weave clip. Cropped to the mark for use in navigation/UI.
 */
export function PayzenMark({
  className,
  theme = "auto",
  title = "PAYZEN",
}: {
  className?: string;
  /** "auto" follows the page theme; "light"/"dark" are fixed stroke colours for fixed backgrounds */
  theme?: "dark" | "light" | "auto";
  title?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const primary = theme === "dark" ? "#F5F7F6" : theme === "light" ? "#101313" : "var(--color-ink)";
  return (
    <svg viewBox="34 34 172 172" className={cn("h-8 w-8", className)} role="img" aria-label={title}>
      <defs>
        <clipPath id={`pzm-clip-${uid}`}>
          <polygon points="0,0 240,0 120,120" />
          <polygon points="0,240 240,240 120,120" />
        </clipPath>
        <rect id={`pzm-loop-${uid}`} x="52" y="84" width="136" height="72" rx="36" ry="36" />
      </defs>
      <use href={`#pzm-loop-${uid}`} transform="rotate(45 120 120)" fill="none" stroke={primary} strokeWidth="20" />
      <use href={`#pzm-loop-${uid}`} transform="rotate(-45 120 120)" fill="none" stroke="#00C987" strokeWidth="20" />
      <g clipPath={`url(#pzm-clip-${uid})`}>
        <use href={`#pzm-loop-${uid}`} transform="rotate(45 120 120)" fill="none" stroke={primary} strokeWidth="20" />
      </g>
    </svg>
  );
}

/** Horizontal lockup used in headers: mark + PAYZEN wordmark. */
export function PayzenLockup({
  className,
  compact = false,
  theme = "auto",
}: {
  className?: string;
  compact?: boolean;
  theme?: "dark" | "light" | "auto";
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <PayzenMark theme={theme} className={compact ? "h-7 w-7" : "h-8 w-8"} />
      <span className="flex flex-col leading-none">
        <span className={cn("font-display text-[15px] font-bold tracking-[0.14em]", theme === "dark" ? "text-paper" : "text-ink")}>
          PAYZEN
        </span>{" "}
        {!compact && (
          <span className={cn("mt-1 text-[8.5px] font-medium tracking-[0.46em]", theme === "dark" ? "text-silver" : "text-ink-muted")}>
            WALLET
          </span>
        )}
      </span>
    </span>
  );
}
