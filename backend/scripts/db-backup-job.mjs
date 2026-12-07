#!/usr/bin/env node
/**
 * Scheduled backup: dump → encrypt → upload to S3-compatible storage → verify the stored copy →
 * apply retention → report. Run daily by .github/workflows/backup.yml (or any scheduler with
 * pg_dump matching the server's major version).
 *
 *   node scripts/db-backup-job.mjs [--no-prune]
 *
 * Environment (all secrets come from the scheduler's secret store, never the repository):
 *   BACKUP_DATABASE_URL          direct URL of the read-only payzen_backup role        (secret)
 *   BACKUP_PASSPHRASE            16+ chars; archives are AES-256-GCM encrypted          (secret)
 *   BACKUP_S3_*                  storage, see backup-storage.mjs                          (secrets)
 *   BACKUP_ENV                   label for reports and metrics (default: production)
 *   BACKUP_DAILY_DAYS=35, BACKUP_MONTHLY_MONTHS=12     retention
 *   BACKUP_HEARTBEAT_URL         optional dead-man's-switch URL (healthchecks.io style): pinged on
 *                                success, <url>/fail on failure; it alerts when pings stop
 *   BACKUP_PUSHGATEWAY_URL       optional Prometheus Pushgateway for backup freshness metrics
 *
 * Guarantees: the archive is encrypted before it leaves the machine (--require-encryption), the
 * database role must be read-only (--require-readonly), the uploaded object is downloaded again
 * and its SHA-256 compared before the run counts as a success, and the local copies are deleted.
 * Output names hosts, object keys and sizes only; never URLs with credentials or the passphrase.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, createReadStream, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { BackupStorage, dailyKey, monthlyPrefix, planRetention, storageConfigFromEnv } from "./backup-storage.mjs";
import { hashing, isEncrypted } from "./db-tools.mjs";

const here = import.meta.dirname;
const envLabel = (process.env.BACKUP_ENV || "production").replace(/[^a-z0-9_-]/gi, "");
const summary = (line) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
const started = Date.now();
const work = mkdtempSync(join(tmpdir(), "pz-backup-"));
let stage = "configuration";
let result = null;

async function sha256(file) {
  const h = createHash("sha256");
  await pipeline(createReadStream(file), hashing(h), new Writable({ write: (_c, _e, cb) => cb() }));
  return h.digest("hex");
}

async function main() {
  for (const k of ["BACKUP_DATABASE_URL", "BACKUP_PASSPHRASE"]) if (!process.env[k]) throw new Error(`${k} is not set`);
  const storage = new BackupStorage(storageConfigFromEnv());
  const { prefix } = storage.config;

  stage = "dump";
  const r = spawnSync(process.execPath, [join(here, "db-backup.mjs"), "--out", work, "--require-encryption", "--require-readonly"], {
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, DATABASE_URL: "" },
  });
  if (r.status !== 0) throw new Error(`db-backup.mjs exited with ${r.status}`);
  const manifestFile = resolve(work, readdirJson(work));
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  const archive = manifest.file;
  if (!manifest.encrypted || !isEncrypted(archive)) throw new Error("archive is not encrypted; refusing to upload");
  const digest = await sha256(archive);
  if (digest !== manifest.sha256) throw new Error("archive changed after it was checksummed");

  stage = "upload";
  const at = new Date(manifest.createdAt);
  const name = basename(archive);
  const key = dailyKey(prefix, name, at);
  const files = [
    [key, archive, "application/octet-stream"],
    [`${key}.sha256`, `${archive}.sha256`, "text/plain"],
    [`${key}.json`, manifestFile, "application/json"],
  ];
  for (const [k, f, type] of files) await storage.putFile(k, f, await sha256(f), type);

  stage = "verify";
  const stat = await storage.head(key);
  if (stat.size !== manifest.bytes) throw new Error(`stored size ${stat.size} differs from local ${manifest.bytes}`);
  const back = join(work, "verify.enc");
  await storage.getToFile(key, back);
  if ((await sha256(back)) !== digest) throw new Error("downloaded copy does not match the archive's SHA-256");
  console.log(`✓ stored and verified ${key} (${manifest.bytes} bytes, sha256 ${digest.slice(0, 12)}…)`);

  stage = "monthly";
  const month = monthlyPrefix(prefix, at);
  let monthly = null;
  if ((await storage.list(month)).length === 0) {
    monthly = `${month}${name}`;
    for (const [k, f, type] of files) await storage.putFile(k.replace(key, monthly), f, await sha256(f), type);
    console.log(`✓ first backup of the month also kept as ${monthly}`);
  }

  stage = "retention";
  let pruned = [];
  if (!process.argv.includes("--no-prune")) {
    const keys = (await storage.list(`${prefix}/`)).map((o) => o.key);
    pruned = planRetention(keys, prefix, new Date(), { dailyDays: Number(process.env.BACKUP_DAILY_DAYS || 35), monthlyMonths: Number(process.env.BACKUP_MONTHLY_MONTHS || 12) });
    for (const k of pruned) await storage.delete(k);
    console.log(`✓ retention removed ${pruned.length} object(s)`);
  }
  return { key, monthly, bytes: manifest.bytes, rowCounts: manifest.rowCounts, pruned: pruned.length, sha256: digest };
}

function readdirJson(dir) {
  const out = readdirSync(dir).filter((f) => f.endsWith(".dump.enc.json"));
  if (out.length !== 1) throw new Error(`expected one manifest, found ${out.length}`);
  return out[0];
}

async function report(ok, error) {
  const seconds = (Date.now() - started) / 1000;
  const hb = process.env.BACKUP_HEARTBEAT_URL;
  if (hb) await fetch(ok ? hb : `${hb.replace(/\/+$/, "")}/fail`, { method: "POST", signal: AbortSignal.timeout(10_000) }).catch(() => console.warn("! heartbeat ping failed"));
  const pg = process.env.BACKUP_PUSHGATEWAY_URL;
  if (pg) {
    const now = Math.floor(Date.now() / 1000);
    const lines = [
      "# TYPE payzen_backup_last_run_success gauge",
      `payzen_backup_last_run_success ${ok ? 1 : 0}`,
      "# TYPE payzen_backup_last_run_timestamp_seconds gauge",
      `payzen_backup_last_run_timestamp_seconds ${now}`,
      "# TYPE payzen_backup_duration_seconds gauge",
      `payzen_backup_duration_seconds ${seconds.toFixed(1)}`,
      ...(ok ? ["# TYPE payzen_backup_last_success_timestamp_seconds gauge", `payzen_backup_last_success_timestamp_seconds ${now}`, "# TYPE payzen_backup_size_bytes gauge", `payzen_backup_size_bytes ${result.bytes}`] : []),
    ];
    // POST (not PUT) keeps the last success timestamp when a later run fails.
    await fetch(`${pg.replace(/\/+$/, "")}/metrics/job/payzen_backup/env/${envLabel}`, { method: "POST", body: `${lines.join("\n")}\n`, signal: AbortSignal.timeout(10_000) })
      .then((res) => { if (!res.ok) console.warn(`! pushgateway answered ${res.status}`); })
      .catch(() => console.warn("! pushgateway push failed"));
  }
  if (ok) {
    summary(`### ✅ Backup (${envLabel}) stored and verified`);
    summary(`- Object: \`${result.key}\` (${result.bytes} bytes, ${Object.keys(result.rowCounts ?? {}).length} tables)`);
    if (result.monthly) summary(`- Monthly copy: \`${result.monthly}\``);
    summary(`- Retention removed ${result.pruned} object(s); took ${seconds.toFixed(0)} s`);
  } else {
    summary(`### ❌ Backup (${envLabel}) failed at stage: ${stage}`);
    summary(`- ${error}`);
    summary("- Nothing unverified counts as a backup. See docs/backup-and-recovery.md#when-a-backup-fails.");
  }
}

try {
  result = await main();
  await report(true);
  console.log(`Backup job succeeded in ${((Date.now() - started) / 1000).toFixed(0)} s`);
} catch (err) {
  // Messages are ours or HTTP statuses from storage: no credentials. Still scrub URLs to hosts.
  const msg = String(err?.message ?? err).replace(/([a-z]+:\/\/)([^@\s/]*@)?([^/\s]+)\S*/gi, "$1$3/…");
  console.error(`Backup job FAILED at stage "${stage}": ${msg}`);
  await report(false, `${stage}: ${msg}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
