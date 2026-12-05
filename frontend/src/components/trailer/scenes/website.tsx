import { SCENES } from "../cues";
import { SITE } from "../assets";
import { ease, kf, seg, velocity } from "../motion";
import { BrowserFrame, SITE_H, SiteScroll } from "../parts/browser";
import { KineticText } from "../parts/kinetic-text";
import { Particles } from "../parts/particles";

const SHOTS = [SITE.lightHero, SITE.lightCapabilities, SITE.lightAssets, SITE.lightNetworks];

/** Scroll position through the stacked captures (local seconds → px). */
function scrollAt(lt: number) {
  return kf(lt, [0, 2.15, 2.85, 4.05, 4.75, 5.75, 6.4], [0, 0, SITE_H, SITE_H + 26, SITE_H * 2, SITE_H * 2 + 22, SITE_H * 3], ease.inOut);
}

/**
 * 5–12 s · The real PAYZEN website in a browser rising out of the dark,
 * a slow camera push, the hero lit from the top down, then an eased scroll
 * through Capabilities → "One Wallet. Multiple Digital Assets." → Networks.
 */
export function WebsiteScene({ t }: { t: number }) {
  const [start, end] = SCENES.website;
  const lt = t - start;
  const dur = end - start;

  const enter = seg(lt, -0.15, 1.7, ease.out);
  const exit = seg(lt, dur - 0.75, dur + 0.4, ease.in);
  const rx = 24 * (1 - enter) + 7 * enter - 4 * seg(lt, 1.7, dur - 0.6) + 10 * exit;
  const ry = -20 * (1 - enter) - 7 * enter + 11 * seg(lt, 1.2, dur - 0.6, ease.inOut) + 30 * exit;
  const z = -900 * (1 - enter) - 160 * enter + 150 * seg(lt, 1.2, dur - 0.6, ease.inOut) - 700 * exit;
  const y = 140 * (1 - enter) - 60;
  const lit = 0.18 + 0.82 * seg(lt, 0.1, 1.5, ease.inOut);
  const pos = scrollAt(lt);
  const vel = velocity(scrollAt, lt);

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "radial-gradient(70% 60% at 50% 0%, #121918, #050707 70%)" }}>
      <div style={{ position: "absolute", left: "50%", top: 140, width: 1500, height: 900, marginLeft: -750, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(0,201,135,0.16), transparent)", opacity: enter * (1 - exit) }} />
      <Particles t={t} seed={23} count={40} opacity={0.6 * enter * (1 - exit)} speed={0.6} />

      <div style={{ position: "absolute", inset: 0, perspective: 1900, perspectiveOrigin: "50% 40%" }}>
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            transformStyle: "preserve-3d",
            transform: `translate(-50%, -50%) translate3d(0, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(0.86)`,
            opacity: Math.min(1, enter * 1.4) * (1 - exit),
            filter: `brightness(${lit.toFixed(3)})${exit > 0 ? ` blur(${(exit * 10).toFixed(1)}px)` : ""}`,
          }}
        >
          <BrowserFrame theme="dark">
            <SiteScroll shots={SHOTS} pos={pos} vel={vel} reveal={seg(lt, 0.35, 2.0, ease.inOut)} />
            {/* Studio light sliding across the glass */}
            <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: `linear-gradient(105deg, transparent ${(-30 + lt * 18).toFixed(1)}%, rgba(255,255,255,0.10) ${(-18 + lt * 18).toFixed(1)}%, transparent ${(-6 + lt * 18).toFixed(1)}%)` }} />
          </BrowserFrame>
          {/* Floor reflection */}
          <div style={{ position: "absolute", left: 0, right: 0, top: "100%", height: 260, marginTop: 14, transform: "scaleY(-1)", opacity: 0.12, WebkitMaskImage: "linear-gradient(to top, #000, transparent 70%)", maskImage: "linear-gradient(to top, #000, transparent 70%)", background: "linear-gradient(#cfd6d3, #0b0e0e)", borderRadius: 18 }} />
        </div>
      </div>

      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 300, background: "linear-gradient(transparent, rgba(3,4,4,0.85))", pointerEvents: "none" }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 64, display: "flex", justifyContent: "center" }}>
        <KineticText text="ONE WALLET. MULTIPLE POSSIBILITIES." t={lt} start={3.55} end={dur - 0.35} size={44} weight={700} tracking={0.2} stagger={0.026} accent={["MULTIPLE", "POSSIBILITIES."]} />
      </div>
    </div>
  );
}
