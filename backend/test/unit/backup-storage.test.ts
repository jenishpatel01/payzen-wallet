import { describe, expect, it } from "vitest";
import { archiveTime, dailyKey, monthlyPrefix, planRetention, StorageError, storageConfigFromEnv, withRetry } from "../../scripts/backup-storage.mjs";

const P = "payzen/production";
const NOW = new Date("2026-12-07T03:00:00Z");
const name = (d: Date) => `payzen-payzen-${d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}.dump.enc`;
const set = (key: string) => [key, `${key}.sha256`, `${key}.json`];
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

describe("backup storage layout", () => {
  it("names objects by date", () => {
    const at = new Date("2026-12-07T02:30:00Z");
    expect(dailyKey(P, name(at), at)).toBe("payzen/production/daily/2026/12/payzen-payzen-20261207T023000Z.dump.enc");
    expect(monthlyPrefix(P, at)).toBe("payzen/production/monthly/2026-12/");
    expect(archiveTime(`${dailyKey(P, name(at), at)}.json`)?.toISOString()).toBe("2026-12-07T02:30:00.000Z");
    expect(archiveTime("payzen/production/daily/2026/12/notes.txt")).toBeNull();
  });

  it("refuses plain-http endpoints except a local test server, and reports missing settings by name", () => {
    const base = { BACKUP_S3_BUCKET: "b", BACKUP_S3_ACCESS_KEY_ID: "id", BACKUP_S3_SECRET_ACCESS_KEY: "secret-value" };
    expect(() => storageConfigFromEnv({ ...base, BACKUP_S3_ENDPOINT: "http://s3.example.com" })).toThrow(/must be https/);
    expect(storageConfigFromEnv({ ...base, BACKUP_S3_ENDPOINT: "http://127.0.0.1:8333" }).prefix).toBe("payzen");
    try {
      storageConfigFromEnv({ BACKUP_S3_SECRET_ACCESS_KEY: "secret-value" });
      expect.unreachable();
    } catch (e) {
      expect(String(e)).toMatch(/BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID/);
      expect(String(e)).not.toMatch(/secret-value/);
    }
  });
});

describe("backup retention (35 daily, 12 monthly)", () => {
  it("drops daily sets older than 35 days and monthly sets outside the last 12 months", () => {
    const keys: string[] = [];
    for (const d of [0, 1, 34, 36, 90]) keys.push(...set(dailyKey(P, name(daysAgo(d)), daysAgo(d))));
    const month = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1, 2, 30));
    for (const at of [month(2026, 12), month(2026, 1), month(2025, 12), month(2025, 11)]) keys.push(...set(`${monthlyPrefix(P, at)}${name(at)}`));
    keys.push(`${P}/daily/2020/01/readme.txt`); // not an archive: never touched

    const doomed = planRetention(keys, P, NOW);
    const doomedTimes = new Set(doomed.map((k) => archiveTime(k)!.toISOString()));
    expect(doomed).toHaveLength(4 * 3); // 36 and 90 days; Dec 2025 and Nov 2025 monthlies
    expect(doomedTimes).toEqual(new Set([daysAgo(36), daysAgo(90), month(2025, 12), month(2025, 11)].map((d) => d.toISOString())));
    expect(doomed).not.toContain(`${P}/daily/2020/01/readme.txt`);
  });

  it("keeps the newest daily backup even when it is too old (stalled job)", () => {
    const old = set(dailyKey(P, name(daysAgo(50)), daysAgo(50)));
    const older = set(dailyKey(P, name(daysAgo(60)), daysAgo(60)));
    expect(planRetention([...old, ...older], P, NOW).sort()).toEqual(older.sort());
  });

  it("only considers keys under its own prefix", () => {
    const other = set(dailyKey("payzen/staging", name(daysAgo(90)), daysAgo(90)));
    expect(planRetention(other, P, NOW)).toEqual([]);
  });
});

describe("storage retries", () => {
  const quiet = { warn: () => undefined };
  it("retries server errors and network failures, then succeeds", async () => {
    let calls = 0;
    const out = await withRetry("t", async () => {
      calls++;
      if (calls === 1) throw new StorageError("x", 503);
      if (calls === 2) throw new TypeError("fetch failed");
      return "ok";
    }, { baseMs: 1, log: quiet });
    expect([out, calls]).toEqual(["ok", 3]);
  });

  it("does not retry client errors (bad credentials, missing bucket)", async () => {
    let calls = 0;
    await expect(withRetry("t", async () => {
      calls++;
      throw new StorageError("PutObject k failed: HTTP 403", 403);
    }, { baseMs: 1, log: quiet })).rejects.toThrow(/403/);
    expect(calls).toBe(1);
  });

  it("gives up after the attempt limit", async () => {
    let calls = 0;
    await expect(withRetry("t", async () => {
      calls++;
      throw new StorageError("busy", 500);
    }, { attempts: 3, baseMs: 1, log: quiet })).rejects.toThrow(/busy/);
    expect(calls).toBe(3);
  });
});
