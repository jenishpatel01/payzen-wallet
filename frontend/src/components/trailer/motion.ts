import { cubicBezier, interpolate } from "framer-motion";

/**
 * Time-driven motion helpers.
 *
 * Every value in the trailer is a pure function of film time, so a frame
 * renders identically in the live preview and in the frame-by-frame MP4
 * render. Easing comes from Framer Motion (cubicBezier / interpolate); no
 * stateful animation (springs, AnimatePresence, CSS transitions) is used.
 */

export const ease = {
  /** Cinematic in-out for camera moves. */
  cine: cubicBezier(0.65, 0, 0.35, 1),
  /** Long, soft landing for reveals. */
  out: cubicBezier(0.16, 1, 0.3, 1),
  /** Standard UI ease (iOS-like push). */
  ui: cubicBezier(0.32, 0.72, 0, 1),
  in: cubicBezier(0.7, 0, 0.84, 0),
  inOut: cubicBezier(0.45, 0, 0.55, 1),
  linear: (x: number) => x,
};

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/** Eased 0→1 progress of t across [a, b]. */
export function seg(t: number, a: number, b: number, e: (x: number) => number = ease.cine) {
  if (t <= a) return 0;
  if (t >= b) return 1;
  return e((t - a) / (b - a));
}

/** Fade in over [a, a+fi], hold, fade out over [b-fo, b]. */
export function window01(t: number, a: number, b: number, fi = 0.5, fo = 0.5, e: (x: number) => number = ease.inOut) {
  return Math.min(seg(t, a, a + fi, e), 1 - seg(t, b - fo, b, e));
}

const kfCache = new Map<string, (v: number) => number>();
/** Keyframes: values at times, eased between each pair (cached Framer Motion interpolators). */
export function kf(t: number, times: readonly number[], values: readonly number[], e: (x: number) => number = ease.cine) {
  const key = `${times.join(",")}|${values.join(",")}|${kfCacheId(e)}`;
  let fn = kfCache.get(key);
  if (!fn) {
    fn = interpolate(times as number[], values as number[], { clamp: true, ease: e });
    kfCache.set(key, fn);
  }
  return fn(t);
}
const easeIds = new WeakMap<object, number>();
let nextEaseId = 1;
function kfCacheId(e: object) {
  let id = easeIds.get(e);
  if (!id) {
    id = nextEaseId++;
    easeIds.set(e, id);
  }
  return id;
}

/** Damped oscillation after an event at t0 (0 before it). Used for "the phone reacts to a tap". */
export function impulse(t: number, t0: number, freq = 18, decay = 8) {
  const d = t - t0;
  if (d < 0 || d > 2) return 0;
  return Math.exp(-d * decay) * Math.sin(d * freq);
}

/** Smooth 0→1→0 bump centred on c with half-width w. */
export function bump(t: number, c: number, w: number) {
  const d = Math.abs(t - c) / w;
  return d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(d * Math.PI);
}

/** Numerical velocity of a time function (units / second). */
export function velocity(fn: (t: number) => number, t: number, dt = 1 / 60) {
  return (fn(t + dt) - fn(t - dt)) / (2 * dt);
}

/** Deterministic PRNG (mulberry32). Same seed → same particles in preview and render. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export const px = (n: number) => `${n.toFixed(2)}px`;
