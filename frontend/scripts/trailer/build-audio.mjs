#!/usr/bin/env node
/**
 * Synthesises the trailer soundtrack: every sound is generated here from
 * oscillators and noise (no samples, no third-party music), so it is
 * original and free to use. Cue times are read from the same file the
 * scenes use (src/components/trailer/cues.ts), so sound and picture match.
 *
 * Usage: node scripts/trailer/build-audio.mjs [outDir]
 *   → <outDir>/payzen-trailer.wav (48 kHz, 16-bit stereo, 50 s)
 *   → public/trailer/audio/payzen-trailer.m4a (AAC 256k, for the preview page)
 * Needs Node 22.18+ (type stripping) and ffmpeg on PATH for the .m4a.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { DURATION, ECOSYSTEM_NODE_COUNT, ECOSYSTEM_NODE_START, ECOSYSTEM_NODE_STEP, PHONE_TAPS, PHONE_TIMES, SCENES, SOUND } from "../../src/components/trailer/cues.ts";

const SR = 48000;
const N = Math.round(SR * DURATION);
const L = new Float32Array(N);
const R = new Float32Array(N);
const RL = new Float32Array(N); // reverb send
const RR = new Float32Array(N);
const TAU = Math.PI * 2;

// ───────────────────────── utilities ─────────────────────────
let seed = 0x9e3779b9;
const rand = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return ((seed >>> 0) / 4294967296) * 2 - 1;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (x) => x * x * (3 - 2 * x);
const db = (d) => Math.pow(10, d / 20);
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** Mix a mono sample into the bus with equal-power pan (-1..1) and a reverb send. */
function put(i, v, pan = 0, send = 0) {
  if (i < 0 || i >= N) return;
  const a = (pan + 1) * 0.25 * Math.PI;
  const l = v * Math.cos(a);
  const r = v * Math.sin(a);
  L[i] += l;
  R[i] += r;
  if (send) {
    RL[i] += l * send;
    RR[i] += r * send;
  }
}

/** RBJ biquad with per-call coefficient update. */
function biquad() {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  let b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  return {
    set(type, f, q = 0.707) {
      const w = (TAU * clamp(f, 10, SR * 0.45)) / SR;
      const cw = Math.cos(w), sw = Math.sin(w), al = sw / (2 * q);
      let n0, n1, n2;
      const d0 = 1 + al;
      if (type === "lp") [n0, n1, n2] = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2];
      else if (type === "hp") [n0, n1, n2] = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2];
      else [n0, n1, n2] = [al, 0, -al]; // band-pass (0 dB peak)
      b0 = n0 / d0; b1 = n1 / d0; b2 = n2 / d0; a1 = (-2 * cw) / d0; a2 = (1 - al) / d0;
    },
    run(x) {
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    },
  };
}

// Band-limited saw wavetable (24 harmonics) for the pad.
const TW = 4096;
const SAW = new Float32Array(TW);
for (let i = 0; i < TW; i++) for (let h = 1; h <= 24; h++) SAW[i] += Math.sin((TAU * h * i) / TW) / h;
const tab = (ph) => SAW[Math.floor(((ph % 1) + 1) % 1 * TW)];

// ───────────────────────── instruments ─────────────────────────

/** Deep, restrained impact: pitched sub drop + soft noise body + transient. */
function impact(t0, gain = 0.7, dur = 2.2) {
  const s0 = Math.round(t0 * SR);
  const lp = biquad();
  let ph = 0;
  for (let k = 0; k < dur * SR; k++) {
    const t = k / SR;
    const f = 34 + 92 * Math.exp(-t * 14);
    ph += f / SR;
    const sub = Math.sin(TAU * ph) * Math.exp(-t * 2.1) * (1 - Math.exp(-t * 400));
    lp.set("lp", 180 + 1400 * Math.exp(-t * 9));
    const body = lp.run(rand()) * Math.exp(-t * 6) * 0.9;
    const click = k < 240 ? rand() * (1 - k / 240) * 0.25 : 0;
    put(s0 + k, gain * (Math.tanh(sub * 1.6) * 0.95 + body + click), 0, 0.35);
  }
}

