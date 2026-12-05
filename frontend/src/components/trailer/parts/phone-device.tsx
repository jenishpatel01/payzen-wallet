import type { CSSProperties, ReactNode } from "react";
import { Iphone } from "@/components/ui/iphone";

/**
 * Wrapper around the Magic UI <Iphone /> (src/components/ui/iphone.tsx,
 * installed unmodified from the Magic UI registry).
 *
 * The component only renders an image or video on its screen. Passing a
 * transparent pixel as `src` makes it cut its own screen hole (its
 * "screenPunch" mask); live React content is laid underneath at the same
 * screen rectangle, so the frame, bezel and Dynamic Island still draw on top.
 * The geometry below mirrors the component's constants (433×882 frame,
 * 389.5×843.5 screen at 21.25/19.25, radius 55.75).
 */

const FRAME_W = 433;
const FRAME_H = 882;
const SCREEN = { x: 21.25, y: 19.25, w: 389.5, h: 843.5, r: 55.75 };
const TRANSPARENT = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** Logical app viewport (iPhone 15/16: 390×844 pt). Content is scaled to the frame's screen. */
export const APP_W = 390;
export const APP_H = 844;

export function PhoneDevice({ children, glare = 0.5, style }: { children: ReactNode; glare?: number; style?: CSSProperties }) {
  const k = SCREEN.w / APP_W;
  return (
    <div className="dark" style={{ position: "relative", width: FRAME_W, height: FRAME_H, ...style }}>
      {/* Ground shadow + emerald ambient spill */}
      <div aria-hidden style={{ position: "absolute", left: "8%", right: "8%", bottom: -60, height: 90, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(0,0,0,0.75), transparent)", filter: "blur(10px)" }} />
      <div aria-hidden style={{ position: "absolute", inset: -80, borderRadius: 140, background: "radial-gradient(closest-side, rgba(0,201,135,0.16), transparent 75%)" }} />

      <div
        style={{
          position: "absolute",
          left: SCREEN.x,
          top: SCREEN.y,
          width: SCREEN.w,
          height: SCREEN.h,
          borderRadius: SCREEN.r,
          overflow: "hidden",
          background: "#101313",
        }}
      >
        <div style={{ width: APP_W, height: APP_H, transform: `scale(${k})`, transformOrigin: "0 0", position: "relative" }}>{children}</div>
        {/* Glass reflection: a soft diagonal highlight whose position follows the phone's turn */}
        <div
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background: `linear-gradient(118deg, transparent ${(18 + glare * 30).toFixed(1)}%, rgba(255,255,255,0.075) ${(30 + glare * 30).toFixed(1)}%, transparent ${(44 + glare * 30).toFixed(1)}%)`,
          }}
        />
      </div>

      <Iphone src={TRANSPARENT} />

      {/* Rim light on the titanium edge (ring only, the screen is not tinted) */}
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 1,
          borderRadius: 74,
          padding: 4,
          background: `linear-gradient(${(140 + glare * 60).toFixed(0)}deg, rgba(255,255,255,0.55), rgba(255,255,255,0.04) 30%, rgba(255,255,255,0.02) 65%, rgba(143,240,201,0.45))`,
          WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
          WebkitMaskComposite: "xor",
          maskComposite: "exclude",
          pointerEvents: "none",
          opacity: 0.8,
        }}
      />
    </div>
  );
}
