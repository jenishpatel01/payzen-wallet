#!/usr/bin/env node
/**
 * Migration safety gate (no database needed). Run in CI on every change and before any deploy.
 *
 *   node scripts/check-migrations.mjs                  # scan every migration
 *   node scripts/check-migrations.mjs --base origin/main   # also: committed migrations unchanged, new ones ordered last
 *
 * BLOCKED unless the migration file contains a review marker line:
 *   -- payzen-migration-reviewed: <who approved it and why it is safe>
 *   DROP TABLE / COLUMN / TYPE / SCHEMA / VIEW, TRUNCATE, DELETE FROM, RENAME (table, column,
 *   enum value), ALTER COLUMN ... TYPE, DROP VALUE. These lose data or break the running
 *   (previous) release during a rolling deploy. Do them as expand → migrate → contract
 *   across releases, with a verified backup taken first.
 *
 * WARNED (printed, not failing): DROP INDEX / CONSTRAINT, SET NOT NULL, ADD COLUMN NOT NULL
 * without DEFAULT, CREATE INDEX without CONCURRENTLY on a table that already existed.
 *
 * With --base: a migration that is already committed must never change (Prisma checksums
 * it; an edited file fails `migrate deploy` everywhere it was applied), and new migrations
 * must sort after every existing one so they apply in order.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dir = join(root, "prisma", "migrations");
const args = process.argv.slice(2);
const baseIdx = args.indexOf("--base");
const base = baseIdx >= 0 ? args[baseIdx + 1] : null;

const MARKER = /^--\s*payzen-migration-reviewed:\s*\S.{5,}/im;
const BLOCK = [
  [/\bDROP\s+(TABLE|SCHEMA|VIEW|MATERIALIZED\s+VIEW)\b/i, "drops a table/schema/view"],
  [/\bDROP\s+COLUMN\b/i, "drops a column"],
  [/\bDROP\s+TYPE\b/i, "drops a type"],
  [/\bTRUNCATE\b/i, "truncates a table"],
  [/\bDELETE\s+FROM\b/i, "deletes rows"],
  [/\bRENAME\s+(COLUMN|TO|VALUE)\b/i, "renames a table, column or enum value (breaks the previous release)"],
  [/\bALTER\s+COLUMN\s+"?\w+"?\s+(SET\s+DATA\s+)?TYPE\b/i, "changes a column type (rewrite + lock, may lose data)"],
  [/\bDROP\s+VALUE\b/i, "drops an enum value"],
];
const WARN = [
  [/\bDROP\s+INDEX\b/i, "drops an index (check query plans)"],
  [/\bDROP\s+CONSTRAINT\b/i, "drops a constraint"],
  [/\bSET\s+NOT\s+NULL\b/i, "SET NOT NULL scans the table and fails if any row is NULL"],
  [/\bADD\s+COLUMN\s+"?\w+"?\s+[^,;]*\bNOT\s+NULL\b(?![^,;]*\bDEFAULT\b)/i, "NOT NULL column without DEFAULT fails on a non-empty table"],
];

/** Statements with comments removed, so commented-out SQL never triggers a rule. */
function statements(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

if (!existsSync(dir)) {
  console.error(`No migrations folder at ${dir}`);
  process.exit(1);
}
const names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
let errors = 0;
let warnings = 0;

for (const name of names) {
  const file = join(dir, name, "migration.sql");
  if (!existsSync(file)) {
    console.error(`✗ ${name}: missing migration.sql`);
    errors++;
    continue;
  }
  const sql = readFileSync(file, "utf8");
  const reviewed = MARKER.test(sql);
  // Tables created by this same migration are new and empty: indexing them locks nothing that matters.
  const createdHere = new Set();
  for (const stmt of statements(sql)) {
    const created = /^CREATE\s+TABLE\s+"?(\w+)"?/i.exec(stmt)?.[1];
    for (const [re, why] of BLOCK) {
      if (!re.test(stmt)) continue;
      if (reviewed) console.log(`  ${name}: reviewed destructive change: ${why}`);
      else {
        console.error(`✗ ${name}: ${why}\n    ${stmt.split("\n")[0].slice(0, 120)}\n    Add "-- payzen-migration-reviewed: <approver, reason>" after review, or split into expand/contract releases.`);
        errors++;
      }
    }
    for (const [re, why] of WARN) {
      if (re.test(stmt)) {
        console.warn(`! ${name}: ${why}`);
        warnings++;
      }
    }
    // Only the newest migration (the one under review); history is noise here.
    const index = /^CREATE\s+(UNIQUE\s+)?INDEX\s+(?!CONCURRENTLY)[^]*?\bON\s+"?(\w+)"?/i.exec(stmt);
    if (index && !createdHere.has(index[2]) && name === names.at(-1)) {
      console.warn(`! ${name}: CREATE INDEX on existing table "${index[2]}" without CONCURRENTLY locks writes while it builds`);
      warnings++;
    }
    if (created) createdHere.add(created);
  }
}

if (base) {
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim();
  let changed;
  try {
    changed = git("diff", "--relative", "--name-status", "--no-renames", `${base}...HEAD`, "--", "prisma/migrations");
  } catch (err) {
    console.error(`✗ cannot diff against ${base}: ${err.message.split("\n")[0]}`);
    process.exit(1);
  }
  const existingAtBase = new Set(
    git("ls-tree", "-d", "--name-only", `${base}`, "prisma/migrations/")
      .split("\n")
      .filter(Boolean)
      .map((p) => p.split("/").pop()),
  );
  const newest = [...existingAtBase].sort().at(-1) ?? "";
  for (const line of changed.split("\n").filter(Boolean)) {
    const [status, path] = line.split("\t");
    const migration = path.split("/")[2];
    if (path.endsWith("migration_lock.toml")) continue;
    if (status !== "A" && existingAtBase.has(migration)) {
      console.error(`✗ ${migration}: committed migration was ${status === "D" ? "deleted" : "modified"}. Never edit an applied migration; add a new one.`);
      errors++;
    }
    if (status === "A" && !existingAtBase.has(migration) && migration <= newest) {
      console.error(`✗ ${migration}: sorts before the newest existing migration (${newest}); regenerate it so it applies last.`);
      errors++;
    }
  }
}

console.log(`${names.length} migrations checked: ${errors} blocking, ${warnings} warnings.`);
process.exit(errors ? 1 : 0);
