// Renders app icons / splash art from the official PAYZEN mark geometry
// (same 136x72 r36 loops at ±45°, 20-unit stroke and weave clip as
// src/components/brand/payzen-mark.tsx in the web app).
//   node scripts/render-brand-assets.mjs
// Needs playwright-core + Chrome (dev-only tooling, not an app dependency).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "assets");
const require = createRequire(process.env.PLAYWRIGHT_FROM ?? "C:/Users/jenish gajera/tradex/package.json");
const { chromium } = require("playwright-core");

const mark = (primary, accent = "#00C987") => `
  <defs>
    <clipPath id="c"><polygon points="0,0 240,0 120,120"/><polygon points="0,240 240,240 120,120"/></clipPath>
    <rect id="l" x="52" y="84" width="136" height="72" rx="36" ry="36"/>
  </defs>
  <use href="#l" transform="rotate(45 120 120)" fill="none" stroke="${primary}" stroke-width="20"/>
  <use href="#l" transform="rotate(-45 120 120)" fill="none" stroke="${accent}" stroke-width="20"/>
  <g clip-path="url(#c)"><use href="#l" transform="rotate(45 120 120)" fill="none" stroke="${primary}" stroke-width="20"/></g>`;

// viewBox padding controls how much of the canvas the mark fills.
const svg = (size, { bg, primary, accent, pad }) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${34 - pad} ${34 - pad} ${172 + pad * 2} ${172 + pad * 2}">
  ${bg ? `<rect x="-1000" y="-1000" width="3000" height="3000" fill="${bg}"/>` : ""}
  ${mark(primary, accent)}
</svg>`;

const jobs = [
  ["icon.png", 1024, { bg: "#101313", primary: "#F5F7F6", pad: 70 }],
  ["android-icon-foreground.png", 1024, { primary: "#F5F7F6", pad: 150 }],
  ["android-icon-monochrome.png", 1024, { primary: "#FFFFFF", accent: "#FFFFFF", pad: 150 }],
  ["android-icon-background.png", 1024, { bg: "#101313", primary: "transparent", accent: "transparent", pad: 0 }],
  ["splash-icon.png", 1024, { primary: "#F5F7F6", pad: 40 }],
  ["favicon.png", 96, { bg: "#101313", primary: "#F5F7F6", pad: 40 }],
];

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const page = await browser.newPage();
for (const [file, size, opts] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(size, opts)}</body></html>`);
  await page.locator("svg").screenshot({ path: join(out, file), omitBackground: true });
  console.log("wrote", file);
}
await browser.close();
