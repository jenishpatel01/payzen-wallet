import { useId, useMemo } from "react";
import { rng } from "../motion";

/** Deterministic drifting dust, lit in emerald/white. Same seed + time → same frame. */
export function Particles({
  t,
  seed = 1,
  count = 60,
  width = 1920,
  height = 1080,
  opacity = 1,
  speed = 1,
  tint = "#8FF0C9",
}: {
  t: number;
  seed?: number;
  count?: number;
  width?: number;
  height?: number;
  opacity?: number;
  speed?: number;
  tint?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const parts = useMemo(() => {
    const r = rng(seed);
    return Array.from({ length: count }, () => ({
      x: r() * width,
      y: r() * height,
      vx: (r() - 0.5) * 14,
      vy: -4 - r() * 14,
      s: 0.6 + Math.pow(r(), 3) * 3.2,
      ph: r() * Math.PI * 2,
      warm: r() > 0.72,
    }));
  }, [seed, count, width, height]);
  if (opacity <= 0) return null;
  return (
    <svg width={width} height={height} style={{ position: "absolute", inset: 0, opacity, pointerEvents: "none" }} aria-hidden>
      <defs>
        <radialGradient id={`pw-${uid}`}>
          <stop offset="0" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`pt-${uid}`}>
          <stop offset="0" stopColor={tint} stopOpacity="1" />
          <stop offset="1" stopColor={tint} stopOpacity="0" />
        </radialGradient>
      </defs>
      {parts.map((p, i) => {
        const x = (((p.x + p.vx * t * speed) % width) + width) % width;
        const y = (((p.y + p.vy * t * speed) % height) + height) % height;
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 0.9 + p.ph));
        return <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r={(p.s * 2.4).toFixed(2)} fill={`url(#${p.warm ? "pw" : "pt"}-${uid})`} opacity={(tw * (p.s > 2.6 ? 0.35 : 0.8)).toFixed(3)} />;
      })}
    </svg>
  );
}