/** Air movement: band-passed noise sweeping up then down, panned across. */
function whoosh(tc, gain = 0.42, dur = 1.15, dir = 1) {
  const s0 = Math.round((tc - dur * 0.62) * SR);
  const bp = biquad();
  const bp2 = biquad();
  for (let k = 0; k < dur * SR; k++) {
    const p = k / (dur * SR);
    const env = Math.pow(Math.sin(Math.PI * Math.pow(p, 0.8)), 2.2);
    const f = p < 0.62 ? 250 + 3200 * smooth(p / 0.62) : 3450 - 2700 * smooth((p - 0.62) / 0.38);
    if (k % 16 === 0) {
      bp.set("bp", f, 0.9);
      bp2.set("bp", f * 1.9, 1.4);
    }
    const n = rand();
    const v = (bp.run(n) * 1.0 + bp2.run(n) * 0.45) * env;
    put(s0 + k, gain * v * 2.2, dir * (p * 1.6 - 0.8), 0.25);
  }
}

/** Tension riser into a hit. */
function riser(a, b, gain = 0.32) {
  const s0 = Math.round(a * SR);
  const n = Math.round((b - a) * SR);
  const hp = biquad();
  let ph1 = 0, ph2 = 0;
  for (let k = 0; k < n; k++) {
    const p = k / n;
    const env = Math.pow(p, 2.6) * (1 - smooth(clamp((p - 0.97) / 0.03, 0, 1)));
    if (k % 32 === 0) hp.set("hp", 400 + 5200 * p, 0.8);
    const noise = hp.run(rand()) * 0.8;
    ph1 += (160 + 620 * p * p) / SR;
    ph2 += (160 * 1.5 + 620 * 1.5 * p * p) / SR;
    const tone = (Math.sin(TAU * ph1) + 0.5 * Math.sin(TAU * ph2)) * 0.22;
    put(s0 + k, gain * env * (noise + tone), Math.sin(p * 9) * 0.3, 0.4);
  }
}

/** Soft UI tap (glassy, short). */
function tap(t0, gain = 0.2, f = 2300) {
  const s0 = Math.round(t0 * SR);
  for (let k = 0; k < 0.07 * SR; k++) {
    const t = k / SR;
    const v = Math.sin(TAU * f * t) * Math.exp(-t * 140) * 0.7 + Math.sin(TAU * 330 * t) * Math.exp(-t * 70) * 0.6 + (k < 60 ? rand() * (1 - k / 60) * 0.5 : 0);
    put(s0 + k, gain * v, 0.15, 0.12);
  }
}

/** Bell / chime partial stack (inharmonic for a "digital glass" colour). */
function bell(t0, f, gain = 0.2, decay = 1.2, pan = 0, send = 0.45) {
  const s0 = Math.round(t0 * SR);
  const parts = [[1, 1], [2.0, 0.42], [2.76, 0.24], [4.07, 0.12], [5.4, 0.06]];
  for (let k = 0; k < decay * 3 * SR; k++) {
    const t = k / SR;
    let v = 0;
    for (const [m, a] of parts) v += Math.sin(TAU * f * m * t) * a * Math.exp((-t * (1 + m * 0.7)) / decay);
    v *= 1 - Math.exp(-t * 900);
    put(s0 + k, gain * v, pan, send);
  }
}

