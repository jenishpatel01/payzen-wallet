#!/usr/bin/env node
/**
 * Captures the real PAYZEN website for the trailer's browser scenes.
 *
 * Usage:
 *   PLAYWRIGHT_FROM=~/tradex/package.json node scripts/trailer/capture-site.mjs [baseUrl]
 *
 * Needs a running web app (default http://localhost:6969) in demo mode.
 * Writes JPEGs to public/trailer/site/: for light and dark themes, the hero
 * plus one 1440×900 viewport per landing-page section (rendered at 1.5× for
 * sharpness), captured after scrolling to it like a visitor would.
 */
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const require = createRequire(process.env.PLAYWRIGHT_FROM ?? path.resolve("package.json"));
const { chromium } = require("playwright-core");

const BASE = process.argv[2] ?? "http://localhost:6969";
const OUT = path.resolve("public/trailer/site");
const W = 1440;
const H = 900;
const DPR = 1.5;

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe" });

async function capture(theme) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  await ctx.addInitScript((t) => {
    try {
      sessionStorage.setItem("pz-intro-seen", "1");
      localStorage.setItem("theme", t);
    } catch {}
    // Hide the Next.js dev-tools badge so it never appears in the film.
    const hide = () => {
      const st = document.createElement("style");
      st.textContent = "nextjs-portal{display:none!important}";
      document.head.appendChild(st);
    };
    if (document.head) hide();
    else document.addEventListener("DOMContentLoaded", hide);
  }, theme);
  const page = await ctx.newPage();
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);

  // Hero as the visitor first sees it (glyph matrix running, headline settled).
  await page.screenshot({ path: path.join(OUT, `${theme}-hero.jpg`), type: "jpeg", quality: 90 });

  // One viewport per section, scrolled the way a visitor would arrive at it.
  const sections = await page.evaluate(() =>
    [...document.querySelectorAll("main > section, body section#closing, footer")].map((el, i) => ({
      i,
      id: el.id || el.tagName.toLowerCase() + "-" + i,
      top: Math.round(el.getBoundingClientRect().top + window.scrollY),
      h: Math.round(el.getBoundingClientRect().height),
    })),
  );
  const shots = [];
  for (const sec of sections) {
    // Approach from above so scroll-linked effects play in their natural direction.
    for (const y of [sec.top - 450, sec.top - 200, sec.top + 40]) {
      await page.evaluate((v) => window.scrollTo(0, Math.max(0, v)), y);
      await page.waitForTimeout(260);
    }
    await page.waitForTimeout(1100);
    const file = `${theme}-${String(shots.length).padStart(2, "0")}-${sec.id}.jpg`;
    await page.screenshot({ path: path.join(OUT, file), type: "jpeg", quality: 90 });
    shots.push({ file, id: sec.id, top: sec.top, height: sec.h });
  }
  await ctx.close();
  return { theme, viewport: { width: W, height: H, dpr: DPR }, shots };
}

const result = { capturedFrom: BASE, capturedAt: new Date().toISOString(), light: await capture("light"), dark: await capture("dark") };
await writeFile(path.join(OUT, "manifest.json"), JSON.stringify(result, null, 2));
await browser.close();
console.log(result.dark.shots.map((x) => x.file).join(", "));
