/**
 * Lab performance measurement for the web app: Lighthouse (default mobile preset: Moto G Power
 * emulation, simulated slow 4G, 4x CPU slowdown), several runs per route, median reported.
 *
 *   npm run build && npx next start -p 6980          # production build (demo or backend mode)
 *   PERF_TOOLS_FROM=<dir with lighthouse installed> node scripts/perf/measure.mjs \
 *     --base http://localhost:6980 [--runs 3] [--routes /,/dashboard] [--json out.json]
 *
 * Lighthouse is not a project dependency: install it anywhere (`npm i lighthouse@13`) and point
 * PERF_TOOLS_FROM at that folder. Lab numbers depend on the machine; compare runs from the same
 * machine only, and treat them as a regression signal, not as field (real-user) data.
 */
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > -1 ? process.argv[i + 1] : d;
};
const BASE = arg("--base", "http://localhost:6980").replace(/\/$/, "");
const RUNS = Number(arg("--runs", "3"));
const ROUTES = arg("--routes", "/,/login,/dashboard,/portfolio,/markets,/activity,/send").split(",");
const JSON_OUT = arg("--json");

const from = createRequire(path.join(process.env.PERF_TOOLS_FROM ?? process.cwd(), "package.json"));
const { default: lighthouse } = await import(pathToFileURL(from.resolve("lighthouse")).href);
const chromeLauncher = await import(pathToFileURL(from.resolve("chrome-launcher")).href);

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const chrome = await chromeLauncher.launch({
  chromePath: process.env.CHROME_PATH,
  chromeFlags: ["--headless=new", "--no-first-run", "--disable-extensions"],
});
const rows = [];
try {
  for (const route of ROUTES) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      const { lhr } = await lighthouse(`${BASE}${route}`, { port: chrome.port, output: "json", logLevel: "error", onlyCategories: ["performance", "accessibility"] });
      const a = lhr.audits;
      const scripts = a["resource-summary"]?.details?.items?.find((x) => x.resourceType === "script");
      runs.push({
        perf: Math.round(lhr.categories.performance.score * 100),
        a11y: Math.round(lhr.categories.accessibility.score * 100),
        fcp: a["first-contentful-paint"].numericValue,
        lcp: a["largest-contentful-paint"].numericValue,
        tbt: a["total-blocking-time"].numericValue,
        cls: a["cumulative-layout-shift"].numericValue,
        si: a["speed-index"].numericValue,
        jsKb: (scripts?.transferSize ?? 0) / 1024,
        totalKb: a["total-byte-weight"].numericValue / 1024,
        requests: a["network-requests"]?.details?.items?.length ?? 0,
        a11yFails: Object.values(a)
          .filter((x) => x.score === 0 && lhr.categories.accessibility.auditRefs.some((r) => r.id === x.id))
          .map((x) => x.id),
      });
    }
    const m = (k) => median(runs.map((r) => r[k]));
    const row = {
      route,
      perf: m("perf"),
      a11y: m("a11y"),
      fcpMs: Math.round(m("fcp")),
      lcpMs: Math.round(m("lcp")),
      tbtMs: Math.round(m("tbt")),
      cls: Number(m("cls").toFixed(3)),
      siMs: Math.round(m("si")),
      jsKb: Math.round(m("jsKb")),
      totalKb: Math.round(m("totalKb")),
      requests: m("requests"),
      a11yFails: [...new Set(runs.flatMap((r) => r.a11yFails))],
    };
    rows.push(row);
    console.error(`${route}: perf ${row.perf} LCP ${row.lcpMs}ms TBT ${row.tbtMs}ms CLS ${row.cls} JS ${row.jsKb}KB`);
  }
} finally {
  await chrome.kill();
}

console.log(`Lighthouse ${RUNS} run(s) per route, median, mobile preset, ${BASE}\n`);
console.log("| Route | Perf | A11y | FCP ms | LCP ms | TBT ms | CLS | SI ms | JS KB (transfer) | Total KB | Requests |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const r of rows) console.log(`| ${r.route} | ${r.perf} | ${r.a11y} | ${r.fcpMs} | ${r.lcpMs} | ${r.tbtMs} | ${r.cls} | ${r.siMs} | ${r.jsKb} | ${r.totalKb} | ${r.requests} |`);
const fails = rows.filter((r) => r.a11yFails.length);
if (fails.length) {
  console.log("\nFailing accessibility audits:");
  for (const r of fails) console.log(`- ${r.route}: ${r.a11yFails.join(", ")}`);
}
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(rows, null, 2));
