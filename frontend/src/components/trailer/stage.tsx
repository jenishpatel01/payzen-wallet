import { ease, seg } from "./motion";
import { SCENES, STAGE_H, STAGE_W, type SceneId } from "./cues";
import { EcosystemScene } from "./scenes/ecosystem";
import { FinaleScene } from "./scenes/finale";
import { OpeningScene } from "./scenes/opening";
import { PhoneScene } from "./scenes/phone";
import { SecurityScene } from "./scenes/security";
import { UnifiedScene } from "./scenes/unified";
import { WebsiteScene } from "./scenes/website";

const SCENE_COMPONENTS: Record<SceneId, (p: { t: number }) => React.ReactNode> = {
  opening: OpeningScene,
  website: WebsiteScene,
  ecosystem: EcosystemScene,
  phone: PhoneScene,
  security: SecurityScene,
  unified: UnifiedScene,
  finale: FinaleScene,
};

/** How long a scene stays mounted outside its window, so transitions can overlap. */
const PAD_BEFORE = 0.45;
const PAD_AFTER = 0.5;

const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

/** The 1920×1080 film frame at time t. Pure: the same t always draws the same picture. */
export function Stage({ t }: { t: number }) {
  const frame = Math.floor(t * 24); // grain re-seeds at a film-like 24 Hz, independent of FPS
  return (
    <div style={{ position: "relative", width: STAGE_W, height: STAGE_H, overflow: "hidden", background: "#030404", fontFamily: "var(--font-trailer-sans)" }}>
      {(Object.keys(SCENES) as SceneId[]).map((id, i) => {
        const [a, b] = SCENES[id];
        if (t < a - PAD_BEFORE || t > b + PAD_AFTER) return null;
        const Scene = SCENE_COMPONENTS[id];
        return (
          // Each scene dissolves in over the previous one's exit.
          <div key={id} style={{ position: "absolute", inset: 0, zIndex: i, opacity: i === 0 ? 1 : seg(t, a - 0.35, a + 0.25, ease.inOut) }}>
            <Scene t={t} />
          </div>
        );
      })}
      {/* Lens vignette */}
      <div aria-hidden style={{ position: "absolute", inset: 0, zIndex: 50, pointerEvents: "none", background: "radial-gradient(120% 95% at 50% 50%, transparent 55%, rgba(0,0,0,0.55) 100%)" }} />
      {/* Film grain, re-seeded every frame (offset only, so it is deterministic) */}
      <div aria-hidden style={{ position: "absolute", inset: -40, zIndex: 51, pointerEvents: "none", backgroundImage: GRAIN, backgroundPosition: `${(frame * 73) % 220}px ${(frame * 131) % 220}px`, opacity: 0.055, mixBlendMode: "screen" }} />
    </div>
  );
}
