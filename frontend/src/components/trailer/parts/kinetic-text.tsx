import type { CSSProperties } from "react";
import { ease, seg } from "../motion";

/**
 * Letter-by-letter title reveal: each glyph rises, sharpens from a blur and
 * fades in, staggered; the whole line lifts away and blurs out at `end`.
 */
export function KineticText({
  text,
  t,
  start,
  end,
  size = 64,
  weight = 700,
  tracking = 0.16,
  stagger = 0.028,
  dur = 0.85,
  color = "#F5F7F6",
  accent = [],
  align = "center",
  style,
}: {
  text: string;
  t: number;
  start: number;
  end?: number;
  size?: number;
  weight?: number;
  tracking?: number;
  stagger?: number;
  dur?: number;
  color?: string;
  /** Words (exact, including punctuation) drawn in the mint→emerald gradient. */
  accent?: string[];
  align?: "center" | "left";
  style?: CSSProperties;
}) {
  const out = end === undefined ? 0 : seg(t, end - 0.5, end, ease.in);
  if (t < start - 0.05 || out >= 1) return null;
  const words = text.split(" ");
  let i = 0;
  return (
    <div
      aria-label={text}
      style={{
        fontFamily: "var(--font-trailer-sans)",
        fontWeight: weight,
        fontSize: size,
        letterSpacing: `${tracking}em`,
        lineHeight: 1.08,
        textAlign: align,
        color,
        opacity: 1 - out,
        transform: `translateY(${(-out * 18).toFixed(1)}px)`,
        filter: out > 0 ? `blur(${(out * 10).toFixed(1)}px)` : undefined,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {words.map((w, wi) => {
        const isAccent = accent.includes(w);
        return (
          <span key={wi} style={{ display: "inline-block", marginRight: wi < words.length - 1 ? "0.32em" : 0 }}>
            {[...w].map((ch, ci) => {
              const p = seg(t, start + i * stagger, start + i * stagger + dur, ease.out);
              i++;
              return (
                <span
                  key={ci}
                  aria-hidden
                  style={{
                    display: "inline-block",
                    opacity: p,
                    transform: `translateY(${((1 - p) * size * 0.42).toFixed(1)}px)`,
                    filter: p < 1 ? `blur(${((1 - p) * 12).toFixed(1)}px)` : undefined,
                    ...(isAccent
                      ? { backgroundImage: "linear-gradient(180deg, #CFFBEA 0%, #8FF0C9 45%, #00C987 100%)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }
                      : null),
                  }}
                >
                  {ch}
                </span>
              );
            })}
          </span>
        );
      })}
    </div>
  );
}

/** Small mono eyebrow label with a leading emerald dot. */
export function Eyebrow({ children, opacity = 1, style }: { children: string; opacity?: number; style?: CSSProperties }) {
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 12,
        fontFamily: "var(--font-trailer-mono)",
        fontSize: 15,
        letterSpacing: "0.28em",
        color: "#A6B0AC",
        opacity,
        ...style,
      }}
    >
      <span style={{ width: 7, height: 7, borderRadius: 4, background: "#00C987", boxShadow: "0 0 12px #00C987" }} />
      {children}
    </div>
  );
}
