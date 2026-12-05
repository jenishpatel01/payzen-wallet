#!/usr/bin/env node
/**
 * Renders the trailer to an MP4, frame by frame.
 *
 *   PLAYWRIGHT_FROM=~/tradex/package.json node scripts/trailer/render.mjs [options]
 *
 * Options:
 *   --base <url>       web app origin (default http://localhost:6969); /trailer?render=1 is opened
 *   --out <file>       output MP4 (default exports/trailer/payzen-wallet-trailer-1080p60.mp4)
 *   --audio <file>     soundtrack WAV (default exports/trailer/payzen-trailer.wav, from build-audio.mjs)
 *   --stills <list>    instead of a video, write PNGs for these times in seconds, e.g. 2,8.5,24
 *   --from/--to <s>    render only part of the film (for quick checks)
 *   --workers <n>      parallel browser pages, one contiguous segment each (default 3)
 *
 * How it works: the page exposes window.__trailer.seek(frame), which renders
 * that exact frame (all motion is a pure function of time). Each worker seeks
 * its frames in order, captures 1920×1080 JPEGs (q95: PNG encoding was ~8×
 * slower and the H.264 encode makes the difference invisible) and pipes them
 * to its own ffmpeg (H.264 High, yuv420p, CRF 16, 60 fps). The segments are
 * then joined without re-encoding and the soundtrack is muxed in as AAC 256k.
 */
import { createRequire } from "node:module";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const require = createRequire(process.env.PLAYWRIGHT_FROM ?? path.resolve("package.json"));
const { chromium } = require("playwright-core");

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
};
const BASE = arg("base", "http://localhost:6969");
const OUT = path.resolve(arg("out", "exports/trailer/payzen-wallet-trailer-1080p60.mp4"));
const AUDIO = path.resolve(arg("audio", "exports/trailer/payzen-trailer.wav"));
const STILLS = arg("stills", null);

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--force-color-profile=srgb", "--disable-gpu-vsync", "--hide-scrollbars", "--font-render-hinting=none", "--use-angle=d3d11", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"],
});
async function openStage() {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const pg = await ctx.newPage();
  await pg.addInitScript(() => {
    const st = document.createElement("style");
    st.textContent = "nextjs-portal{display:none!important}";
    document.addEventListener("DOMContentLoaded", () => document.head.appendChild(st));
  });
  await pg.goto(`${BASE}/trailer?render=1`, { waitUntil: "networkidle", timeout: 180_000 });
  await pg.waitForFunction(() => !!window.__trailer, null, { timeout: 120_000 });
  await pg.evaluate(() => window.__trailer.ready);
  return pg;
}
const page = await openStage();
const { fps, frames } = await page.evaluate(() => ({ fps: window.__trailer.fps, frames: window.__trailer.frames }));

if (STILLS) {
  const dir = path.resolve(arg("dir", "exports/trailer/stills"));
  await mkdir(dir, { recursive: true });
  for (const s of STILLS.split(",").map(Number)) {
    const f = Math.min(frames - 1, Math.round(s * fps));
    await page.evaluate((n) => window.__trailer.seek(n), f);
    const file = path.join(dir, `t${s.toFixed(2).padStart(5, "0")}.png`);
    await page.screenshot({ path: file, type: "png" });
    console.log(file);
  }
  await browser.close();
  process.exit(0);
}

const from = Math.round(Number(arg("from", 0)) * fps);
const to = Math.min(frames, Math.round(Number(arg("to", frames / fps)) * fps));
const WORKERS = Math.max(1, Number(arg("workers", 3)));
const partial = from > 0 || to < frames;
const segDir = path.join(path.dirname(OUT), "segments");
await rm(segDir, { recursive: true, force: true });
await mkdir(segDir, { recursive: true });

const t0 = Date.now();
let doneFrames = 0;
const total = to - from;
const per = Math.ceil(total / WORKERS);
const segments = Array.from({ length: WORKERS }, (_, k) => ({ k, a: from + k * per, b: Math.min(to, from + (k + 1) * per), file: path.join(segDir, `seg-${k}.mp4`) })).filter((s) => s.a < s.b);

async function renderSegment(seg, pg) {
  const ff = spawn(
    "ffmpeg",
    [
      "-y", "-loglevel", "error",
      "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-",
      "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-profile:v", "high", "-pix_fmt", "yuv420p",
      "-vf", "scale=out_range=tv,format=yuv420p,noise=alls=2:allf=t", "-color_range", "tv", "-r", String(fps),
      "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
      seg.file,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const done = new Promise((res, rej) => ff.on("close", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg (segment ${seg.k}) exited ${code}`)))));
  for (let f = seg.a; f < seg.b; f++) {
    await pg.evaluate((n) => window.__trailer.seek(n), f);
    const jpg = await pg.screenshot({ type: "jpeg", quality: 95 });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once("drain", r));
    doneFrames++;
    if (doneFrames % 60 === 0) {
      const el = (Date.now() - t0) / 1000;
      const rate = doneFrames / el;
      console.log(`${doneFrames}/${total} frames · ${rate.toFixed(1)} fps · eta ${Math.round((total - doneFrames) / rate)}s`);
    }
  }
  ff.stdin.end();
  await done;
}

const pages = [page, ...(await Promise.all(segments.slice(1).map(() => openStage())))];
await Promise.all(segments.map((seg, i) => renderSegment(seg, pages[i])));
await browser.close();

// Join segments (stream copy) and add the soundtrack.
const list = path.join(segDir, "list.txt");
await writeFile(list, segments.map((s) => `file '${s.file.split(path.sep).join("/")}'`).join(String.fromCharCode(10)));
execFileSync("ffmpeg", [
  "-y", "-loglevel", "error",
  "-f", "concat", "-safe", "0", "-i", list,
  ...(partial ? [] : ["-i", AUDIO]),
  "-map", "0:v", ...(partial ? [] : ["-map", "1:a", "-c:a", "aac", "-b:a", "256k", "-shortest"]),
  "-c:v", "copy", "-movflags", "+faststart",
  OUT,
]);
await rm(segDir, { recursive: true, force: true });
console.log(`wrote ${OUT} (${total} frames, ${WORKERS} workers) in ${Math.round((Date.now() - t0) / 1000)}s`);
