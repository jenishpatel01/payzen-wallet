import type { CSSProperties, ReactNode } from "react";
import { Check } from "lucide-react";
import { SCENES } from "../cues";
import { SITE } from "../assets";
import { ease, kf, seg, velocity } from "../motion";
import { BrowserFrame, SITE_H, SiteScroll } from "../parts/browser";
import { KineticText } from "../parts/kinetic-text";
import { Particles } from "../parts/particles";
import { PhoneDevice } from "../parts/phone-device";
import { HomeScreen, StatusBar, TabBar } from "../phone-app/screens";
import { AssetIcon, CHANGE_PCT, ETH_MAIN, TOTAL, c, fiat, pct, token, value } from "../phone-app/kit";

const SHOTS = [SITE.darkHero, SITE.darkEcosystem, SITE.darkApp];
const scrollAt = (lt: number) => kf(lt, [0, 1.6, 2.3, 3.6, 4.3], [0, 0, SITE_H, SITE_H, SITE_H * 2], ease.inOut);

/**
 * 37–44 s · One ecosystem: the website (dark theme) floating behind, the
 * phone in front showing the same wallet, real app cards drifting at
 * different depths, emerald light trails linking the two surfaces, all on
 * one slow camera orbit. Ends with the camera pulling back into the finale.
 */
