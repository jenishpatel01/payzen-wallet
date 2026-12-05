import type { ReactNode } from "react";
import { KeyRound, ScanFace, ShieldCheck } from "lucide-react";
import { SCENES, SOUND } from "../cues";
import { ease, rng, seg } from "../motion";
import { Eyebrow, KineticText } from "../parts/kinetic-text";
import { Particles } from "../parts/particles";

const CX = 960;
const CY = 430;

/** Decorative hex ring text (random, not a key). */
const HEX = (() => {
  const r = rng(77);
  const h = "0123456789abcdef";
  return Array.from({ length: 150 }, (_, i) => (i % 5 === 4 ? " " : h[Math.floor(r() * 16)])).join("");
})();

/**
 * 31–37 s · Ownership. A cryptographic seal assembles around a Face ID
 * glyph that scans and locks. Every claim on screen is something the app
 * does today: biometric-gated signing, keys kept on the device (never by
 * PAYZEN), and each transaction checked before it is signed.
 */
export function SecurityScene({ t }: { t: number }) {
  const [start, end] = SCENES.security;
  const lt = t - start;
  const dur = end - start;
  const enter = seg(lt, -0.3, 1.0, ease.out);
  const exit = seg(lt, dur - 0.55, dur + 0.4, ease.in);
  const tilt = 52 - 40 * seg(lt, 0, 2.6, ease.out);
  const scale = (1.25 - 0.25 * seg(lt, 0, 2.6, ease.out)) * (1 + exit * 0.5);
  const scanA = SOUND.securityScan[0] - start;
  const scanB = SOUND.securityScan[1] - start;
  const lockAt = SOUND.securityLock - start;
  const draw = seg(lt, 0.35, 1.5, ease.inOut);
  const scanY = seg(lt, scanA, scanB, ease.inOut);
  const locked = seg(lt, lockAt, lockAt + 0.35, ease.out);

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "radial-gradient(70% 70% at 50% 40%, #0c1615, #040606 70%)" }}>
      <Particles t={t} seed={61} count={50} opacity={0.6 * enter * (1 - exit)} speed={0.5} />
      <div style={{ position: "absolute", left: CX - 520, top: CY - 520, width: 1040, height: 1040, borderRadius: 520, background: `radial-gradient(closest-side, rgba(0,201,135,${0.12 + 0.16 * locked}), transparent)`, opacity: enter * (1 - exit) }} />

      <div style={{ position: "absolute", inset: 0, perspective: 1600, perspectiveOrigin: `${CX}px ${CY}px`, opacity: enter * (1 - exit), filter: exit > 0 ? `blur(${(exit * 10).toFixed(1)}px)` : undefined }}>
        <div style={{ position: "absolute", left: CX - 400, top: CY - 400, width: 800, height: 800, transform: `rotateX(${tilt.toFixed(2)}deg) scale(${scale.toFixed(4)})`, transformStyle: "preserve-3d" }}>
          <svg width="800" height="800" viewBox="-400 -400 800 800" style={{ position: "absolute", inset: 0, overflow: "visible" }} aria-hidden>
            <defs>
              <path id="sec-hex" d="M 0 -300 A 300 300 0 1 1 -0.1 -300" />
            </defs>
            <circle r="360" fill="none" stroke="rgba(166,176,172,0.22)" strokeWidth="1" strokeDasharray="2 12" transform={`rotate(${lt * 8})`} />
            <g transform={`rotate(${-lt * 11})`} opacity={seg(lt, 0.2, 1.0)}>
              <text fill="rgba(143,240,201,0.42)" fontFamily="var(--font-trailer-mono)" fontSize="15" letterSpacing="3.2">
                <textPath href="#sec-hex">{HEX}</textPath>
              </text>
            </g>
            <circle r="238" fill="none" stroke="rgba(245,247,246,0.12)" strokeWidth="1.2" />
            <circle r="238" fill="none" stroke="#00C987" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={`${(260 + 1235 * locked).toFixed(1)} 1600`} transform={`rotate(${-90 + lt * 70 * (1 - locked)})`} style={{ filter: "drop-shadow(0 0 8px #00C987)" }} />
            {Array.from({ length: 48 }, (_, i) => {
              const a = (i / 48) * Math.PI * 2;
              const on = seg(lt, 0.3 + i * 0.012, 0.6 + i * 0.012);
              return <line key={i} x1={Math.cos(a) * 200} y1={Math.sin(a) * 200} x2={Math.cos(a) * (i % 4 ? 208 : 216)} y2={Math.sin(a) * (i % 4 ? 208 : 216)} stroke="rgba(245,247,246,0.35)" strokeWidth="1.4" opacity={on} />;
            })}
          </svg>
        </div>

        {/* The seal: shield with Face ID */}
        <div style={{ position: "absolute", left: CX - 150, top: CY - 170, width: 300, height: 340 }}>
          <svg width="300" height="340" viewBox="0 0 300 340" aria-hidden style={{ overflow: "visible" }}>
            <defs>
              <linearGradient id="sec-shield" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#1f2926" />
                <stop offset="1" stopColor="#0b0f0e" />
              </linearGradient>
              <clipPath id="sec-clip">
                <path d="M150 12 L268 56 V160 C268 240 214 296 150 326 C86 296 32 240 32 160 V56 Z" />
              </clipPath>
            </defs>
            <path d="M150 12 L268 56 V160 C268 240 214 296 150 326 C86 296 32 240 32 160 V56 Z" fill="url(#sec-shield)" stroke={`rgba(${Math.round(166 - 166 * locked)},${Math.round(176 + 25 * locked)},${Math.round(172 - 37 * locked)},${0.35 + 0.65 * locked})`} strokeWidth="2" style={{ filter: locked > 0 ? `drop-shadow(0 0 ${(18 * locked).toFixed(1)}px rgba(0,201,135,0.6))` : undefined }} strokeDasharray="900" strokeDashoffset={900 * (1 - draw)} />
            <g transform="translate(103 115)" stroke={locked > 0.5 ? "#00C987" : "#F5F7F6"} strokeWidth="5" strokeLinecap="round" fill="none" opacity={seg(lt, 0.8, 1.3)}>
              <path d="M0 26V14A14 14 0 0 1 14 0h12M68 0h12a14 14 0 0 1 14 14v12M94 68v12a14 14 0 0 1-14 14H68M26 94H14A14 14 0 0 1 0 80V68" />
              <path d="M30 34v8M64 34v8M47 36v24h-5M33 72c8 6 20 6 28 0" opacity={1 - locked} />
              <path d="M24 49l16 16 31-33" strokeDasharray="70" strokeDashoffset={70 * (1 - locked)} />
            </g>
            <g clipPath="url(#sec-clip)">
              <rect x="0" y={20 + scanY * 300} width="300" height="3" fill="#8FF0C9" opacity={scanY > 0 && scanY < 1 ? 0.85 : 0} style={{ filter: "drop-shadow(0 0 10px #00C987)" }} />
              <rect x="0" y={20 + scanY * 300 - 70} width="300" height="70" fill="url(#sec-scan)" opacity={scanY > 0 && scanY < 1 ? 0.35 : 0} />
            </g>
            <defs>
              <linearGradient id="sec-scan" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#00C987" stopOpacity="0" />
                <stop offset="1" stopColor="#00C987" stopOpacity="0.6" />
              </linearGradient>
            </defs>
          </svg>
        </div>

        <Chip lt={lt} at={1.5} x={330} y={250} icon={<ScanFace size={22} color="#00C987" />} title="Face ID to sign" body="Biometrics before every signature" />
        <Chip lt={lt} at={1.75} x={1270} y={250} icon={<KeyRound size={22} color="#00C987" />} title="Keys stay on this device" body="PAYZEN never has them" />
        <Chip lt={lt} at={2.0} x={1270} y={520} icon={<ShieldCheck size={22} color="#00C987" />} title="Checked before you sign" body="What you review is what gets signed" />
      </div>

      <div style={{ position: "absolute", left: 0, right: 0, bottom: 74, display: "flex", flexDirection: "column", alignItems: "center", gap: 22, opacity: 1 - exit }}>
        <Eyebrow opacity={seg(lt, 2.4, 3.0) * (1 - seg(lt, dur - 0.9, dur - 0.4))}>NON-CUSTODIAL BY DESIGN</Eyebrow>
        <KineticText text="YOUR KEYS. YOUR CONTROL." t={lt} start={2.6} end={dur - 0.3} size={54} weight={700} tracking={0.2} stagger={0.03} accent={["CONTROL."]} />
      </div>
    </div>
  );
}

