/**
 * Single source of truth for the trailer's timing.
 *
 * Plain data with no imports, so the audio generator
 * (scripts/trailer/build-audio.mjs, run by Node with type stripping) and the
 * React scenes read the same numbers and picture and sound cannot drift apart.
 * All times are in seconds from the start of the film.
 */

export const FPS = 60;
export const DURATION = 50;
export const TOTAL_FRAMES = FPS * DURATION;
export const STAGE_W = 1920;
export const STAGE_H = 1080;

/** Scene windows [start, end]. Neighbouring scenes overlap by a few frames for transitions. */
export const SCENES = {
  opening: [0, 5],
  website: [5, 12],
  ecosystem: [12, 19],
  phone: [19, 31],
  security: [31, 37],
  unified: [37, 44],
  finale: [44, 50],
} as const;
export type SceneId = keyof typeof SCENES;

export const SCENE_LABELS: Record<SceneId, string> = {
  opening: "Opening",
  website: "Website",
  ecosystem: "Ecosystem",
  phone: "iPhone demo",
  security: "Security",
  unified: "Web + mobile",
  finale: "Finale",
};

/**
 * Phone demo interactions, in seconds from the start of the phone scene
 * (film time = SCENES.phone[0] + u). x/y are points on the 390×844 app screen.
 * kind drives the sound: "tap" = UI press, "key" = keyboard key, "paste" = paste chip.
 */
export interface PhoneTap {
  u: number;
  x: number;
  y: number;
  kind: "tap" | "key" | "paste";
  label: string;
}

export const PHONE_TAPS: PhoneTap[] = [
  { u: 2.55, x: 117, y: 786, kind: "tap", label: "Assets tab" },
  { u: 4.3, x: 195, y: 351, kind: "tap", label: "Ethereum row" },
  { u: 6.1, x: 84, y: 604, kind: "tap", label: "Send" },
  { u: 6.85, x: 303, y: 264, kind: "paste", label: "Paste address" },
  { u: 7.85, x: 195, y: 783, kind: "tap", label: "Continue" },
  { u: 8.5, x: 67, y: 603, kind: "key", label: "1" },
  { u: 8.72, x: 67, y: 759, kind: "key", label: "." },
  { u: 8.94, x: 195, y: 603, kind: "key", label: "2" },
  { u: 9.16, x: 195, y: 655, kind: "key", label: "5" },
  { u: 9.55, x: 195, y: 531, kind: "tap", label: "Review" },
  { u: 10.15, x: 195, y: 783, kind: "tap", label: "Confirm and sign" },
];

/** Phone demo milestones (seconds from the start of the phone scene). */
export const PHONE_TIMES = {
  enterEnd: 1.3,
  balanceCount: [0.55, 1.75],
  homeScroll: [1.85, 2.35],
  toAssets: 2.68,
  toDetail: 4.45,
  toRecipient: 6.25,
  pasted: 6.92,
  warning: 7.12,
  toAmount: 8.0,
  toReview: 9.7,
  faceId: [10.25, 10.85],
  toStatus: 10.95,
  steps: [11.02, 11.14, 11.28, 11.44],
  confirmed: 11.44,
  notification: [11.52, 12.4],
  exit: [11.65, 12.4],
} as const;

/** Ecosystem nodes appear one after another; the audio adds a soft ping for each. */
export const ECOSYSTEM_NODE_START = 12.7;
export const ECOSYSTEM_NODE_STEP = 0.2;
export const ECOSYSTEM_NODE_COUNT = 10;

/** Sound design cue sheet (film time). */
export const SOUND = {
  ambientIn: [0, 3.2],
  openingLight: 0.55,
  openingImpact: 1.1,
  logoShimmer: [1.1, 3.6],
  logoLock: 2.9,
  taglineSweep: 3.4,
  whooshes: [4.65, 11.55, 18.6, 30.75, 36.75, 43.5],
  impacts: [
    { t: 5.2, gain: 0.55 },
    { t: 12.15, gain: 0.6 },
    { t: 19.05, gain: 0.7 },
    { t: 31.15, gain: 0.75 },
    { t: 37.15, gain: 0.5 },
  ],
  risers: [
    [17.4, 19.0],
    [42.6, 44.25],
  ],
  scrollTicks: [7.25, 9.25, 11.05],
  faceIdSuccess: 19 + 10.8,
  confirmChime: 19 + 11.5,
  securityLock: 33.55,
  securityScan: [32.7, 33.5],
  finaleImpact: 44.3,
  finaleShimmer: [46.2, 47.3],
  finaleHit: 46.25,
  outro: [48.4, 50],
} as const;
