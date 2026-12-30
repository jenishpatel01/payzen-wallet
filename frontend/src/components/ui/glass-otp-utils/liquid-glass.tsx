import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/utils";

type LiquidGlassProps = ComponentPropsWithoutRef<"div"> & {
  /** "light" over paper and mist surfaces, "dark" over obsidian. */
  tone?: "light" | "dark";
  children?: ReactNode;
};

/**
 * A pane of frosted glass: blurred, slightly saturated backdrop, a hairline rim that catches the
 * light and a soft specular highlight. Without backdrop-filter support (or with forced colours)
 * it falls back to a plain card, so contents always stay readable. Styles: `.pz-glass` in
 * globals.css.
 */
export function LiquidGlass({ tone = "light", className, children, ...rest }: LiquidGlassProps) {
  return (
    <div data-tone={tone} className={cn("pz-glass", className)} {...rest}>
      <span aria-hidden className="pz-glass-sheen" />
      {children}
    </div>
  );
}
