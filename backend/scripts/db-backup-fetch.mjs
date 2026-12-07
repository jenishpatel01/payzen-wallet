#!/usr/bin/env node
/**
 * Download one backup set (archive + .sha256 + .json manifest) from backup storage and verify
 * its checksum, ready for db-restore.mjs. Nothing is decrypted here.
 *
 *   node scripts/db-backup-fetch.mjs --latest --out ./restore            # newest daily backup
 *   node scripts/db-backup-fetch.mjs --key payzen/production/daily/2026/12/payzen-payzen-20261207T023000Z.dump.enc --out ./restore
 *   node scripts/db-backup-fetch.mjs --list                               # what is stored
 *
 * Storage settings: BACKUP_S3_* (see backup-storage.mjs). Prints the local archive path last,
 * so scripts can use `$(node scripts/db-backup-fetch.mjs --latest --out dir | tail -1)`.
 */
import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { archiveTime, BackupStorage, storageConfigFromEnv } from "./backup-storage.mjs";
import { hashing } from "./db-tools.mjs";

const args = process.argv.slice(2);
const opt = (n) => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : undefined);
const storage = new BackupStorage(storageConfigFromEnv(), { log: console });
const { prefix } = storage.config;

const archives = (await storage.list(`${prefix}/`)).filter((o) => o.key.endsWith(".dump.enc") && archiveTime(o.key));
if (args.includes("--list")) {
  for (const o of archives.sort((a, b) => a.key.localeCompare(b.key))) console.log(`${o.key}  ${o.size} bytes`);
  process.exit(0);
}

let key = opt("--key");
if (args.includes("--latest")) {
  const daily = archives.filter((o) => o.key.startsWith(`${prefix}/daily/`));
  daily.sort((a, b) => archiveTime(b.key) - archiveTime(a.key));
  key = daily[0]?.key;
  if (!key) {
    console.error(`No backups under ${prefix}/daily/`);
    process.exit(1);
  }
}
if (!key) {
  console.error("Usage: db-backup-fetch.mjs (--latest | --key <object key> | --list) [--out dir]");
  process.exit(2);
}

const out = resolve(opt("--out") ?? "restore");
mkdirSync(out, { recursive: true });
const local = join(out, basename(key));
await storage.getToFile(key, local);
await storage.getToFile(`${key}.sha256`, `${local}.sha256`);
await storage.getToFile(`${key}.json`, `${local}.json`);

const expected = readFileSync(`${local}.sha256`, "utf8").split(/\s+/)[0];
const h = createHash("sha256");
await pipeline(createReadStream(local), hashing(h), new Writable({ write: (_c, _e, cb) => cb() }));
if (h.digest("hex") !== expected) {
  console.error(`Checksum mismatch for ${key}: the stored copy is damaged. Try the previous day's backup.`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(`${local}.json`, "utf8"));
console.error(`✓ ${key}: ${manifest.bytes} bytes, created ${manifest.createdAt}, checksum verified`);
console.log(local);
