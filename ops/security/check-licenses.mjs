#!/usr/bin/env node
/**
 * Checks every package in the given npm lockfiles against ops/security/license-policy.json.
 * A package passes when its SPDX expression is satisfied by the allowed list (OR: any side,
 * AND: both sides) or when it matches a documented exception. Unknown or missing licenses fail.
 * Exceptions that no longer match any package also fail, so the list can't go stale.
 *
 *   node ops/security/check-licenses.mjs backend/package-lock.json frontend/package-lock.json ...
 * No dependencies: reads the lockfiles only (lockfileVersion 2 or 3).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const policy = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "license-policy.json"), "utf8"));
const allowed = new Set(policy.allowed.map((l) => l.toUpperCase()));

/** Evaluates an SPDX-like expression ("MIT", "(MIT OR Apache-2.0)", "MIT and ISC"). */
export function satisfies(expr) {
  const tokens = String(expr).replace(/[()]/g, (p) => ` ${p} `).trim().split(/\s+/);
  let i = 0;
  const atom = () => {
    const t = tokens[i++];
    if (t === "(") {
      const v = or();
      i++; // ")"
      return v;
    }
    return allowed.has(String(t).replace(/\+$/, "").toUpperCase());
  };
  const and = () => {
    let v = atom();
    while (tokens[i]?.toUpperCase() === "AND") {
      i++;
      v = atom() && v;
    }
    return v;
  };
  const or = () => {
    let v = and();
    while (tokens[i]?.toUpperCase() === "OR") {
      i++;
      v = and() || v;
    }
    return v;
  };
  const result = or();
  return i === tokens.length && result;
}

const exceptionFor = (name) => policy.exceptions.find((e) => e.package === name || (e.packagePrefix && name.startsWith(e.packagePrefix)));

const files = process.argv.slice(2);
if (!files.length) {
  console.error("usage: check-licenses.mjs <package-lock.json>...");
  process.exit(2);
}

const failures = [];
const used = new Set();
let checked = 0;
for (const file of files) {
  const lock = JSON.parse(readFileSync(file, "utf8"));
  for (const [path, meta] of Object.entries(lock.packages ?? {})) {
    if (!path || meta.link) continue; // the root project, workspace links
    const name = meta.name ?? path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    checked++;
    if (meta.license && satisfies(meta.license)) continue;
    const ex = exceptionFor(name);
    if (ex) {
      used.add(ex);
      continue;
    }
    failures.push(`${file}: ${name}@${meta.version} ${meta.license ?? "(no license field)"}${meta.dev ? " (dev)" : ""}`);
  }
}

const stale = policy.exceptions.filter((e) => !used.has(e));
for (const e of stale) failures.push(`policy: exception for ${e.package ?? e.packagePrefix + "*"} matches no package; remove it`);

if (failures.length) {
  console.error(`License check failed (${failures.length}):\n  ${failures.join("\n  ")}`);
  console.error("Allow the license or add a documented exception in ops/security/license-policy.json.");
  process.exit(1);
}
console.log(`License check passed: ${checked} packages, ${used.size} documented exceptions in use.`);
