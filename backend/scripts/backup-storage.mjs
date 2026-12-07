/**
 * S3-compatible object storage for encrypted backups (AWS S3, Cloudflare R2, Backblaze B2,
 * Wasabi, MinIO, SeaweedFS...). Requests are signed with SigV4 by aws4fetch; nothing else.
 *
 * Configuration (environment; secrets marked):
 *   BACKUP_S3_ENDPOINT           https://<account>.r2.cloudflarestorage.com, https://s3.<region>.backblazeb2.com ...
 *   BACKUP_S3_REGION             region for signing (R2: auto; default us-east-1)
 *   BACKUP_S3_BUCKET             bucket name (create it with versioning / object lock in the provider console)
 *   BACKUP_S3_ACCESS_KEY_ID      secret
 *   BACKUP_S3_SECRET_ACCESS_KEY  secret
 *   BACKUP_S3_PREFIX             key prefix, e.g. payzen/production (default payzen)
 *
 * Credentials never appear in errors or logs: messages name the operation, the object key and
 * the HTTP status only.
 */
import { createReadStream, createWriteStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { AwsClient } from "aws4fetch";

export class StorageError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "StorageError";
    this.status = status;
  }
}

/** Retries network errors, 5xx and 429 with exponential backoff and jitter; 4xx fail fast. */
export async function withRetry(label, fn, { attempts = 4, baseMs = 1000, log = console } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const status = err instanceof StorageError ? err.status : undefined;
      const retryable = status === undefined || status >= 500 || status === 429;
      if (!retryable || i >= attempts) throw err;
      const wait = baseMs * 2 ** (i - 1) + Math.floor(Math.random() * baseMs);
      log.warn(`${label}: attempt ${i} failed (${status ?? err.name}); retrying in ${wait} ms`);
      await sleep(wait);
    }
  }
}

export function storageConfigFromEnv(env = process.env) {
  const missing = ["BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY"].filter((k) => !env[k]);
  if (missing.length) throw new Error(`Backup storage is not configured; missing: ${missing.join(", ")}`);
  const endpoint = env.BACKUP_S3_ENDPOINT.replace(/\/+$/, "");
  if (!/^https:\/\//.test(endpoint) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(endpoint))
    throw new Error("BACKUP_S3_ENDPOINT must be https (plain http only for a local test server)");
  return {
    endpoint,
    region: env.BACKUP_S3_REGION || "us-east-1",
    bucket: env.BACKUP_S3_BUCKET,
    accessKeyId: env.BACKUP_S3_ACCESS_KEY_ID,
    secretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY,
    prefix: (env.BACKUP_S3_PREFIX || "payzen").replace(/^\/+|\/+$/g, ""),
  };
}

export class BackupStorage {
  constructor(config, { log = console, retry = {} } = {}) {
    this.config = config;
    this.log = log;
    this.retry = { log, ...retry };
    this.aws = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, service: "s3", region: config.region });
  }

  /** Path-style URL (works with every provider above, unlike virtual-hosted buckets). */
  url(key = "", query = "") {
    const path = key ? `/${encodeURIComponent(this.config.bucket)}/${key.split("/").map(encodeURIComponent).join("/")}` : `/${encodeURIComponent(this.config.bucket)}`;
    return `${this.config.endpoint}${path}${query ? `?${query}` : ""}`;
  }

  async request(op, key, url, init = {}) {
    const res = await this.aws.fetch(url, init);
    if (!res.ok) {
      await res.body?.cancel();
      throw new StorageError(`${op} ${key || this.config.bucket} failed: HTTP ${res.status}`, res.status);
    }
    return res;
  }

  /** Creates the bucket if it does not exist (local tests; production buckets are made in the console). */
  async ensureBucket() {
    const head = await this.aws.fetch(this.url(), { method: "HEAD" });
    if (head.ok) return;
    await this.request("CreateBucket", "", this.url(), { method: "PUT" });
  }

  /**
   * Streams a file up. The SHA-256 of the body goes in x-amz-content-sha256, so the storage
   * service rejects the upload if a single byte arrives different.
   */
  async putFile(key, file, sha256Hex, contentType = "application/octet-stream") {
    const size = statSync(file).size;
    await withRetry(`upload ${key}`, async () => {
      const res = await this.request("PutObject", key, this.url(key), {
        method: "PUT",
        headers: { "Content-Type": contentType, "Content-Length": String(size), "X-Amz-Content-Sha256": sha256Hex },
        body: Readable.toWeb(createReadStream(file)),
        duplex: "half",
      });
      await res.body?.cancel();
    }, this.retry);
    return size;
  }

  async head(key) {
    return withRetry(`stat ${key}`, async () => {
      const res = await this.request("HeadObject", key, this.url(key), { method: "HEAD" });
      return { size: Number(res.headers.get("content-length")) };
    }, this.retry);
  }

  async getToFile(key, file) {
    await withRetry(`download ${key}`, async () => {
      const res = await this.request("GetObject", key, this.url(key));
      await pipeline(Readable.fromWeb(res.body), createWriteStream(file, { mode: 0o600 }));
    }, this.retry);
  }

  async getText(key) {
    return withRetry(`read ${key}`, async () => (await this.request("GetObject", key, this.url(key))).text(), this.retry);
  }

  /** Every key under a prefix (ListObjectsV2, paginated). */
  async list(prefix) {
    const keys = [];
    let token = "";
    do {
      const q = new URLSearchParams({ "list-type": "2", prefix, ...(token ? { "continuation-token": token } : {}) });
      const xml = await withRetry(`list ${prefix}`, async () => (await this.request("ListObjectsV2", prefix, this.url("", q.toString()))).text(), this.retry);
      for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const key = /<Key>([\s\S]*?)<\/Key>/.exec(m[1])?.[1];
        const size = /<Size>(\d+)<\/Size>/.exec(m[1])?.[1];
        if (key) keys.push({ key: unescapeXml(key), size: Number(size ?? 0) });
      }
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? unescapeXml(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "") : "";
    } while (token);
    return keys;
  }

  async delete(key) {
    await withRetry(`delete ${key}`, async () => {
      const res = await this.request("DeleteObject", key, this.url(key), { method: "DELETE" });
      await res.body?.cancel();
    }, this.retry);
  }
}

