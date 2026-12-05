import { useId, type CSSProperties } from "react";

/**
 * The PAYZEN launch reveal, driven by film time instead of requestAnimationFrame.
 *
 * Geometry, path data, dash lengths and the reveal curve are the ones in
 * src/components/brand/payzen-logo-reveal.tsx (the supplied brand animation);
 * only the driver changed, so the trailer can render any frame on demand.
 */

const LINE_LEN = 502.63;
const LOOP_LEN = 354.19;
export const LOGO_REVEAL_DUR = 2.45;
const PARTICLE_SPEED = 160;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

export function TimedLogo({
  reveal,
  post,
  width = 1120,
  wordmark = true,
  wordmarkSheen,
  style,
}: {
  /** 0→1 progress of the reveal (the brand animation's own timing, unscaled). */
  reveal: number;
  /** Seconds since the reveal finished, for the orbiting particles (null = no particles). */
  post: number | null;
  width?: number;
  wordmark?: boolean;
  /** 0→1 position of an emerald light sweep across the wordmark (null = none). */
  wordmarkSheen?: number | null;
  style?: CSSProperties;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const clip = `tl-clip-${uid}`;
  const loop = `tl-loop-${uid}`;
  const r = Math.min(1, Math.max(0, reveal));
  const eased = easeOutCubic(r);
  const offset = LOOP_LEN - (LOOP_LEN + LINE_LEN) * eased;
  const weave = r < 0.72 ? 0 : Math.min((r - 0.72) / 0.22, 1);
  const wm = r < 0.65 ? 0 : Math.min((r - 0.65) / 0.35, 1);
  const pAlpha = post === null ? 0 : Math.min(Math.max(post, 0) / 0.45, 1);
  const flow = post === null ? 0 : (Math.max(post, 0) * PARTICLE_SPEED) % LOOP_LEN;
  const height = (width * 240) / 560;
  const scale = width / 560;

  const sheen = wordmarkSheen ?? null;
  const sheenStyle: CSSProperties =
    sheen === null
      ? { color: "#F5F7F6" }
      : {
          backgroundImage: "linear-gradient(100deg, #F5F7F6 0%, #F5F7F6 38%, #8FF0C9 47%, #ffffff 50%, #00C987 53%, #F5F7F6 62%, #F5F7F6 100%)",
          backgroundSize: "300% 100%",
          backgroundPosition: `${(1 - sheen) * 100}% 0`,
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
        };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", ...style }}>
      <svg viewBox="-160 0 560 240" width={width} height={height} style={{ overflow: "visible" }} aria-label="PAYZEN Wallet" role="img">
        <defs>
          <clipPath id={clip}>
            <polygon points="0,0 240,0 120,120" />
            <polygon points="0,240 240,240 120,120" />
          </clipPath>
          <rect id={loop} x="52" y="84" width="136" height="72" rx="36" ry="36" />
          <filter id={`${loop}-glow`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>
        {/* Soft emerald bloom behind the mark */}
        <g opacity={0.55 * eased} filter={`url(#${loop}-glow)`}>
          <use href={`#${loop}`} transform="rotate(-45 120 120)" fill="none" stroke="#00C987" strokeWidth="22" />
        </g>
        <path
          d="M -405.26 61.37 L 97.37 61.37 A 36 36 0 0 1 122.83 71.92 L 168.08 117.17 A 36 36 0 0 1 117.17 168.08 L 71.92 122.83 A 36 36 0 0 1 97.37 61.37"
          fill="none"
          stroke="#F5F7F6"
          strokeWidth="20"
          strokeLinecap="round"
          strokeDasharray="354.19 1000"
          strokeDashoffset={offset.toFixed(2)}
        />
        <path
          d="M 600 178.63 L 97.37 178.63 A 36 36 0 0 1 71.91 117.17 L 117.17 71.91 A 36 36 0 0 1 168.09 122.83 L 122.83 168.09 A 36 36 0 0 1 97.37 178.63"
          fill="none"
          stroke="#00C987"
          strokeWidth="20"
          strokeLinecap="round"
          strokeDasharray="354.19 1000"
          strokeDashoffset={offset.toFixed(2)}
        />
        <g opacity={pAlpha}>
          <g transform="rotate(45 120 120)">
            <use href={`#${loop}`} fill="none" stroke="#00C987" strokeWidth="7" strokeLinecap="round" strokeDasharray="60 294.19" strokeDashoffset={(-flow).toFixed(2)} />
          </g>
          <g transform="rotate(-45 120 120)">
            <use href={`#${loop}`} fill="none" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" strokeDasharray="60 294.19" strokeDashoffset={flow.toFixed(2)} />
          </g>
        </g>
        <g clipPath={`url(#${clip})`} opacity={weave}>
          <use href={`#${loop}`} transform="rotate(45 120 120)" fill="none" stroke="#F5F7F6" strokeWidth="20" />
          <g transform="rotate(45 120 120)" opacity={pAlpha}>
            <use href={`#${loop}`} fill="none" stroke="#00C987" strokeWidth="7" strokeLinecap="round" strokeDasharray="60 294.19" strokeDashoffset={(-flow).toFixed(2)} />
          </g>
        </g>
      </svg>
      {wordmark ? (
        <div style={{ marginTop: -18 * scale, opacity: wm, transform: `translateY(${((1 - wm) * 12 * scale).toFixed(1)}px)`, textAlign: "center", lineHeight: 1 }}>
          <div style={{ fontFamily: "var(--font-trailer-sans)", fontWeight: 800, fontSize: 30 * scale, letterSpacing: "0.22em", paddingLeft: "0.22em", ...sheenStyle }}>PAYZEN</div>
          <div style={{ fontFamily: "var(--font-trailer-sans)", fontWeight: 500, fontSize: 9.5 * scale, letterSpacing: "0.62em", paddingLeft: "0.62em", marginTop: 6 * scale, color: "#A6B0AC" }}>WALLET</div>
        </div>
      ) : null}
    </div>
  );
}

/** Static finished mark (same geometry), for UI inside scenes. */
export function Mark({ size = 32, primary = "#F5F7F6", accent = "#00C987" }: { size?: number; primary?: string; accent?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="34 34 172 172" width={size} height={size} aria-hidden>
      <defs>
        <clipPath id={`mk-c-${uid}`}>
          <polygon points="0,0 240,0 120,120" />
          <polygon points="0,240 240,240 120,120" />
        </clipPath>
        <rect id={`mk-l-${uid}`} x="52" y="84" width="136" height="72" rx="36" ry="36" />
      </defs>
      <use href={`#mk-l-${uid}`} transform="rotate(45 120 120)" fill="none" stroke={primary} strokeWidth="20" />
      <use href={`#mk-l-${uid}`} transform="rotate(-45 120 120)" fill="none" stroke={accent} strokeWidth="20" />
      <g clipPath={`url(#mk-c-${uid})`}>
        <use href={`#mk-l-${uid}`} transform="rotate(45 120 120)" fill="none" stroke={primary} strokeWidth="20" />
      </g>
    </svg>
  );
}