/** High twinkling shimmer (light hitting metal). */
function shimmer(a, b, gain = 0.07) {
  const s0 = Math.round(a * SR);
  const n = Math.round((b - a) * SR);
  const fs = [2349, 2793, 3136, 3520, 4186, 4699, 5274];
  const hp = biquad();
  hp.set("hp", 5000, 0.7);
  for (let k = 0; k < n; k++) {
    const p = k / n;
    const env = Math.sin(Math.PI * p) ** 1.5;
    const t = k / SR;
    let v = 0;
    fs.forEach((f, j) => {
      v += Math.sin(TAU * f * t) * (0.5 + 0.5 * Math.sin(TAU * (0.9 + j * 0.37) * t + j)) / fs.length;
    });
    v += hp.run(rand()) * 0.35;
    put(s0 + k, gain * env * v, Math.sin(t * 2.3) * 0.5, 0.6);
  }
}

/** Mechanical lock: two clicks and a short metallic ring. */
function lock(t0, gain = 0.4) {
  const s0 = Math.round(t0 * SR);
  const bp = biquad();
  bp.set("bp", 3200, 3);
  for (let k = 0; k < 0.5 * SR; k++) {
    const t = k / SR;
    const c1 = k < 200 ? rand() * (1 - k / 200) : 0;
    const c2 = k > 0.045 * SR && k < 0.045 * SR + 300 ? rand() * (1 - (k - 0.045 * SR) / 300) : 0;
    const ring = (Math.sin(TAU * 1870 * t) + 0.6 * Math.sin(TAU * 2963 * t)) * Math.exp(-t * 18) * 0.25;
    const thump = Math.sin(TAU * 90 * t) * Math.exp(-t * 30) * 0.8;
    put(s0 + k, gain * (bp.run(c1 + c2) * 2.5 + ring + thump), 0, 0.3);
  }
}

// ───────────────────────── score ─────────────────────────

/** Ambient pad: slow chord changes per scene, filtered saws + sub, mixed low. */
function pad() {
  const chords = [
    { at: 0, notes: [38, 45, 50, 53, 64] }, // Dm(add9)
    { at: SCENES.ecosystem[0], notes: [34, 41, 50, 57, 60] }, // Bbmaj7
    { at: SCENES.phone[0], notes: [31, 38, 46, 50, 57] }, // Gm9
    { at: SCENES.security[0], notes: [33, 40, 50, 52, 57] }, // Asus4
    { at: SCENES.unified[0], notes: [34, 41, 50, 53, 57] }, // Bb
    { at: SCENES.finale[0], notes: [38, 45, 54, 57, 64] }, // D(add9) resolution
  ];
  const voices = [];
  chords.forEach((ch, ci) => ch.notes.forEach((m, vi) => voices.push({ ci, m, vi })));
  const lpL = biquad(), lpR = biquad();
  const phases = voices.map(() => [0, 0.33, 0.66]);
  const det = [-0.0045, 0, 0.0052];
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    // chord weights with 1.6 s crossfades
    const w = chords.map((ch, ci) => {
      const nx = chords[ci + 1]?.at ?? 1e9;
      return clamp((t - ch.at + 0.8) / 1.6, 0, 1) * (1 - clamp((t - nx + 0.8) / 1.6, 0, 1));
    });
    let l = 0, r = 0;
    voices.forEach((v, j) => {
      const wt = w[v.ci];
      if (wt <= 0) return;
      const f = midi(v.m);
      for (let d = 0; d < 3; d++) {
        phases[j][d] += (f * (1 + det[d])) / SR;
        const s = tab(phases[j][d]) * (v.m < 40 ? 0.55 : 0.3);
        if (d === 0) l += s * wt;
        else if (d === 2) r += s * wt;
        else { l += s * wt * 0.5; r += s * wt * 0.5; }
      }
      if (v.vi === 0) { const sub = Math.sin(TAU * (f / 2) * t) * 0.5 * wt; l += sub; r += sub; }
    });
    if (i % 64 === 0) {
      const cut = 420 + 380 * Math.sin(t * 0.21) ** 2 + 900 * clamp((t - SCENES.finale[0]) / 2.5, 0, 1) * (1 - clamp((t - 48.2) / 1.8, 0, 1));
      lpL.set("lp", cut, 0.6);
      lpR.set("lp", cut * 1.03, 0.6);
    }
    let env = smooth(clamp(t / SOUND.ambientIn[1], 0, 1));
    env *= 1 - 0.35 * clamp((t - SCENES.phone[0]) / 1, 0, 1) * (1 - clamp((t - SCENES.phone[1] + 0.5) / 1, 0, 1));
    env *= 1 + 0.4 * clamp((t - SCENES.finale[0]) / 2, 0, 1);
    env *= 1 - smooth(clamp((t - SOUND.outro[0]) / (SOUND.outro[1] - SOUND.outro[0]), 0, 1));
    const g = db(-24) * env;
    L[i] += lpL.run(l) * g;
    R[i] += lpR.run(r) * g;
  }
}