function unescapeXml(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

// ── Layout and retention ──────────────────────────────────────────────────────────────

/** payzen-<db>-20261207T023000Z.dump.enc (+ .sha256, .json) → its UTC timestamp. */
const ARCHIVE = /(?:^|\/)payzen-[A-Za-z0-9_-]+-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.dump\.enc(?:\.sha256|\.json)?$/;

export function archiveTime(key) {
  const m = ARCHIVE.exec(key);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}

/** Keys for one backup set: daily/YYYY/MM/<file> and, for the month's first backup, monthly/YYYY-MM/<file>. */
export function dailyKey(prefix, fileName, at) {
  const y = at.getUTCFullYear();
  const mo = String(at.getUTCMonth() + 1).padStart(2, "0");
  return `${prefix}/daily/${y}/${mo}/${fileName}`;
}
export function monthlyPrefix(prefix, at) {
  return `${prefix}/monthly/${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}/`;
}

/**
 * Which keys retention removes: daily sets older than `dailyDays`, and monthly sets outside the
 * last `monthlyMonths` calendar months (the current month counts, so 12 keeps 12 sets). Only keys that parse as PAYZEN archives are ever
 * returned, and the newest daily set is always kept, whatever its age (a stalled backup job must
 * not end with an empty bucket).
 */
export function planRetention(keys, prefix, now, { dailyDays = 35, monthlyMonths = 12 } = {}) {
  const doomed = [];
  const daily = keys.filter((k) => k.startsWith(`${prefix}/daily/`) && archiveTime(k));
  const newest = daily.reduce((max, k) => Math.max(max, archiveTime(k).getTime()), 0);
  const dailyCutoff = now.getTime() - dailyDays * 86_400_000;
  for (const k of daily) {
    const t = archiveTime(k).getTime();
    if (t < dailyCutoff && t !== newest) doomed.push(k);
  }
  const monthIndex = (d) => d.getUTCFullYear() * 12 + d.getUTCMonth();
  for (const k of keys) {
    if (!k.startsWith(`${prefix}/monthly/`)) continue;
    const t = archiveTime(k);
    if (t && monthIndex(now) - monthIndex(t) >= monthlyMonths) doomed.push(k);
  }
  return doomed;
}
