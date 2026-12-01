"use client";

import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { RainbowButton } from "@/components/ui/rainbow-button";
import { useRipple } from "@/components/ui/ripple-button";
import { cn } from "@/lib/utils";

/**
 * PAYZEN button system
 * --------------------
 * Built on EasyUI RainbowButton (template-style pills).
 *  - primary:     obsidian pill + animated emerald/mint/silver edge + soft glow
 *  - secondary:   light pill + iridescent edge, no glow
 *  - soft:        frosted light pill (template "Work with Us"), no rainbow
 *  - ghost:       text-level control, no rainbow
 *  - destructive: solid danger pill. Never rainbow, always visibly destructive
 * Sizes: sm · md · lg · icon. States: disabled, loading.
 * Icon-only minor controls should use `ghost`/`soft` so they stay quiet.
 */

export type ButtonVariant = "primary" | "secondary" | "soft" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** Template-style circular arrow chip on the trailing edge */
  arrow?: boolean;
  /** Render as a Next.js link */
  href?: string;
  leading?: ReactNode;
  block?: boolean;
}

const plainBase =
  "relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold tracking-snug outline-none transition-[background-color,color,box-shadow,transform] duration-200 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-emerald/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 cursor-pointer";

const plainVariants: Record<Exclude<ButtonVariant, "primary" | "secondary">, string> = {
  soft: "pz-frost text-ink shadow-[0_6px_20px_-12px_rgb(16_19_19/0.35)] hover:bg-card/80",
  ghost: "text-ink-soft hover:bg-ink/[0.05] hover:text-ink",
  destructive: "bg-danger text-white shadow-[0_8px_24px_-12px_rgb(212_67_74/0.7)] hover:bg-[#bf353c]",
};

const plainSizes: Record<ButtonSize, string> = {
  sm: "h-9 px-4 text-[13px] gap-1.5",
  md: "h-11 px-5 text-[15px]",
  lg: "h-13 px-7 text-base gap-2.5",
  icon: "h-11 w-11 p-0",
};

const rainbowSize: Record<ButtonSize, "sm" | "default" | "lg" | "icon"> = {
  sm: "sm",
  md: "default",
  lg: "lg",
  icon: "icon",
};

function ArrowChip({ tone }: { tone: "dark" | "light" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "-mr-2 ml-1 grid size-6 place-items-center rounded-full transition-transform duration-300 ease-[var(--ease-out-soft)] group-hover:translate-x-0.5",
        tone === "dark" ? "bg-white/12 text-paper ring-1 ring-white/15" : "bg-ink/[0.07] text-ink",
      )}
    >
      <ArrowRight className="size-3.5" strokeWidth={2.4} />
    </span>
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading = false, arrow = false, href, leading, block, className, children, disabled, ...props },
  ref,
) {
  const isDisabled = disabled || loading;
  // Magic UI ripple on every variant (button, link and rainbow alike)
  const { handlers: ripple, layer: rippleLayer } = useRipple({ disabled: isDisabled });
  const { onPointerDown, onClick } = props;
  const rippleProps = {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      ripple.onPointerDown(e);
      onPointerDown?.(e);
    },
    onClick: (e: MouseEvent<HTMLButtonElement>) => {
      ripple.onClick(e);
      onClick?.(e);
    },
  };
  const content = (
    <>
      {loading ? <Loader2 className="animate-spin" aria-hidden /> : leading}
      {children}
      {arrow && !loading && size !== "icon" && <ArrowChip tone={variant === "primary" ? "dark" : "light"} />}
      {rippleLayer}
    </>
  );
  const width = block ? "w-full" : undefined;

  if (variant === "primary" || variant === "secondary") {
    const rb = (
      <RainbowButton
        ref={ref}
        variant={variant === "primary" ? "default" : "outline"}
        size={rainbowSize[size]}
        glow={variant === "primary" && size !== "icon" && size !== "sm"}
        disabled={href ? undefined : isDisabled}
        aria-busy={loading || undefined}
        asChild={!!href}
        className={cn(width, className)}
        {...props}
        {...rippleProps}
        type={href ? undefined : (props.type ?? "button")}
      >
        {href ? <Link href={href}>{content}</Link> : content}
      </RainbowButton>
    );
    return rb;
  }

  const classes = cn(plainBase, "group", plainVariants[variant], plainSizes[size], width, className);
  if (href) {
    return (
      <Link href={href} className={classes} onPointerDown={rippleProps.onPointerDown as never} onClick={rippleProps.onClick as never}>
        {content}
      </Link>
    );
  }
  return (
    <button ref={ref} type="button" className={classes} disabled={isDisabled} aria-busy={loading || undefined} {...props} {...rippleProps}>
      {content}
    </button>
  );
});