function Chip({ lt, at, x, y, icon, title, body }: { lt: number; at: number; x: number; y: number; icon: ReactNode; title: string; body: string }) {
  const p = seg(lt, at, at + 0.7, ease.out);
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        display: "flex",
        alignItems: "center",
        gap: 16,
        padding: "18px 24px 18px 18px",
        borderRadius: 20,
        background: "linear-gradient(160deg, rgba(37,46,43,0.72), rgba(16,19,19,0.72))",
        border: "1px solid rgba(245,247,246,0.10)",
        backdropFilter: "blur(12px)",
        boxShadow: "0 20px 50px -20px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.06)",
        opacity: p,
        transform: `translateY(${((1 - p) * 24).toFixed(1)}px)`,
        filter: p < 1 ? `blur(${((1 - p) * 8).toFixed(1)}px)` : undefined,
      }}
    >
      <div style={{ width: 46, height: 46, borderRadius: 14, background: "rgba(0,201,135,0.12)", display: "grid", placeItems: "center" }}>{icon}</div>
      <div>
        <div style={{ fontFamily: "var(--font-trailer-sans)", fontWeight: 700, fontSize: 21, color: "#F5F7F6" }}>{title}</div>
        <div style={{ fontFamily: "var(--font-trailer-sans)", fontWeight: 500, fontSize: 16, color: "#A6B0AC", marginTop: 4 }}>{body}</div>
      </div>
    </div>
  );
}
