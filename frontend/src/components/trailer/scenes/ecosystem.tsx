/* eslint-disable @next/next/no-img-element -- frame capture needs eager, already-decoded images */
import { ECOSYSTEM_NODE_START, ECOSYSTEM_NODE_STEP, SCENES } from "../cues";
import { ASSETS, NETWORKS } from "../assets";
import { ease, seg } from "../motion";
import { Eyebrow, KineticText } from "../parts/kinetic-text";
import { Particles } from "../parts/particles";
import { Mark } from "../parts/timed-logo";

const CX = 960;
const CY = 440;
const F = 1500;

/** Project a point on a horizontal ring (radius r, angle a) through a pitched camera. */
function project(r: number, a: number, pitch: number, lift = 0) {
  const X = r * Math.cos(a);
  const Z = r * Math.sin(a);
  const Y = lift;
  const y2 = Y * Math.cos(pitch) - Z * Math.sin(pitch);
  const z2 = Y * Math.sin(pitch) + Z * Math.cos(pitch);
  const s = F / (F + z2);
  return { x: CX + X * s, y: CY + y2 * s, s, z: z2 };
}

/**
 * 12–19 s · PAYZEN at the centre of the networks in its catalogue: a slow
 * camera orbit around a tilted ring, connections drawing out one by one with
 * data pulses travelling inward, assets on a counter-rotating inner ring.
 */
