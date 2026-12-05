import React, { forwardRef } from "react";
import { cn } from "@/lib/utils";

export type RainbowButtonVariant = "default" | "outline";
export type RainbowButtonSize = "default" | "sm" | "lg" | "icon";

export interface RainbowButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual presentation style. Default: "default" */
  variant?: RainbowButtonVariant;
  /** Size dimension scale. Default: "default" */
  size?: RainbowButtonSize;
  /** Render as child element while passing through props and styles */
  asChild?: boolean;
  /** Optional custom chromatic color stops */
  color1?: string;
  color2?: string;
  color3?: string;
  color4?: string;
  color5?: string;
  /** Animation cycle speed in seconds. Default: 3 */
  speed?: number;
  /** Whether to show the ambient blurred rainbow glow drop-shadow. Default: true */
  glow?: boolean;
}

// Slot implementation for zero-dependency asChild support
const Slot = forwardRef<
  HTMLElement,
  React.HTMLAttributes<HTMLElement> & { children?: React.ReactNode }
>(({ children, ...props }, ref) => {
  if (React.isValidElement(children)) {
    const child = children as React.ReactElement<React.HTMLAttributes<HTMLElement> & React.RefAttributes<HTMLElement>>;
    return React.cloneElement(child, {
      ...props,
      ...child.props,
      ref,
      className: cn(props.className, child.props.className),
    });
  }
  return null;
});
Slot.displayName = "Slot";

export function rainbowButtonVariants({
  variant = "default",
  size = "default",
  className,
}: {
  variant?: RainbowButtonVariant;
  size?: RainbowButtonSize;
  className?: string;
} = {}) {
  // PAYZEN adaptation: template-style pills (fully rounded), emerald focus ring.
  const base = cn(
    "relative cursor-pointer group transition-[filter,transform,box-shadow] duration-200 select-none",
    "inline-flex items-center justify-center gap-2 shrink-0",
    "rounded-full outline-none focus-visible:ring-2 focus-visible:ring-emerald/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
    "text-sm font-semibold whitespace-nowrap tracking-snug",
    "disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]",
    "[&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0"
  );

  // The inner surface is a CSS variable (--rb-surface) so wrappers can theme it.
  // Layer 1 paints the surface inside the padding box, layer 2 paints the
  // animated iridescent gradient that shows through the transparent border.
  const variantsMap: Record<RainbowButtonVariant, string> = {
    default: cn(
      "text-paper shadow-[0_8px_24px_-12px_rgb(16_19_19/0.6)]",
      "[--rb-surface:linear-gradient(180deg,#252d2b,#101313)]",
      "bg-[image:var(--rb-surface),linear-gradient(90deg,var(--color-1),var(--color-5),var(--color-3),var(--color-4),var(--color-2),var(--color-1))]",
      "bg-[length:100%_100%,200%_100%] [background-clip:padding-box,border-box] [background-origin:border-box]",
      "[border:1.5px_solid_transparent]",
      "hover:brightness-110"
    ),
    outline: cn(
      "text-ink",
      "[--rb-surface:linear-gradient(180deg,rgb(255_255_255/0.92),rgb(245_247_246/0.85))]",
      "dark:[--rb-surface:linear-gradient(180deg,#26302d,#1a211f)]",
      "bg-[image:var(--rb-surface),linear-gradient(90deg,var(--color-1),var(--color-5),var(--color-3),var(--color-4),var(--color-2),var(--color-1))]",
      "bg-[length:100%_100%,200%_100%] [background-clip:padding-box,border-box] [background-origin:border-box]",
      "[border:1.5px_solid_transparent]",
      "hover:brightness-[1.02]"
    ),
  };

  const sizesMap: Record<RainbowButtonSize, string> = {
    default: "h-11 px-5 text-[15px]",
    sm: "h-9 px-4 text-[13px] gap-1.5",
    lg: "h-13 px-7 text-base gap-2.5",
    icon: "h-11 w-11 p-0 justify-center",
  };

  return cn(base, variantsMap[variant], sizesMap[size], className);
}

export const RainbowButton = forwardRef<HTMLButtonElement, RainbowButtonProps>(
  (
    {
      className,
      variant = "default",
      size = "default",
      asChild = false,
      color1 = "#00C987",
      color2 = "#8FF0C9",
      color3 = "#F5F7F6",
      color4 = "#A6B0AC",
      color5 = "#3FE0A8",
      speed = 6,
      glow = true,
      style,
      children,
      ...props
    },
    ref
  ) => {
    const Comp = asChild ? Slot : "button";

    const customCssVars = {
      "--color-1": color1,
      "--color-2": color2,
      "--color-3": color3,
      "--color-4": color4,
      "--color-5": color5,
      "--rainbow-speed": `${speed}s`,
      ...style,
    } as React.CSSProperties;

    return (
      <>
        <style href="easyui-rainbow-button" precedence="medium">{`
          @keyframes easyui-rainbow-pan {
            0% {
              background-position: 0% 50%, 0% 50%;
            }
            100% {
              background-position: 0% 50%, 200% 50%;
            }
          }
          @keyframes easyui-rainbow-glow-pan {
            0% {
              background-position: 0% 50%;
            }
            100% {
              background-position: 200% 50%;
            }
          }
          .easyui-rainbow-active {
            animation: easyui-rainbow-pan var(--rainbow-speed, 3s) linear infinite;
          }
          .easyui-rainbow-glow::before {
            content: '';
            position: absolute;
            bottom: -22%;
            left: 50%;
            z-index: -1;
            height: 30%;
            width: 75%;
            transform: translateX(-50%);
            animation: easyui-rainbow-glow-pan var(--rainbow-speed, 3s) linear infinite;
            background: linear-gradient(90deg, var(--color-1), var(--color-5), var(--color-3), var(--color-4), var(--color-2));
            background-size: 200%;
            filter: blur(12px);
            opacity: 0.45;
            transition: opacity 0.3s ease, filter 0.3s ease;
          }
          .easyui-rainbow-glow:hover::before {
            opacity: 0.7;
            filter: blur(16px);
          }
          @media (prefers-reduced-motion: reduce) {
            .easyui-rainbow-active,
            .easyui-rainbow-glow::before {
              animation: none !important;
            }
          }
        `}</style>

        <Comp
          data-slot="button"
          ref={ref as React.Ref<HTMLButtonElement>}
          className={cn(
            "easyui-rainbow-active",
            glow && "easyui-rainbow-glow",
            rainbowButtonVariants({ variant, size, className })
          )}
          style={customCssVars}
          {...props}
        >
          {children}
        </Comp>
      </>
    );
  }
);

RainbowButton.displayName = "RainbowButton";

export default RainbowButton;
