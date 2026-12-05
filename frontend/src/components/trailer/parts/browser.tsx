/* eslint-disable @next/next/no-img-element -- frames are captured one by one; images must be eager, unoptimised and already decoded */
import { useId, type CSSProperties, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { Mark } from "./timed-logo";

export const SITE_W = 1440;
export const SITE_H = 900;
const CHROME_H = 46;

/** Desktop browser window around the real PAYZEN website captures. */
export function BrowserFrame({ children, theme = "dark", style }: { children: ReactNode; theme?: "dark" | "light"; style?: CSSProperties }) {
  const dark = theme === "dark";
  return (
    <div
      style={{
        width: SITE_W,
        height: SITE_H + CHROME_H,
        borderRadius: 18,
        overflow: "hidden",
        background: dark ? "#141918" : "#E9EDEB",
        boxShadow: "0 0 0 1px rgba(245,247,246,0.10), 0 60px 140px -30px rgba(0,0,0,0.85), 0 30px 60px -20px rgba(0,0,0,0.6)",
        position: "relative",
        ...style,
      }}
    >
      <div style={{ height: CHROME_H, display: "flex", alignItems: "center", padding: "0 18px", gap: 8, background: dark ? "linear-gradient(#1B2220,#151A19)" : "linear-gradient(#F2F5F4,#E4E9E7)", borderBottom: `1px solid ${dark ? "rgba(245,247,246,0.07)" : "rgba(16,19,19,0.08)"}` }}>
        {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => (
          <span key={c} style={{ width: 12, height: 12, borderRadius: 6, background: c, opacity: 0.9 }} />
        ))}
        <div style={{ flex: 1, display: "flex", justifyContent: "center" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              height: 28,
              padding: "0 16px",
              borderRadius: 9,
              minWidth: 420,
              justifyContent: "center",
              background: dark ? "rgba(245,247,246,0.06)" : "rgba(16,19,19,0.06)",
              color: dark ? "#A6B0AC" : "#58635F",
              fontFamily: "var(--font-trailer-sans)",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <Lock size={12} strokeWidth={2.4} />
            <Mark size={14} primary={dark ? "#F5F7F6" : "#101313"} />
            <span>PAYZEN WALLET · Your Money. Your Control.</span>
          </div>
        </div>
        <span style={{ width: 52 }} />
      </div>
      <div style={{ position: "relative", width: SITE_W, height: SITE_H, overflow: "hidden" }}>{children}</div>
    </div>
  );
}

/**
 * Scrolls through a stack of viewport captures. `pos` is in CSS px of the
 * stacked column; `vel` (px/s) adds vertical-only motion blur, like a fast
 * trackpad scroll filmed at 1/60 s.
 */
export function SiteScroll({ shots, pos, vel = 0, reveal = 1 }: { shots: string[]; pos: number; vel?: number; reveal?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const blur = Math.min(22, Math.abs(vel) / 260);
  const first = Math.max(0, Math.floor(pos / SITE_H));
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
        <filter id={`vb-${uid}`} x="0" y="-10%" width="100%" height="120%">
          <feGaussianBlur stdDeviation={`0 ${blur.toFixed(2)}`} />
        </filter>
      </svg>
      <div style={{ position: "absolute", inset: 0, filter: blur > 0.4 ? `url(#vb-${uid})` : undefined }}>
        {shots.map((src, i) =>
          i < first - 0 || i > first + 1 ? null : (
            <img
              key={src}
              src={src}
              alt=""
              draggable={false}
              style={{
                position: "absolute",
                left: 0,
                top: i * SITE_H - pos,
                width: SITE_W,
                height: SITE_H,
                ...(i === 0 && reveal < 1
                  ? {
                      // Hero "light scan": the page resolves from the top down as it is lit.
                      WebkitMaskImage: `linear-gradient(180deg, #000 ${(reveal * 120 - 20).toFixed(1)}%, rgba(0,0,0,0.12) ${(reveal * 120).toFixed(1)}%)`,
                      maskImage: `linear-gradient(180deg, #000 ${(reveal * 120 - 20).toFixed(1)}%, rgba(0,0,0,0.12) ${(reveal * 120).toFixed(1)}%)`,
                    }
                  : null),
              }}
            />
          ),
        )}
      </div>
    </div>
  );
}