export function EcosystemScene({ t }: { t: number }) {
  const [start, end] = SCENES.ecosystem;
  const lt = t - start;
  const dur = end - start;
  const enter = seg(lt, -0.2, 1.2, ease.out);
  const exit = seg(lt, dur - 0.6, dur + 0.4, ease.in);
  const pitch = ((7 + 11 * seg(lt, 0, 4.5, ease.inOut)) * Math.PI) / 180;
  const orbit = lt * 0.16 + 0.35;
  const zoom = 1.28 - 0.28 * seg(lt, 0, 3.2, ease.out) + 2.2 * exit;
  const R = 560;
  const r2 = 370;

  const nodes = NETWORKS.map((n, i) => {
    const a = orbit + (i / NETWORKS.length) * Math.PI * 2;
    const p = project(R, a, pitch, 0);
    const appear = seg(t, ECOSYSTEM_NODE_START + i * ECOSYSTEM_NODE_STEP, ECOSYSTEM_NODE_START + i * ECOSYSTEM_NODE_STEP + 0.7, ease.out);
    return { ...n, ...p, appear, i };
  });
  const inner = ASSETS.map((as, i) => {
    const a = -lt * 0.24 + (i / ASSETS.length) * Math.PI * 2;
    return { ...as, ...project(r2, a, pitch, 20), appear: seg(lt, 1.4 + i * 0.07, 2.1 + i * 0.07, ease.out) };
  });
  const depthAlpha = (z: number, r: number) => 0.38 + 0.62 * (1 - (z + r) / (2 * r));
  const all = [...nodes.map((n) => ({ kind: "net" as const, n })), ...inner.map((n) => ({ kind: "asset" as const, n }))].sort((a, b) => b.n.z - a.n.z);

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "radial-gradient(80% 70% at 50% 45%, #0d1514, #040606 70%)" }}>
      <Particles t={t} seed={37} count={60} opacity={0.7 * enter * (1 - exit)} speed={0.7} />
      <div style={{ position: "absolute", inset: 0, transform: `scale(${zoom.toFixed(4)})`, transformOrigin: `${CX}px ${CY}px`, opacity: enter * (1 - seg(lt, dur - 0.35, dur + 0.3)), filter: exit > 0 ? `blur(${(exit * 12).toFixed(1)}px)` : undefined }}>
        {/* Orbit guides */}
        <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }} aria-hidden>
          <defs>
            <linearGradient id="eco-line" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#00C987" stopOpacity="0.9" />
              <stop offset="1" stopColor="#8FF0C9" stopOpacity="0.15" />
            </linearGradient>
          </defs>
          {[R, r2].map((rr, k) => {
            const pts = Array.from({ length: 121 }, (_, j) => project(rr, (j / 120) * Math.PI * 2, pitch, k ? 20 : 0));
            return <path key={rr} d={pts.map((p, j) => `${j ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ")} fill="none" stroke="rgba(166,176,172,0.16)" strokeWidth={1} strokeDasharray={k ? "2 7" : undefined} opacity={seg(lt, 0.2, 1.4)} />;
          })}
          {nodes.map((n) => {
            const len = Math.hypot(n.x - CX, n.y - CY);
            const pulse = (((lt - (n.i * ECOSYSTEM_NODE_STEP + 0.7)) / 1.7 + n.i * 0.13) % 1 + 1) % 1;
            const live = n.appear >= 1;
            const px = n.x + (CX - n.x) * pulse;
            const py = n.y + (CY - n.y) * pulse;
            const da = depthAlpha(n.z, R);
            return (
              <g key={n.id} opacity={da}>
                <line x1={CX} y1={CY} x2={n.x} y2={n.y} stroke="url(#eco-line)" strokeWidth={1.4} strokeDasharray={`${(len * n.appear).toFixed(1)} 4000`} opacity={0.55} />
                {live ? <circle cx={px} cy={py} r={3.2} fill="#8FF0C9" opacity={0.9 * Math.sin(pulse * Math.PI)} style={{ filter: "drop-shadow(0 0 6px #00C987)" }} /> : null}
              </g>
            );
          })}
        </svg>

        {/* Centre: PAYZEN in a glass orb with expanding signal rings */}
        {[0, 1, 2].map((k) => {
          const ph = ((lt * 0.55 + k / 3) % 1 + 1) % 1;
          return <div key={k} style={{ position: "absolute", left: CX - 110, top: CY - 110, width: 220, height: 220, borderRadius: 110, border: "1px solid rgba(143,240,201,0.5)", transform: `scale(${1 + ph * 1.6}) scaleY(${(0.35 + 0.65 * Math.cos(pitch)).toFixed(3)})`, opacity: (1 - ph) * 0.5 * enter }} />;
        })}
        <div style={{ position: "absolute", left: CX - 300, top: CY - 300, width: 600, height: 600, borderRadius: 300, background: "radial-gradient(closest-side, rgba(0,201,135,0.30), transparent)" }} />

        {all.map(({ kind, n }) => {
          if (kind === "net") {
            const nn = n as (typeof nodes)[number];
            const da = depthAlpha(nn.z, R);
            const blur = Math.max(0, (nn.z / R) * 2.6);
            const size = 78 * nn.s;
            return (
              <div key={nn.id} style={{ position: "absolute", left: nn.x, top: nn.y, width: 0, height: 0, zIndex: Math.round(1000 - nn.z), opacity: nn.appear * da, filter: blur > 0.3 ? `blur(${blur.toFixed(2)}px)` : undefined }}>
                <div style={{ position: "absolute", left: -size / 2, top: -size / 2, width: size, height: size, borderRadius: size / 2, background: "linear-gradient(160deg, rgba(37,46,43,0.95), rgba(16,19,19,0.95))", border: "1px solid rgba(245,247,246,0.14)", boxShadow: "0 0 30px rgba(0,201,135,0.18), inset 0 1px 0 rgba(255,255,255,0.08)", display: "grid", placeItems: "center", transform: `scale(${0.6 + 0.4 * nn.appear})` }}>
                  <img src={nn.logo} alt="" style={{ width: size * 0.52, height: size * 0.52, borderRadius: "50%" }} />
                </div>
                <div style={{ position: "absolute", top: size / 2 + 12, left: -120, width: 240, textAlign: "center", fontFamily: "var(--font-trailer-sans)", fontWeight: 600, fontSize: 17 * nn.s, color: "#F5F7F6", whiteSpace: "nowrap" }}>
                  {nn.name}
                  <div style={{ fontFamily: "var(--font-trailer-mono)", fontWeight: 400, fontSize: 11 * nn.s, letterSpacing: "0.2em", color: "#6F7A76", marginTop: 4 }}>{nn.kind}</div>
                </div>
              </div>
            );
          }
          const a = n as (typeof inner)[number];
          const size = 46 * a.s;
          return (
            <div key={a.symbol} style={{ position: "absolute", left: a.x - size / 2, top: a.y - size / 2, width: size, height: size, zIndex: Math.round(1000 - a.z), opacity: a.appear * depthAlpha(a.z, r2) * 0.9, filter: a.z > 60 ? `blur(${((a.z / r2) * 1.6).toFixed(2)}px)` : undefined }}>
              <img src={a.logo} alt="" style={{ width: size, height: size, borderRadius: "50%", boxShadow: "0 6px 18px rgba(0,0,0,0.5)" }} />
            </div>
          );
        })}

        <div style={{ position: "absolute", left: CX - 105, top: CY - 105, width: 210, height: 210, borderRadius: 105, zIndex: 1000, background: "radial-gradient(circle at 35% 30%, #26302d, #0c100f 70%)", border: "1px solid rgba(245,247,246,0.16)", boxShadow: "0 0 80px rgba(0,201,135,0.35), inset 0 0 40px rgba(0,201,135,0.12), inset 0 1px 0 rgba(255,255,255,0.12)", display: "grid", placeItems: "center", transform: `scale(${0.8 + 0.2 * enter})` }}>
          <Mark size={112} />
        </div>
      </div>

      <div style={{ position: "absolute", left: 0, right: 0, bottom: 74, display: "flex", flexDirection: "column", alignItems: "center", gap: 22, opacity: 1 - exit }}>
        <Eyebrow opacity={seg(lt, 2.3, 2.9) * (1 - seg(lt, dur - 0.9, dur - 0.4))}>EVM · SOLANA · BITCOIN · TRON</Eyebrow>
        <KineticText text="YOUR CRYPTO ECOSYSTEM, CONNECTED." t={lt} start={2.55} end={dur - 0.35} size={46} weight={700} tracking={0.18} stagger={0.024} accent={["CONNECTED."]} />
      </div>
    </div>
  );
}
