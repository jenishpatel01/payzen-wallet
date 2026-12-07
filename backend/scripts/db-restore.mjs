#!/usr/bin/env node
/**
 * Restore a db-backup.mjs archive into an EMPTY database, then verify it.
 *
 *   node scripts/db-restore.mjs --file backups/payzen-x.dump.enc --target-url postgresql://.../payzen_restore
 *     [--compare-with postgresql://.../payzen_source]     # restore drill: row counts must match
 *     [--expect-manifest backups/payzen-x.dump.enc.json]  # row counts recorded at backup time must match
 *
 * Safety rules (no flag turns these off):
 * - The target is given explicitly with --target-url. DATABASE_URL is never used, so a
 *   restore cannot land on the live database by accident.
 * - The target must be empty (no tables in schema public). Restoring production means:
 *   create a NEW database, restore into it, verify, then repoint DATABASE_URL. The old
 *   database stays untouched until you decide otherwise.
 * - The checksum next to the archive must match, and encrypted archives are authenticated
 *   (AES-GCM) before pg_restore sees a byte.
 *
 * Verification: migration history present and complete, row counts per table, and either
 * --expect-manifest (exact counts taken in the backup's own snapshot; works long after the
 * source has moved on) or --compare-with (a quiesced source database).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import { decryptFile, describe, hashing, isEncrypted, pgBin, pgEnv } from "./db-tools.mjs";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const file = opt("--file") && resolve(opt("--file"));
const target = opt("--target-url");
const compare = opt("--compare-with");
const manifestFile = opt("--expect-manifest");
if (!file || !target) {
  console.error("Usage: db-restore.mjs --file <archive> --target-url <postgres URL of an EMPTY database> [--compare-with <source URL>]");
  process.exit(2);
}
if (!existsSync(file)) {
  console.error(`No such file: ${file}`);
  process.exit(2);
}

// 1. Checksum
const sumFile = `${file}.sha256`;
if (existsSync(sumFile)) {
  const expected = readFileSync(sumFile, "utf8").split(/\s+/)[0];
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hashing(hash), new Writable({ write: (_c, _e, cb) => cb() }));
  if (hash.digest("hex") !== expected) {
    console.error("Checksum mismatch: the archive is corrupt or was modified. Aborting.");
    process.exit(1);
  }
  console.log("✓ checksum matches");
} else console.warn(`! no ${basename(sumFile)}; integrity not verified`);

// 2. Target must be empty
const count = async (url, sql) => {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(sql)).rows;
  } finally {
    await c.end();
  }
};
const existing = await count(target, "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'");
if (existing[0].n > 0) {
  console.error(`Target ${describe(target)} is not empty (${existing[0].n} tables). Restore only into a new, empty database.`);
  process.exit(1);
}

// 3. Decrypt (authenticated) to a private temp file
let archive = file;
let temp = null;
if (isEncrypted(file)) {
  if (!process.env.BACKUP_PASSPHRASE) {
    console.error("Archive is encrypted: set BACKUP_PASSPHRASE.");
    process.exit(2);
  }
  temp = join(tmpdir(), `pz-restore-${process.pid}.dump`);
  try {
    await decryptFile(file, temp, process.env.BACKUP_PASSPHRASE);
  } catch {
    rmSync(temp, { force: true });
    console.error("Decryption failed: wrong passphrase or tampered archive.");
    process.exit(1);
  }
  archive = temp;
  console.log("✓ decrypted and authenticated");
}

// 4. Restore
console.log(`Restoring into ${describe(target)} ...`);
const started = Date.now();
const r = spawnSync(pgBin("pg_restore"), ["--no-owner", "--no-acl", "--exit-on-error", "--single-transaction", "-d", pgEnv(target).PGDATABASE, archive], {
  env: { ...process.env, ...pgEnv(target) },
  stdio: ["ignore", "inherit", "inherit"],
});
if (temp) rmSync(temp, { force: true });
if (r.status !== 0) {
  console.error(`pg_restore failed (exit ${r.status}); the target was left unchanged (single transaction).`);
  process.exit(1);
}
console.log(`✓ restored in ${Date.now() - started} ms`);

// 5. Verify
const tableCounts = async (url) => {
  const tables = await count(url, "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const out = {};
  try {
    for (const { table_name } of tables) out[table_name] = Number((await c.query(`SELECT count(*) AS n FROM "${table_name.replace(/"/g, '""')}"`)).rows[0].n);
  } finally {
    await c.end();
  }
  return out;
};
const restored = await tableCounts(target);
const migrations = await count(target, "SELECT count(*)::int AS applied, count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS failed, max(migration_name) AS latest FROM _prisma_migrations");
console.log(`✓ ${Object.keys(restored).length} tables, ${Object.values(restored).reduce((a, b) => a + b, 0)} rows; migrations applied=${migrations[0].applied} failed=${migrations[0].failed} latest=${migrations[0].latest}`);
let failed = migrations[0].failed > 0;
if (compare) {
  const source = await tableCounts(compare);
  const diffs = Object.keys({ ...source, ...restored }).filter((t) => source[t] !== restored[t]);
  if (diffs.length) {
    failed = true;
    for (const t of diffs) console.error(`✗ ${t}: source ${source[t] ?? "missing"} vs restored ${restored[t] ?? "missing"}`);
    console.error("Row counts differ. If the source changed since the backup, re-run against a quiesced source.");
  } else console.log(`✓ row counts match ${describe(compare)} for all ${Object.keys(source).length} tables`);
}
if (manifestFile) {
  const expected = JSON.parse(readFileSync(manifestFile, "utf8")).rowCounts;
  if (!expected) {
    failed = true;
    console.error("✗ the manifest has no rowCounts (backup taken with --no-row-counts or by an older script)");
  } else {
    const diffs = Object.keys({ ...expected, ...restored }).filter((t) => expected[t] !== restored[t]);
    if (diffs.length) {
      failed = true;
      for (const t of diffs) console.error(`✗ ${t}: backup ${expected[t] ?? "missing"} vs restored ${restored[t] ?? "missing"}`);
    } else console.log(`✓ row counts match the backup manifest for all ${Object.keys(expected).length} tables`);
  }
}
process.exit(failed ? 1 : 0);
