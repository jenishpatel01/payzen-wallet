"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import React, { useCallback, useRef, useState, type PointerEvent, type MouseEvent } from "react";

import { usePrefs } from "@/lib/store/prefs";
import { cn } from "@/lib/utils";

/**
 * Magic UI RippleButton, adapted for PAYZEN.
 *
 * - Unstyled: it carries no background / border / padding of its own (the caller's classes do), so
 *   every existing button keeps its look and simply gains the ripple.
 * - The ripple lives in its own clipped layer (`inset-0 overflow-hidden rounded-[inherit]`) instead
 *   of `overflow-hidden` on the button, so glows, badges and arrow chips are never cropped.
 * - The ripple is tinted with `currentColor`, so it reads on light, dark, emerald and danger
 *   surfaces alike. Pass `rippleColor` to override.
 * - Fires on pointer-down (feels instant) and from the centre on keyboard activation.
 * - Honours the in-app Motion = "Reduced" setting. (The OS flag is ignored on purpose: with
 *   Windows animations off the ripple would never show.)
 *
 * Use `useRipple()` to give anything that is not a <button> (links, motion elements) the same effect.
 */

type RippleItem = { x: number; y: number; size: number; key: number };

export interface UseRippleOptions {
  rippleColor?: string;
  duration?: string;
  disabled?: boolean;
}

function RippleDot({ ripple, duration, rippleColor, onDone }: { ripple: RippleItem; duration: string; rippleColor: string; onDone: (key: number) => void }) {
  return (
    <span
      className="pz-ripple-dot animate-rippling absolute rounded-full opacity-25"
      onAnimationEnd={() => onDone(ripple.key)}
      style={
        {
          width: ripple.size,
          height: ripple.size,
          top: ripple.y,
          left: ripple.x,
          backgroundColor: rippleColor,
          transform: "scale(0)",
          "--duration": duration,
        } as React.CSSProperties
      }
    />
  );
}

export function useRipple({ rippleColor = "currentColor", duration = "650ms", disabled }: UseRippleOptions = {}) {
  const [ripples, setRipples] = useState<RippleItem[]>([]);
  const nextKey = useRef(0);

  const remove = useCallback((key: number) => setRipples((r) => r.filter((x) => x.key !== key)), []);

  const spawn = useCallback(
    (el: HTMLElement, clientX: number | null, clientY: number | null) => {
      if (disabled || usePrefs.getState().motion === "reduced") return;
      const rect = el.getBoundingClientRect();
      // Cover the whole button from wherever it was pressed (the scale animation tops out at 2x).
      const size = Math.max(rect.width, rect.height);
      const cx = clientX === null ? rect.width / 2 : clientX - rect.left;
      const cy = clientY === null ? rect.height / 2 : clientY - rect.top;
      nextKey.current += 1;
      const item = { x: cx - size / 2, y: cy - size / 2, size, key: nextKey.current };
      // keep the list short if someone hammers the button
      setRipples((r) => [...r.slice(-5), item]);
    },
    [disabled],
  );

  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      spawn(e.currentTarget, e.clientX, e.clientY);
    },
    // detail === 0 means keyboard (Enter / Space) or a programmatic click: ripple from the centre
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (e.detail === 0) spawn(e.currentTarget, null, null);
    },
  };

  const layer = (
    <span aria-hidden data-ripple-layer className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      {ripples.map((r) => (
        <RippleDot key={r.key} ripple={r} duration={duration} rippleColor={rippleColor} onDone={remove} />
      ))}
    </span>
  );

  return { handlers, layer };
}

export interface RippleButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  rippleColor?: string;
  duration?: string;
}

export const RippleButton = React.forwardRef<HTMLButtonElement, RippleButtonProps>(function RippleButton(
  { className, children, rippleColor, duration, onClick, onPointerDown, disabled, ...props },
  ref,
) {
  const { handlers, layer } = useRipple({ rippleColor, duration, disabled });
  return (
    <button
      ref={ref}
      // `relative` is overridden by className when a button is absolute / fixed / sticky
      className={cn("relative cursor-pointer", className)}
      disabled={disabled}
      onPointerDown={(e) => {
        handlers.onPointerDown(e);
        onPointerDown?.(e);
      }}
      onClick={(e) => {
        handlers.onClick(e);
        onClick?.(e);
      }}
      {...props}
    >
      {children}
      {layer}
    </button>
  );
});

RippleButton.displayName = "RippleButton";

/** Same ripple for links that look and behave like buttons (pill CTAs, chips, nav items). */
export const RippleLink = React.forwardRef<HTMLAnchorElement, React.ComponentProps<typeof Link> & { rippleColor?: string; duration?: string }>(
  function RippleLink({ className, children, rippleColor, duration, onClick, onPointerDown, ...props }, ref) {
    const { handlers, layer } = useRipple({ rippleColor, duration });
    return (
      <Link
        ref={ref}
        className={cn("relative", className)}
        onPointerDown={(e) => {
          handlers.onPointerDown(e);
          onPointerDown?.(e);
        }}
        onClick={(e) => {
          handlers.onClick(e);
          onClick?.(e);
        }}
        {...props}
      >
        {children}
        {layer}
      </Link>
    );
  },
);
RippleLink.displayName = "RippleLink";

/** Plain <a> version (in-page anchors, mailto:, external links). */
export const RippleAnchor = React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement> & { rippleColor?: string; duration?: string }>(
  function RippleAnchor({ className, children, rippleColor, duration, onClick, onPointerDown, ...props }, ref) {
    const { handlers, layer } = useRipple({ rippleColor, duration });
    return (
      <a
        ref={ref}
        className={cn("relative", className)}
        onPointerDown={(e) => {
          handlers.onPointerDown(e);
          onPointerDown?.(e);
        }}
        onClick={(e) => {
          handlers.onClick(e);
          onClick?.(e);
        }}
        {...props}
      >
        {children}
        {layer}
      </a>
    );
  },
);
RippleAnchor.displayName = "RippleAnchor";

/** framer-motion variants (whileTap, layout, etc. keep working). */
export const MotionRippleButton = motion.create(RippleButton);
export const MotionRippleAnchor = motion.create(RippleAnchor);
