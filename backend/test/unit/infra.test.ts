import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";
import { ErrorReportingService } from "../../src/infra/error-reporting.service.js";
import { JobsService } from "../../src/infra/jobs.service.js";
import { MetricsService } from "../../src/infra/metrics.service.js";

const base = { DATABASE_URL: "postgresql://u:p@localhost/db", SESSION_SECRET: "s".repeat(48) };
const prod = { ...base, NODE_ENV: "production", EMAIL_PROVIDER: "resend", EMAIL_PROVIDER_KEY: "k", CORS_ORIGINS: "https://app.example" };

describe("deployment configuration", () => {
  it("derives APP_ENV, log format and drain time from NODE_ENV", () => {
    expect(loadEnv(base)).toMatchObject({ APP_ENV: "development", LOG_FORMAT: "pretty", SHUTDOWN_DRAIN_MS: 0 });
    expect(loadEnv(prod)).toMatchObject({ APP_ENV: "production", LOG_FORMAT: "json", SHUTDOWN_DRAIN_MS: 5000 });
    expect(loadEnv({ ...prod, APP_ENV: "staging" }).APP_ENV).toBe("staging");
  });

  it("refuses staging/production labels on a non-production runtime and pretty logs in production", () => {
    expect(() => loadEnv({ ...base, APP_ENV: "staging" })).toThrow(/NODE_ENV: must be "production" when APP_ENV=staging/);
    expect(() => loadEnv({ ...prod, LOG_FORMAT: "pretty" })).toThrow(/LOG_FORMAT/);
  });

  it("treats empty values (copied from .env.example) as unset", () => {
    const env = loadEnv({ ...base, APP_ENV: "", LOG_FORMAT: "", METRICS_TOKEN: "", DIRECT_DATABASE_URL: "", SHUTDOWN_DRAIN_MS: "", CORS_ORIGINS: "" });
    expect(env).toMatchObject({ APP_ENV: "development", LOG_FORMAT: "pretty", SHUTDOWN_DRAIN_MS: 0, CORS_ORIGINS: [] });
    expect(env.METRICS_TOKEN).toBeUndefined();
    expect(env.DIRECT_DATABASE_URL).toBeUndefined();
    expect(() => loadEnv({ ...base, SESSION_SECRET: "" })).toThrow(/SESSION_SECRET/);
  });

  it("validates optional infrastructure secrets without echoing them", () => {
    expect(() => loadEnv({ ...base, METRICS_TOKEN: "short-token" })).toThrow(/METRICS_TOKEN: must be at least 32 characters/);
    try {
      loadEnv({ ...base, DIRECT_DATABASE_URL: "mysql://admin:hunter2@db" });
      expect.unreachable();
    } catch (err) {
      expect(String(err)).toMatch(/DIRECT_DATABASE_URL/);
      expect(String(err)).not.toMatch(/hunter2/);
    }
  });
});

describe("background job runner", () => {
  const make = (over: Record<string, string> = {}) => {
    const env = loadEnv({ ...base, ...over });
    return new JobsService(new MetricsService(env), env, new ErrorReportingService(env));
  };

  it("never throws: a failing run is recorded and the next success resets the streak", async () => {
    const jobs = make();
    const dbDown = Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432"), { name: "DriverAdapterError", code: "P1001" });
    await expect(jobs.run("indexer", () => Promise.reject(dbDown))).resolves.toBeUndefined();
    await jobs.run("indexer", () => Promise.reject(dbDown));
    let s = jobs.snapshot().find((j) => j.name === "indexer")!;
    expect(s).toMatchObject({ runs: 2, failures: 2, consecutiveFailures: 2, lastError: "DriverAdapterError P1001", running: false });
    // The message (hosts, SQL) is not kept in status that admins and metrics can read.
    expect(JSON.stringify(s)).not.toMatch(/10\.0\.0\.5/);

    await jobs.run("indexer", async () => {});
    s = jobs.snapshot().find((j) => j.name === "indexer")!;
    expect(s).toMatchObject({ runs: 3, failures: 2, consecutiveFailures: 0 });
    expect(s.lastSuccessAt).toBeInstanceOf(Date);
  });

  it("skips overlapping runs of the same job instead of queueing them", async () => {
    const jobs = make();
    let release!: () => void;
    let calls = 0;
    const slow = () => {
      calls++;
      return new Promise<void>((r) => (release = r));
    };
    const first = jobs.run("tx-monitor", slow);
    await jobs.run("tx-monitor", slow); // returns at once: skipped
    expect(calls).toBe(1);
    release();
    await first;
    expect(jobs.snapshot()[0]).toMatchObject({ runs: 1, running: false });
  });

  it("refuses new runs once shutdown starts and waits for the in-flight one", async () => {
    const jobs = make();
    let finished = false;
    const inFlight = jobs.run("payments", () => new Promise<void>((r) => setTimeout(() => ((finished = true), r()), 50)));
    await jobs.beforeApplicationShutdown();
    expect(finished).toBe(true);
    let ran = false;
    await jobs.run("payments", async () => void (ran = true));
    expect(ran).toBe(false);
    await inFlight;
  });

  it("exports job outcomes as metrics", async () => {
    const env = loadEnv({ ...base, METRICS_TOKEN: "m".repeat(40) });
    const metrics = new MetricsService(env);
    const jobs = new JobsService(metrics, env, new ErrorReportingService(env));
    await jobs.run("swap-bridges", () => Promise.reject(new Error("boom")));
    await jobs.run("swap-bridges", async () => {});
    const text = await metrics.registry.metrics();
    expect(text).toMatch(/payzen_job_runs_total\{job="swap-bridges",outcome="failure",env="development"\} 1/);
    expect(text).toMatch(/payzen_job_runs_total\{job="swap-bridges",outcome="success",env="development"\} 1/);
    expect(text).toMatch(/payzen_job_consecutive_failures\{job="swap-bridges",env="development"\} 0/);
  });
});
