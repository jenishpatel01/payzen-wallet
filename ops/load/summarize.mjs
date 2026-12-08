/**
 * Turns one run directory from run.sh (summary.json + stats.csv) into a Markdown summary.
 *   node ops/load/summarize.mjs ops/load/.data/results/<run>
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2];
const s = JSON.parse(readFileSync(path.join(dir, "summary.json"), "utf8"));
const m = s.metrics;
const ms = (v) => (v === undefined ? "—" : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const lines = [];

const reqs = m.http_reqs ?? {};
const failed = m.http_req_failed ?? {};
const dur = m.http_req_duration ?? {};
const durationS = s.state?.testRunDurationMs ? s.state.testRunDurationMs / 1000 : (reqs.count ?? 0) / (reqs.rate || 1);
lines.push(`Run: ${path.basename(dir)} · ${durationS.toFixed(0)} s · ${reqs.count ?? 0} requests · ${(reqs.rate ?? 0).toFixed(1)} req/s · errors ${((failed.value ?? failed.rate ?? 0) * 100).toFixed(2)} % · 429s ${m.rate_limited?.count ?? 0} · busy 503s ${m.server_busy?.count ?? 0} · checks ${((m.checks?.value ?? m.checks?.rate ?? 0) * 100).toFixed(2)} %`);
lines.push("");
lines.push("| Requests | median | p90 | p95 | p99 | max |");
lines.push("| --- | --- | --- | --- | --- | --- |");
const row = (label, d) => d.max > 0 && lines.push(`| ${label} | ${ms(d.med)} | ${ms(d["p(90)"])} | ${ms(d["p(95)"])} | ${ms(d["p(99)"])} | ${ms(d.max)} |`);
row("all", dur);
for (const [k, v] of Object.entries(m).sort())
  if (k.startsWith("http_req_duration{name:")) row(k.slice("http_req_duration{name:".length, -1), v);
  else if (k.startsWith("http_req_duration{phase:")) row(`phase ${k.slice("http_req_duration{phase:".length, -1)}`, v);
if (m.history_page2_duration) row("history page 2 (cursor)", m.history_page2_duration);

try {
  const rows = readFileSync(path.join(dir, "stats.csv"), "utf8").trim().split("\n").filter(Boolean).map((l) => l.split(","));
  const toMiB = (x) => {
    const [, n, unit] = /([\d.]+)\s*([KMG]i?B)/.exec(x) ?? [];
    return n ? Number(n) * ({ KiB: 1 / 1024, MiB: 1, GiB: 1024, KB: 1 / 1024, MB: 1, GB: 1024 }[unit] ?? 1) : NaN;
  };
  const by = new Map();
  for (const [, name, cpu, mem] of rows) {
    const e = by.get(name) ?? { cpu: [], mem: [] };
    e.cpu.push(parseFloat(cpu));
    e.mem.push(toMiB(mem.split("/")[0]));
    by.set(name, e);
  }
  lines.push("");
  lines.push("| Container | CPU avg | CPU peak | Memory avg | Memory peak | Samples |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const [name, e] of by) {
    const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    lines.push(`| ${name} | ${avg(e.cpu).toFixed(0)} % | ${Math.max(...e.cpu).toFixed(0)} % | ${avg(e.mem).toFixed(0)} MiB | ${Math.max(...e.mem).toFixed(0)} MiB | ${e.cpu.length} |`);
  }
  lines.push("", "CPU % is of one core (Docker stats); the API container is limited to the CPUs set when it was started.");
} catch {
  lines.push("", "(no container stats)");
}

try {
  const pg = readFileSync(path.join(dir, "pg.csv"), "utf8").trim().split("\n").filter(Boolean).map((l) => l.split(",").map(Number));
  if (pg.length) lines.push("", `Database connections from the API: peak ${Math.max(...pg.map((r) => r[1]))} open, peak ${Math.max(...pg.map((r) => r[2]))} running a query (${pg.length} samples).`);
} catch {
  /* no connection samples */
}

const text = lines.join("\n");
writeFileSync(path.join(dir, "summary.md"), text + "\n");
console.log(text);
