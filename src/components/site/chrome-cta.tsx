"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { GetStartedButton } from "@/components/ui/get-started-button";
import { cn } from "@/lib/utils";

/**
 * The closing section's call-to-action buttons, rendered as the ThreeUI liquid-chrome button.
 * "Create your wallet" opens the wallet flow; "Send your request" submits the contact form. Both use the
 * same slot size, so the pair always match.
 *
 * Layout: the scene sizes the button from the frame's shortest side, so the frame is a 310px square
 * clipped to a 300×170 slot that overhangs the 252×70 layout box by 20px above and 80px below (room for the
 * button's shadow, without covering the field above). Clipping also limits where it can be hovered or pressed.
 *
 * The scene lives in a sandboxed iframe, so the page can't see its clicks directly. A press inside it
 * moves focus to the iframe, which blurs this window. A key press just before that means keyboard
 * focus (ignored); otherwise we treat it as a press, let the button animate, then act.
 * Keyboard and screen-reader users get a real link / submit button (visually hidden until focused).
 */
const PRESS_MS = 650;
const SLOT_TOP = 55; // 20px overhang above the row (less than the form's 24px gap, so it never covers a field) + half the 70px row
const FRAME = 310; // frame side → pill height of about 67px (232 units × FRAME/1080); the chrome ring adds the rest

const focusReveal =
  "sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:inset-x-3 focus-visible:top-1/2 focus-visible:-translate-y-1/2 focus-visible:rounded-full focus-visible:bg-obsidian focus-visible:px-4 focus-visible:py-2 focus-visible:text-center focus-visible:text-[14px] focus-visible:font-medium focus-visible:text-paper";

type ChromeCtaProps = {
  /** Lettering inside the button; a newline makes a line break */
  label: string;
  /** Accessible name for the real (hidden) control */
  accessibleLabel: string;
  className?: string;
} & ({ href: string; submit?: never } | { submit: true; href?: never });

function ChromeCta({ label, accessibleLabel, href, className }: ChromeCtaProps) {
  const router = useRouter();
  const wrap = useRef<HTMLDivElement>(null);
  const lastKey = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const onKey = () => {
      lastKey.current = Date.now();
    };
    const onBlur = () => {
      const frame = el.querySelector("iframe");
      if (!frame || document.activeElement !== frame || timer.current) return;
      if (Date.now() - lastKey.current < 400) return; // keyboard focus, not a press
      timer.current = setTimeout(() => {
        timer.current = null;
        if (href) router.push(href);
        else el.closest("form")?.requestSubmit();
      }, PRESS_MS);
      // take focus back so the next press blurs the window again
      window.setTimeout(() => window.focus(), 0);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    if (href) router.prefetch(href);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [href, router]);

  return (
    <div ref={wrap} className={cn("relative -mx-6 -mb-[80px] -mt-5 h-[170px] w-[300px] shrink-0 overflow-hidden", className)}>
      <GetStartedButton
        label={label}
        frameTabIndex={-1}
        background="transparent"
        style={{
          position: "absolute",
          left: "50%",
          top: SLOT_TOP, // the button's centre: 20px of the slot sits above the 70px layout row
          width: FRAME,
          height: FRAME,
          transform: "translate(-50%, -50%)",
        }}
      />
      {href ? (
        <Link href={href} className={focusReveal}>
          {accessibleLabel}
        </Link>
      ) : (
        <button type="submit" className={focusReveal}>
          {accessibleLabel}
        </button>
      )}
    </div>
  );
}

export function CreateWalletCta({ href = "/onboarding/create", className }: { href?: string; className?: string }) {
  return <ChromeCta label={"CREATE YOUR\nWALLET"} accessibleLabel="Create your PAYZEN wallet" href={href} className={className} />;
}

export function SendRequestCta({ className }: { className?: string }) {
  return <ChromeCta label={"SEND YOUR\nREQUEST"} accessibleLabel="Send your request" submit className={className} />;
}