export function UnifiedScene({ t }: { t: number }) {
  const [start, end] = SCENES.unified;
  const lt = t - start;
  const dur = end - start;
  const enter = seg(lt, -0.3, 1.3, ease.out);
  const pull = seg(lt, dur - 1.1, dur + 0.5, ease.inOut);
  const orbit = -16 + 26 * seg(lt, 0, dur, ease.inOut);
  const groupScale = 0.8 * (0.92 + 0.08 * enter) * (1 - 0.5 * pull);
  const fade = 1 - seg(lt, dur - 0.5, dur + 0.45);
  const pos = scrollAt(lt);
  const trail = seg(lt, 0.9, 2.2, ease.inOut);

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "radial-gradient(80% 70% at 50% 45%, #0f1918, #040606 70%)" }}>
      <Particles t={t} seed={71} count={50} opacity={0.6 * enter * fade} speed={0.6} />
      <div style={{ position: "absolute", inset: 0, perspective: 2200, perspectiveOrigin: "50% 45%", opacity: enter * fade, filter: pull > 0 ? `blur(${(pull * 9).toFixed(1)}px)` : undefined }}>
        <div style={{ position: "absolute", left: 960, top: 520, transformStyle: "preserve-3d", transform: `rotateX(6deg) rotateY(${orbit.toFixed(2)}deg) scale(${groupScale.toFixed(4)})` }}>
          {/* Website, back left */}
          <div style={{ position: "absolute", left: -720 - 420, top: -476 - 30, transform: "translateZ(-420px) rotateY(16deg) scale(0.84)", transformStyle: "preserve-3d", filter: "brightness(0.92)" }}>
            <BrowserFrame theme="dark">
              <SiteScroll shots={SHOTS} pos={pos} vel={velocity(scrollAt, lt)} />
            </BrowserFrame>
          </div>

          {/* Light trails linking the two surfaces */}
          <svg width="1800" height="1000" viewBox="-900 -500 1800 1000" style={{ position: "absolute", left: -900, top: -500, overflow: "visible", transform: "translateZ(-120px)" }} aria-hidden>
            {[
              "M 380 -160 C 160 -330, -60 -300, -260 -210",
              "M 400 40 C 180 120, -40 40, -240 10",
              "M 420 240 C 220 380, -60 330, -300 220",
            ].map((d, i) => (
              <g key={i}>
                <path d={d} fill="none" stroke="rgba(0,201,135,0.25)" strokeWidth="2" pathLength={100} strokeDasharray={`${(100 * trail).toFixed(1)} 200`} />
                <path d={d} fill="none" stroke="#8FF0C9" strokeWidth="3" strokeLinecap="round" pathLength={100} strokeDasharray="10 90" strokeDashoffset={(-((lt * 34 + i * 30) % 100)).toFixed(1)} opacity={trail} style={{ filter: "drop-shadow(0 0 8px #00C987)" }} />
              </g>
            ))}
          </svg>

          {/* Phone, front right */}
          <div style={{ position: "absolute", left: 470 - 216, top: -441 + 20, transform: "translateZ(160px) rotateY(-20deg) scale(0.94)", transformStyle: "preserve-3d" }}>
            <PhoneDevice glare={0.3 + seg(lt, 0, dur) * 0.6}>
              <div style={{ position: "absolute", inset: 0 }}>
                <HomeScreen u={2.2} scroll={0} />
                <TabBar active={0} u={0} />
                <StatusBar />
              </div>
            </PhoneDevice>
          </div>

          {/* Real app cards in controlled depth */}
          <Float lt={lt} at={0.5} style={{ left: -860, top: -470, transform: "translateZ(260px)" }} phase={0.3}>
            <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 14, color: c.textSecondary, fontWeight: 500 }}>Total balance</div>
            <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 34, color: c.text, fontWeight: 600, letterSpacing: -0.8, fontVariantNumeric: "tabular-nums" }}>{fiat(TOTAL)}</div>
            <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 14, color: c.positive, fontWeight: 600 }}>{pct(CHANGE_PCT)} · 24h</div>
          </Float>
          <Float lt={lt} at={0.8} style={{ left: -120, top: -540, transform: "translateZ(-200px)" }} phase={1.4} blur={1.2}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 30, height: 30, borderRadius: 15, background: c.accent, display: "grid", placeItems: "center" }}>
                <Check size={16} color={c.onAccent} strokeWidth={3} />
              </div>
              <div>
                <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 16, color: c.text, fontWeight: 700 }}>Confirmed</div>
                <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 13, color: c.textSecondary, fontWeight: 500 }}>1.25 ETH on Ethereum · simulated</div>
              </div>
            </div>
          </Float>
          <Float lt={lt} at={1.1} style={{ left: -780, top: 300, transform: "translateZ(330px)" }} phase={2.2}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 330 }}>
              <AssetIcon symbol="ETH" networkId="ethereum" size={40} />
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 15, color: c.text, fontWeight: 600 }}>ETH</div>
                <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 13, color: c.textSecondary, fontWeight: 500 }}>
                  {fiat(ETH_MAIN.price)} <span style={{ color: c.positive }}>{pct(ETH_MAIN.change24h)}</span>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 15, color: c.text, fontWeight: 600 }}>{fiat(value(ETH_MAIN))}</div>
                <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 13, color: c.textSecondary, fontWeight: 500 }}>{token(ETH_MAIN.balance, "ETH")}</div>
              </div>
            </div>
          </Float>
          <Float lt={lt} at={1.4} style={{ left: -60, top: 330, transform: "translateZ(120px)" }} phase={3.1}>
            <div style={{ fontFamily: "var(--font-trailer-mono)", fontSize: 12, letterSpacing: "0.16em", color: c.textTertiary }}>WALLET HEALTH</div>
            <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
              {[1, 1, 1, 1, 0].map((on, i) => (
                <div key={i} style={{ width: 38, height: 6, borderRadius: 3, background: on ? c.accent : c.surfaceHigh }} />
              ))}
            </div>
            <div style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 14, color: c.textSecondary, marginTop: 10, fontWeight: 500 }}>Backup confirmed · Face ID on</div>
          </Float>
        </div>
      </div>

      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 300, background: "linear-gradient(transparent, rgba(3,4,4,0.9))" }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 74, display: "flex", justifyContent: "center" }}>
        <KineticText text="BUILT FOR THE WAY YOU MOVE." t={lt} start={1.7} end={dur - 0.9} size={50} weight={700} tracking={0.2} stagger={0.03} accent={["MOVE."]} />
      </div>
    </div>
  );
}

function Float({ lt, at, style, phase, blur = 0, children }: { lt: number; at: number; style: CSSProperties; phase: number; blur?: number; children: ReactNode }) {
  const p = seg(lt, at, at + 0.9, ease.out);
  const bob = Math.sin(lt * 0.9 + phase) * 10;
  return (
    <div
      style={{
        position: "absolute",
        ...style,
        transform: `${style.transform ?? ""} translateY(${(bob + (1 - p) * 40).toFixed(1)}px)`,
        opacity: p,
        padding: "18px 22px",
        borderRadius: 20,
        background: "linear-gradient(160deg, rgba(27,34,32,0.92), rgba(16,19,19,0.92))",
        border: "1px solid rgba(245,247,246,0.10)",
        boxShadow: "0 30px 60px -20px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.06)",
        filter: blur ? `blur(${blur}px)` : undefined,
      }}
    >
      {children}
    </div>
  );
}