pad();

// Opening
riser(SOUND.openingLight - 0.35, SOUND.openingImpact, 0.16);
impact(SOUND.openingImpact, 0.62, 3.2);
shimmer(SOUND.logoShimmer[0], SOUND.logoShimmer[1], 0.05);
lock(SOUND.logoLock, 0.22);
bell(SOUND.logoLock + 0.02, midi(74), 0.07, 1.6, -0.2);
whoosh(SOUND.taglineSweep + 0.35, 0.18, 0.9, -1);

// Transitions
SOUND.whooshes.forEach((t, i) => whoosh(t, 0.4, 1.1, i % 2 ? -1 : 1));
SOUND.impacts.forEach(({ t, gain }) => impact(t, gain));
SOUND.risers.forEach(([a, b]) => riser(a, b, 0.3));
SOUND.scrollTicks.forEach((t) => whoosh(t, 0.12, 0.45, 1));

// Ecosystem: one soft ping per network, rising through a D minor pentatonic
const penta = [74, 77, 79, 81, 84, 86, 89, 91, 93, 96];
for (let i = 0; i < ECOSYSTEM_NODE_COUNT; i++) bell(ECOSYSTEM_NODE_START + i * ECOSYSTEM_NODE_STEP + 0.05, midi(penta[i]), 0.045, 0.7, (i / (ECOSYSTEM_NODE_COUNT - 1)) * 1.2 - 0.6, 0.6);

// Phone: taps, keys, paste; Face ID; confirmations; notification
const ph = SCENES.phone[0];
for (const tp of PHONE_TAPS) {
  if (tp.kind === "key") tap(ph + tp.u, 0.18, 1600);
  else if (tp.kind === "paste") { tap(ph + tp.u, 0.22, 2600); tap(ph + tp.u + 0.07, 0.15, 3100); }
  else tap(ph + tp.u, 0.27, 2300);
}
bell(SOUND.faceIdSuccess, midi(88), 0.06, 0.35, 0.1, 0.3);
bell(SOUND.faceIdSuccess + 0.08, midi(93), 0.06, 0.45, 0.1, 0.3);
PHONE_TIMES.steps.forEach((t, i) => tap(ph + t, 0.11, 1800 + i * 220));
bell(SOUND.confirmChime, midi(86), 0.09, 0.9, 0.2);
bell(SOUND.confirmChime + 0.11, midi(90), 0.08, 0.9, 0.2);
bell(SOUND.confirmChime + 0.22, midi(93), 0.08, 1.2, 0.2);

// Security: scan sweep + lock
riser(SOUND.securityScan[0], SOUND.securityScan[1], 0.12);
lock(SOUND.securityLock, 0.42);
impact(SOUND.securityLock, 0.32, 1.4);

// Finale
impact(SOUND.finaleImpact, 0.78, 3.5);
shimmer(SOUND.finaleShimmer[0], SOUND.finaleShimmer[1], 0.07);
impact(SOUND.finaleHit, 0.55, 3.8);
[62, 66, 69, 74, 78].forEach((m, i) => bell(SOUND.finaleHit + i * 0.015, midi(m), 0.07, 2.4, (i - 2) * 0.25, 0.7));

