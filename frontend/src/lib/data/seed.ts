/**
 * Deterministic helpers for mock data.
 *
 * Mock data must render identically on the server and in the browser, so all
 * randomness is seeded and all timestamps are resolved against an anchor that
 * is rounded to the hour (server render and hydration land on the same value).
 */

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 3_600_000;

/** Anchor "now" for mock data, rounded down to the hour. */
export const DEMO_NOW = Math.floor(Date.now() / HOUR) * HOUR;

export const minutesAgo = (m: number) => new Date(DEMO_NOW - m * 60_000).toISOString();
export const hoursAgo = (h: number) => minutesAgo(h * 60);
export const daysAgo = (d: number) => minutesAgo(d * 1440);
export const daysFromNow = (d: number) => new Date(DEMO_NOW + d * 86_400_000).toISOString();

/** A random walk with drift, seeded so it is stable across renders. */
export function walk(seed: number, length: number, start: number, volatility: number, drift = 0) {
  const rand = mulberry32(seed);
  const out: number[] = [start];
  for (let i = 1; i < length; i++) {
    const shock = (rand() - 0.5) * 2 * volatility;
    const next = out[i - 1] * (1 + shock + drift);
    out.push(Math.max(next, start * 0.2));
  }
  return out;
}

/** Fake but well-formed hex string for addresses/hashes in demo data. */
export function hex(seed: number, length: number) {
  const rand = mulberry32(seed);
  let s = "";
  for (let i = 0; i < length; i++) s += Math.floor(rand() * 16).toString(16);
  return s;
}
