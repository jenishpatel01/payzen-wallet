import { PHONE_TAPS, PHONE_TIMES, SCENES } from "../cues";
import { ease, impulse, kf, seg, window01 } from "../motion";
import { Particles } from "../parts/particles";
import { PhoneDevice } from "../parts/phone-device";
import { PhoneApp } from "../phone-app/phone-app";

const CAPTIONS = [
  { a: 0.5, b: 4.3, n: "01", title: "Your portfolio", body: "Every asset, every network, one balance." },
  { a: 4.45, b: 7.95, n: "02", title: "Send", body: "Paste an address. PAYZEN flags anything new." },
  { a: 8.0, b: 10.85, n: "03", title: "Review, then sign", body: "Fee, network and total before Face ID." },
  { a: 10.95, b: 12.2, n: "04", title: "Confirmed", body: "Tracked from the chain, step by step." },
];

/**
 * 19–31 s · The centrepiece: the Magic UI iPhone in a lit 3D space, with the
 * PAYZEN app being used as one continuous session (see phone-app/phone-app.tsx).
 * The device leans into each tap, the camera pushes in for the amount and
 * review steps, and captions on the left name each step.
 */
export function PhoneScene({ t }: { t: number }) {
  const u = t - SCENES.phone[0];
  const T = PHONE_TIMES;

  const enter = seg(u, -0.2, T.enterEnd, ease.out);
  const exit = seg(u, T.exit[0], T.exit[1] + 0.2, ease.in);
  const tapKick = PHONE_TAPS.reduce((s, tp) => s + impulse(u, tp.u, 20, 9) * (tp.kind === "key" ? 0.45 : 1), 0);

  const ry = -38 * (1 - enter) - 15 + 4 * Math.sin(u * 0.45) + 9 * seg(u, 7.6, 10.4, ease.inOut) + 6 * exit;
  const rx = 26 * (1 - enter) + 5 + 1.4 * Math.sin(u * 0.6) - 3 * seg(u, 7.6, 10.4, ease.inOut) + tapKick * 1.6;
  const rz = 7 * (1 - enter) - 1.5;
  const z = -520 * (1 - enter) - tapKick * 14 + 380 * exit;
  const y = 640 * (1 - enter) + 28;
  const cam = kf(u, [0, 4, 7.8, 9.2, 10.6, 11.6], [1, 1.04, 1.05, 1.13, 1.16, 1.06], ease.inOut);
  const camX = kf(u, [0, 7.8, 9.2, 11.6], [0, 0, -40, 0], ease.inOut);
  const glare = 0.5 + Math.sin(u * 0.45) * 0.35;

  return (
    <div style={{ position: "absolute", inset: 0, overflow: "hidden", background: "radial-gradient(60% 75% at 64% 50%, #102120, #060808 62%, #030404)" }}>
      {/* Key light behind the phone and a soft floor */}
      <div style={{ position: "absolute", left: 1235 - 520, top: 540 - 520, width: 1040, height: 1040, borderRadius: 520, background: "radial-gradient(closest-side, rgba(0,201,135,0.22), rgba(0,201,135,0.06) 55%, transparent)", opacity: enter * (1 - exit) }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 360, background: "linear-gradient(transparent, rgba(143,240,201,0.035))" }} />
      <Particles t={t} seed={51} count={36} opacity={0.5 * enter * (1 - exit)} speed={0.5} />

      <div style={{ position: "absolute", inset: 0, transform: `translateX(${camX}px) scale(${cam.toFixed(4)})`, transformOrigin: "64% 50%" }}>
        <div style={{ position: "absolute", inset: 0, perspective: 2000, perspectiveOrigin: "64% 45%" }}>
          <div
            style={{
              position: "absolute",
              left: 1235 - 216,
              top: 540 - 441,
              transformStyle: "preserve-3d",
              transform: `translate3d(0, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg) scale(0.98)`,
              opacity: Math.min(1, enter * 1.6) * (1 - seg(u, T.exit[0] + 0.35, T.exit[1] + 0.2)),
              filter: exit > 0 ? `blur(${(exit * 14).toFixed(1)}px)` : undefined,
            }}
          >
            <PhoneDevice glare={glare}>
              <PhoneApp u={u} />
            </PhoneDevice>
          </div>
        </div>
      </div>

      {/* Step captions */}
      <div style={{ position: "absolute", left: 190, top: 0, bottom: 0, width: 620, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        {CAPTIONS.map((cap) => {
          const v = window01(u, cap.a, cap.b, 0.45, 0.35, ease.out);
          if (v <= 0) return null;
          const inP = seg(u, cap.a, cap.a + 0.6, ease.out);
          return (
            <div key={cap.n} style={{ position: "absolute", top: 400, opacity: v * (1 - exit), transform: `translateY(${((1 - inP) * 26).toFixed(1)}px)`, filter: v < 1 ? `blur(${((1 - v) * 8).toFixed(1)}px)` : undefined }}>
              <div style={{ fontFamily: "var(--font-trailer-mono)", fontSize: 16, letterSpacing: "0.3em", color: "#00C987" }}>{cap.n} ——</div>
              <div style={{ fontFamily: "var(--font-trailer-sans)", fontWeight: 700, fontSize: 64, letterSpacing: "-0.02em", color: "#F5F7F6", marginTop: 18, lineHeight: 1.05 }}>{cap.title}</div>
              <div style={{ fontFamily: "var(--font-trailer-sans)", fontWeight: 500, fontSize: 24, color: "#A6B0AC", marginTop: 18, lineHeight: 1.4 }}>{cap.body}</div>
            </div>
          );
        })}
      </div>

      {/* Honesty label: this is a demonstration on sample data */}
      <div style={{ position: "absolute", left: 190, bottom: 70, fontFamily: "var(--font-trailer-mono)", fontSize: 13, letterSpacing: "0.22em", color: "#6F7A76", opacity: seg(u, 0.8, 1.6) * (1 - exit), display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ width: 6, height: 6, borderRadius: 3, background: "#F2B544" }} />
        DEMONSTRATION · SAMPLE DATA · SIMULATED TRANSACTION
      </div>
    </div>
  );
}
