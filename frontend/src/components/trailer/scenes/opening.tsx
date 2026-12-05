import { SCENES } from "../cues";
import { bump, ease, seg } from "../motion";
import { KineticText } from "../parts/kinetic-text";
import { Particles } from "../parts/particles";
import { LOGO_REVEAL_DUR, TimedLogo } from "../parts/timed-logo";

/**
 * 0–5 s · Darkness → an emerald light → the PAYZEN reveal → "YOUR ASSETS. YOUR CONTROL."
 * Ends by pushing through the logo into black.
 */
export function OpeningScene({ t }: { t: number }) {
  const [, end] = SCENES.opening;
  const revealStart = 1.1;
  const reveal = seg(t, revealStart, revealStart + LOGO_REVEAL_DUR, ease.linear);
  const post = t >= revealStart + LOGO_REVEAL_DUR ? t - revealStart - LOGO_REVEAL_DUR : null;

  const glow = seg(t, 0.3, 2.6, ease.inOut);
  const streak = seg(t, 0.45, 1.55, ease.out);
  const streakFade = 1 - 0.65 * seg(t, 1.6, 3.2);
  const push = seg(t, 0, end, ease.inOut);
  const exit = seg(t, end - 0.55, end + 0.35, ease.in);
  const camScale = 0.93 + 0.07 * push + exit * 1.6;

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "#030404" }}>
      {/* Deep emerald atmosphere rising out of the dark */}
      <div style={{ position: "absolute", inset: 0, opacity: glow * (1 - exit), background: "radial-gradient(60% 55% at 50% 52%, rgba(0,201,135,0.20), rgba(0,201,135,0.05) 45%, transparent 75%)" }} />
      <div style={{ position: "absolute", inset: 0, opacity: glow * 0.7 * (1 - exit), background: "radial-gradient(35% 20% at 50% 100%, rgba(143,240,201,0.10), transparent)" }} />

      {/* Anamorphic light: a point that blooms into a horizontal streak */}
      <div style={{ position: "absolute", left: "50%", top: 410, width: 0, height: 0, opacity: (1 - exit) * streakFade }}>
        <div style={{ position: "absolute", left: -900 * streak, width: 1800 * streak, top: -1, height: 2, background: "linear-gradient(90deg, transparent, rgba(143,240,201,0.9) 35%, #ffffff 50%, rgba(143,240,201,0.9) 65%, transparent)", filter: "blur(0.6px)" }} />
        <div style={{ position: "absolute", left: -700 * streak, width: 1400 * streak, top: -14, height: 28, background: "radial-gradient(50% 50% at 50% 50%, rgba(0,201,135,0.35), transparent)", filter: "blur(6px)" }} />
        <div style={{ position: "absolute", left: -60, top: -60, width: 120, height: 120, borderRadius: 60, background: "radial-gradient(closest-side, rgba(255,255,255,0.95), rgba(143,240,201,0.5) 35%, transparent)", opacity: seg(t, 0.35, 0.9) * (1 - seg(t, 1.3, 2.4)), transform: `scale(${0.4 + streak})` }} />
      </div>

      <Particles t={t} seed={11} count={70} opacity={seg(t, 0.5, 2.2) * (1 - exit)} speed={0.8} />

      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          paddingTop: 196,
          transform: `scale(${camScale.toFixed(4)})`,
          transformOrigin: "50% 38%",
          opacity: 1 - exit,
          filter: exit > 0 ? `blur(${(exit * 16).toFixed(1)}px)` : undefined,
        }}
      >
        <TimedLogo reveal={reveal} post={post} width={1000} wordmarkSheen={t > 3.55 ? seg(t, 3.55, 4.6, ease.inOut) : null} />
      </div>

      <div style={{ position: "absolute", left: 0, right: 0, top: 768, display: "flex", justifyContent: "center", opacity: 1 - exit }}>
        <KineticText text="YOUR ASSETS. YOUR CONTROL." t={t} start={3.25} size={30} weight={600} tracking={0.42} stagger={0.03} accent={["CONTROL."]} />
      </div>

      {/* Light flare as the camera passes through the mark */}
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(40% 40% at 50% 38%, rgba(143,240,201,0.55), transparent 70%)", opacity: 0.6 * bump(t, end - 0.12, 0.32), mixBlendMode: "screen" }} />
    </div>
  );
}
