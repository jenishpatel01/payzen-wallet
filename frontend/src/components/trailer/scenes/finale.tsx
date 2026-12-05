import { SCENES, SOUND } from "../cues";
import { bump, ease, seg } from "../motion";
import { KineticText } from "../parts/kinetic-text";
import { Particles } from "../parts/particles";
import { LOGO_REVEAL_DUR, TimedLogo } from "../parts/timed-logo";

/**
 * 44–50 s · The camera settles; the mark draws itself once more (faster),
 * an emerald light sweep crosses it, the name and line land, and the logo
 * holds until a gentle fade at the very end.
 */
export function FinaleScene({ t }: { t: number }) {
  const [start, end] = SCENES.finale;
  const lt = t - start;
  const speed = 1.5;
  const rStart = 0.35;
  const reveal = seg(lt, rStart, rStart + LOGO_REVEAL_DUR / speed, ease.linear);
  const doneAt = rStart + LOGO_REVEAL_DUR / speed;
  const post = lt >= doneAt ? lt - doneAt : null;
  const hit = SOUND.finaleHit - start;
  const sweep = seg(lt, hit - 0.1, hit + 1.0, ease.inOut);
  const enter = seg(lt, 0, 0.9, ease.out);
  const fadeOut = seg(t, end - 0.45, end, ease.inOut);
  const settle = 1.05 - 0.05 * seg(lt, 0, 5, ease.out);

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "#030404", opacity: 1 - fadeOut }}>
      <div style={{ position: "absolute", inset: 0, background: "radial-gradient(55% 50% at 50% 42%, rgba(0,201,135,0.16), transparent 70%)", opacity: enter }} />
      <Particles t={t} seed={91} count={60} opacity={0.7 * enter} speed={0.5} />

      {/* Anamorphic sweep on the hit */}
      <div style={{ position: "absolute", left: "50%", top: 360, width: 0, height: 0, opacity: bump(lt, hit + 0.15, 0.9) }}>
        <div style={{ position: "absolute", left: -1000, width: 2000, top: -1, height: 2, background: "linear-gradient(90deg, transparent, rgba(143,240,201,0.85) 30%, #fff 50%, rgba(143,240,201,0.85) 70%, transparent)" }} />
        <div style={{ position: "absolute", left: -800, width: 1600, top: -20, height: 40, background: "radial-gradient(50% 50% at 50% 50%, rgba(0,201,135,0.3), transparent)", filter: "blur(8px)" }} />
      </div>

      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 160, transform: `scale(${settle.toFixed(4)})`, transformOrigin: "50% 40%", opacity: enter }}>
        <TimedLogo reveal={reveal} post={post} width={700} wordmark={false} />
        <div style={{ marginTop: 6 }}>
          <KineticText text="PAYZEN WALLET" t={lt} start={1.55} size={84} weight={800} tracking={0.2} stagger={0.04} dur={0.9} />
        </div>
        <div
          style={{
            position: "absolute",
            top: 160 + 300 + 6,
            left: 0,
            right: 0,
            height: 100,
            pointerEvents: "none",
            background: `linear-gradient(100deg, transparent ${(sweep * 140 - 30).toFixed(1)}%, rgba(143,240,201,0.55) ${(sweep * 140 - 20).toFixed(1)}%, transparent ${(sweep * 140 - 10).toFixed(1)}%)`,
            mixBlendMode: "overlay",
            opacity: sweep > 0 && sweep < 1 ? 1 : 0,
          }}
        />
        <div style={{ marginTop: 30 }}>
          <KineticText text="THE FUTURE OF YOUR DIGITAL ASSETS." t={lt} start={2.45} size={24} weight={600} tracking={0.42} stagger={0.022} color="#A6B0AC" />
        </div>
      </div>
    </div>
  );
}
