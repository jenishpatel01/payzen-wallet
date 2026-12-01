#!/usr/bin/env node
/**
 * Local development Postgres cluster, isolated from any system install.
 *
 *   node scripts/local-postgres.mjs init    # create .pgdata + .env (random password), create dev + test DBs
 *   node scripts/local-postgres.mjs start | stop | status
 *
 * Uses the PostgreSQL binaries on PATH or PG_BIN (e.g. "C:/Program Files/PostgreSQL/18/bin").
 * Listens on 127.0.0.1 only. For anything other than local development, point
 * DATABASE_URL at a managed Postgres instead.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const root = resolve(import.meta.dirname, "..");
const data = join(root, ".pgdata");
const port = process.env.PG_LOCAL_PORT ?? "5433";
const bin = (name) => {
  const dir = process.env.PG_BIN ?? (process.platform === "win32" ? "C:/Program Files/PostgreSQL/18/bin" : "");
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  return dir && existsSync(join(dir, exe)) ? join(dir, exe) : name;
};
const run = (name, args, opts = {}) => execFileSync(bin(name), args, { stdio: "inherit", ...opts });

const cmd = process.argv[2] ?? "status";

if (cmd === "init") {
  if (existsSync(data)) {
    console.log(".pgdata already exists; nothing to do");
    process.exit(0);
  }
  const password = randomBytes(24).toString("base64url");
  const pwDir = join(tmpdir(), `pz-${randomBytes(6).toString("hex")}`);
  mkdirSync(pwDir);
  const pwFile = join(pwDir, "pw");
  writeFileSync(pwFile, password, { mode: 0o600 });
  try {
    run("initdb", ["-D", data, "-U", "payzen", "--auth=scram-sha-256", `--pwfile=${pwFile}`, "-E", "UTF8", "--locale=C"]);
  } finally {
    rmSync(pwDir, { recursive: true, force: true });
  }
  const conf = join(data, "postgresql.conf");
  writeFileSync(conf, readFileSync(conf, "utf8") + `\nlisten_addresses = '127.0.0.1'\nport = ${port}\n`);
  run("pg_ctl", ["-D", data, "-l", join(data, "server.log"), "-w", "start"], { stdio: "ignore" });
  const env = { ...process.env, PGPASSWORD: password };
  for (const db of ["payzen_dev", "payzen_test"]) {
    run("createdb", ["-h", "127.0.0.1", "-p", port, "-U", "payzen", db], { env });
  }
  const envPath = join(root, ".env");
  const url = (db) => `postgresql://payzen:${password}@127.0.0.1:${port}/${db}`;
  const lines = [
    `DATABASE_URL=${url("payzen_dev")}`,
    `TEST_DATABASE_URL=${url("payzen_test")}`,
    `SESSION_SECRET=${randomBytes(48).toString("base64url")}`,
  ];
  const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  const kept = existing.split(/\r?\n/).filter((l) => l && !/^(DATABASE_URL|TEST_DATABASE_URL|SESSION_SECRET)=/.test(l));
  writeFileSync(envPath, [...lines, ...kept].join("\n") + "\n", { mode: 0o600 });
  console.log(`Local Postgres ready on 127.0.0.1:${port}; credentials written to .env (gitignored).`);
} else if (cmd === "start") {
  run("pg_ctl", ["-D", data, "-l", join(data, "server.log"), "-w", "start"], { stdio: "ignore" });
} else if (cmd === "stop") {
  run("pg_ctl", ["-D", data, "-w", "stop", "-m", "fast"]);
} else {
  const r = spawnSync(bin("pg_ctl"), ["-D", data, "status"], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}
