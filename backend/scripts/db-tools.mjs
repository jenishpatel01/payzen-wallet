/**
 * Shared helpers for db-backup.mjs and db-restore.mjs.
 * Connection details reach pg_dump/pg_restore as PG* environment variables, never as
 * command-line arguments (argv is visible to every user on the host via `ps`).
 */
import { Buffer } from "node:buffer";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, openSync, readSync, closeSync, statSync, createReadStream, createWriteStream } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { URL } from "node:url";

export const MAGIC = Buffer.from("PZBK1\n");
const SALT = 16;
const IV = 12;
const TAG = 16;

/** pg_dump/pg_restore from PATH, or PG_BIN (e.g. "C:/Program Files/PostgreSQL/18/bin"). */
export function pgBin(name) {
  const dir = process.env.PG_BIN ?? (process.platform === "win32" ? "C:/Program Files/PostgreSQL/18/bin" : "");
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  return dir && existsSync(join(dir, exe)) ? join(dir, exe) : name;
}

/** postgres:// URL → libpq environment (PGHOST, PGPASSWORD, PGSSLMODE...). */
export function pgEnv(url) {
  const u = new URL(url);
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error("not a postgres:// URL");
  const env = {
    PGHOST: decodeURIComponent(u.hostname),
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, "")),
  };
  const ssl = u.searchParams.get("sslmode");
  if (ssl) env.PGSSLMODE = ssl;
  return env;
}

/** Host/database label safe to print (no user, no password, no query). */
export function describe(url) {
  const u = new URL(url);
  return `${u.hostname}:${u.port || 5432}/${u.pathname.replace(/^\//, "")}`;
}

function key(passphrase, salt) {
  if (!passphrase || passphrase.length < 16) throw new Error("BACKUP_PASSPHRASE must be at least 16 characters");
  return scryptSync(passphrase, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

/** AES-256-GCM, streamed. Layout: MAGIC | salt | iv | ciphertext | tag. */
export async function encryptFile(src, dst, passphrase) {
  const salt = randomBytes(SALT);
  const iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", key(passphrase, salt), iv);
  const out = createWriteStream(dst, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(src), cipher, out, { end: false }).catch((e) => {
    out.destroy();
    throw e;
  });
  await new Promise((res, rej) => out.end(cipher.getAuthTag(), (e) => (e ? rej(e) : res())));
}

export function isEncrypted(file) {
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(MAGIC.length);
    readSync(fd, head, 0, MAGIC.length, 0);
    return head.equals(MAGIC);
  } finally {
    closeSync(fd);
  }
}

/** Decrypts and authenticates; a wrong passphrase or tampered file throws before the output is trusted. */
export async function decryptFile(src, dst, passphrase) {
  const size = statSync(src).size;
  const headLen = MAGIC.length + SALT + IV;
  if (size < headLen + TAG) throw new Error("encrypted backup is truncated");
  const fd = openSync(src, "r");
  const head = Buffer.alloc(headLen);
  const tag = Buffer.alloc(TAG);
  readSync(fd, head, 0, headLen, 0);
  readSync(fd, tag, 0, TAG, size - TAG);
  closeSync(fd);
  const salt = head.subarray(MAGIC.length, MAGIC.length + SALT);
  const iv = head.subarray(MAGIC.length + SALT);
  const decipher = createDecipheriv("aes-256-gcm", key(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  await pipeline(createReadStream(src, { start: headLen, end: size - TAG - 1 }), decipher, createWriteStream(dst, { mode: 0o600 }));
}

/** Pass-through stream that hashes what flows through it. */
export function hashing(hash) {
  return new Transform({
    transform(chunk, _enc, cb) {
      hash.update(chunk);
      cb(null, chunk);
    },
  });
}
