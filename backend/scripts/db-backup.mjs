#!/usr/bin/env node
/**
 * Logical PostgreSQL backup (pg_dump custom format), verified and checksummed.
 *
 *   BACKUP_DATABASE_URL=postgresql://... BACKUP_PASSPHRASE=... node scripts/db-backup.mjs --out ./backups
 *
 * - Source: BACKUP_DATABASE_URL (preferably a read-only role), else DATABASE_URL. Use a
 *   DIRECT (non-pooled) URL: pg_dump needs a session, not a transaction-mode pooler.
 * - Output: payzen-<db>-<UTC timestamp>.dump, or .dump.enc when BACKUP_PASSPHRASE is set
 *   (AES-256-GCM, key derived with scrypt). Production backups must be encrypted unless the
 *   storage they land on is encrypted with keys you control.
 * - Verification: `pg_restore --list` must read the archive before it counts as a backup,
 *   and a .sha256 file is written next to it.
 * - pg_dump's major version must be >= the server's (install PostgreSQL client 18 for PG 18).
 *
 * This is the portable second line of defence. The first is the managed provider's
 * point-in-time recovery; see docs/operations.md#backups.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Writable } from "node:stream";
import { describe, encryptFile, hashing, pgBin, pgEnv } from "./db-tools.mjs";

const root = resolve(import.meta.dirname, "..");
if (existsSync(join(root, ".env")) && !process.env.BACKUP_DATABASE_URL && !process.env.DATABASE_URL) process.loadEnvFile(join(root, ".env"));

const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const outDir = resolve(outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : join(root, "backups"));
const url = process.env.BACKUP_DATABASE_URL || process.env.DATABASE_URL;
const passphrase = process.env.BACKUP_PASSPHRASE;
if (!url) {
  console.error("Set BACKUP_DATABASE_URL (or DATABASE_URL).");
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const env = { ...process.env, ...pgEnv(url) };
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const dump = join(outDir, `payzen-${env.PGDATABASE}-${stamp}.dump`);

console.log(`Backing up ${describe(url)} → ${dump}${passphrase ? ".enc" : ""}`);
const version = execFileSync(pgBin("pg_dump"), ["--version"], { encoding: "utf8" }).trim();
const started = Date.now();
// -Fc: compressed custom format (selective + parallel restore). No owners/ACLs: restores
// into a managed database whose roles differ. Credentials travel in env, not argv.
const r = spawnSync(pgBin("pg_dump"), ["-Fc", "--no-owner", "--no-acl", "-f", dump], { env, stdio: ["ignore", "inherit", "inherit"] });
if (r.status !== 0) {
  rmSync(dump, { force: true });
  console.error(`pg_dump failed (exit ${r.status})`);
  process.exit(1);
}

// An archive that pg_restore can't list is not a backup.
const list = spawnSync(pgBin("pg_restore"), ["--list", dump], { encoding: "utf8" });
if (list.status !== 0) {
  console.error("Verification failed: pg_restore cannot read the archive");
  process.exit(1);
}
const tables = list.stdout.split("\n").filter((l) => / TABLE DATA /.test(l)).length;

let final = dump;
if (passphrase) {
  final = `${dump}.enc`;
  await encryptFile(dump, final, passphrase);
  rmSync(dump);
}
const hash = createHash("sha256");
await pipeline(createReadStream(final), hashing(hash), new Writable({ write: (_c, _e, cb) => cb() }));
const digest = hash.digest("hex");
writeFileSync(`${final}.sha256`, `${digest}  ${basename(final)}\n`);

const summary = {
  file: final,
  bytes: statSync(final).size,
  sha256: digest,
  encrypted: !!passphrase,
  tablesWithData: tables,
  durationMs: Date.now() - started,
  pgDump: version,
  source: describe(url),
  createdAt: new Date().toISOString(),
};
writeFileSync(`${final}.json`, JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
if (!passphrase) console.warn("WARNING: backup is NOT encrypted (BACKUP_PASSPHRASE unset). Store it only on encrypted storage.");