// ───────────────────────── reverb (Freeverb-style) ─────────────────────────
function reverb(inp, spread) {
  const combs = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116].map((n) => Math.round((n + spread) * (SR / 44100)));
  const aps = [556, 441, 341, 225].map((n) => Math.round((n + spread) * (SR / 44100)));
  const out = new Float32Array(N);
  const room = 0.88, damp = 0.35;
  const cb = combs.map((n) => ({ buf: new Float32Array(n), i: 0, store: 0 }));
  const ab = aps.map((n) => ({ buf: new Float32Array(n), i: 0 }));
  for (let s = 0; s < N; s++) {
    const x = inp[s] * 0.015;
    let y = 0;
    for (const c of cb) {
      const o = c.buf[c.i];
      c.store = o * (1 - damp) + c.store * damp;
      c.buf[c.i] = x + c.store * room;
      c.i = (c.i + 1) % c.buf.length;
      y += o;
    }
    for (const a of ab) {
      const o = a.buf[a.i];
      a.buf[a.i] = y + o * 0.5;
      a.i = (a.i + 1) % a.buf.length;
      y = o - y;
    }
    out[s] = y;
  }
  return out;
}
const WL = reverb(RL, 0);
const WR = reverb(RR, 23);

// ───────────────────────── master ─────────────────────────
const hpL = biquad(), hpR = biquad();
hpL.set("hp", 24, 0.7);
hpR.set("hp", 24, 0.7);
let peak = 0;
for (let i = 0; i < N; i++) {
  L[i] = hpL.run(L[i] + WL[i] * 3.2);
  R[i] = hpR.run(R[i] + WR[i] * 3.2);
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
// Gentle bus saturation, then normalise to −1 dBFS peak; 20 ms fade at the edges.
const pre = 1.15 / peak;
let peak2 = 0;
for (let i = 0; i < N; i++) {
  L[i] = Math.tanh(L[i] * pre);
  R[i] = Math.tanh(R[i] * pre);
  peak2 = Math.max(peak2, Math.abs(L[i]), Math.abs(R[i]));
}
const norm = db(-1) / peak2;
const edge = 0.02 * SR;
const pcm = Buffer.alloc(N * 4);
let sumSq = 0;
for (let i = 0; i < N; i++) {
  const e = Math.min(1, i / edge, (N - 1 - i) / edge);
  const l = L[i] * norm * e;
  const r = R[i] * norm * e;
  sumSq += l * l + r * r;
  pcm.writeInt16LE(Math.round(clamp(l, -1, 1) * 32767), i * 4);
  pcm.writeInt16LE(Math.round(clamp(r, -1, 1) * 32767), i * 4 + 2);
}
const header = Buffer.alloc(44);
header.write("RIFF", 0);
header.writeUInt32LE(36 + pcm.length, 4);
header.write("WAVE", 8);
header.write("fmt ", 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(2, 22);
header.writeUInt32LE(SR, 24);
header.writeUInt32LE(SR * 4, 28);
header.writeUInt16LE(4, 32);
header.writeUInt16LE(16, 34);
header.write("data", 36);
header.writeUInt32LE(pcm.length, 40);

const outDir = path.resolve(process.argv[2] ?? "exports/trailer");
await mkdir(outDir, { recursive: true });
const wav = path.join(outDir, "payzen-trailer.wav");
await writeFile(wav, Buffer.concat([header, pcm]));
const pubDir = path.resolve("public/trailer/audio");
await mkdir(pubDir, { recursive: true });
const m4a = path.join(pubDir, "payzen-trailer.m4a");
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", m4a]);
console.log(JSON.stringify({ wav, m4a, seconds: N / SR, rmsDbfs: +(10 * Math.log10(sumSq / (2 * N))).toFixed(1) }));
