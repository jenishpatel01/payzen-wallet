import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { JobsService } from "../../src/infra/jobs.service.js";
import { ShutdownState } from "../../src/modules/health/health.module.js";
import { createTestApp, resetDb, signUp, type TestContext } from "../helpers/app.js";

const TOKEN = "metrics-token-for-tests-0123456789abcdef";

describe("metrics endpoint", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp({ envOverrides: { METRICS_TOKEN: TOKEN } });
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it("requires the bearer token", async () => {
    expect((await ctx.http.get("/api/v1/metrics")).status).toBe(401);
    expect((await ctx.http.get("/api/v1/metrics").set("Authorization", "Bearer wrong")).status).toBe(401);
    expect((await ctx.http.get("/api/v1/metrics").set("Authorization", `Bearer ${TOKEN}x`)).status).toBe(401);
  });

  it("reports HTTP timing by route pattern, database and transaction state, without secrets", async () => {
    await ctx.http.get("/api/v1/health/live");
    await ctx.http.get("/api/v1/networks/ethereum-sepolia/assets");
    await ctx.http.get("/api/v1/definitely-not-a-route");
    const res = await ctx.http.get("/api/v1/metrics").set("Authorization", `Bearer ${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/plain/);
    const text = res.text;
    // Route patterns, not raw URLs: bounded label cardinality.
    expect(text).toMatch(/payzen_http_request_duration_seconds_count\{env="test",method="GET",route="\/api\/v1\/networks\/:id\/assets",status="2xx"\} 1/);
    expect(text).toMatch(/route="unmatched",status="4xx"\} 1/);
    expect(text).not.toMatch(/ethereum-sepolia\/assets/);
    expect(text).toMatch(/payzen_db_up\{env="test"\} 1/);
    expect(text).toMatch(/payzen_db_migrations_pending\{env="test"\} 0/);
    expect(text).toMatch(/payzen_transactions_in_flight\{status="PENDING",env="test"\} \d+/);
    expect(text).toMatch(/payzen_tx_monitor_lag_seconds/);
    expect(text).toMatch(/payzen_build_info\{release="unknown"/);
    expect(text).toMatch(/payzen_process_resident_memory_bytes|payzen_nodejs_heap_size_total_bytes/);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toMatch(/postgres(ql)?:\/\//);
  });
});

describe("security metrics", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp({ envOverrides: { METRICS_TOKEN: TOKEN } });
    await resetDb(ctx.prisma, ctx.app);
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  const scrape = async () => (await ctx.http.get("/api/v1/metrics").set("Authorization", `Bearer ${TOKEN}`)).text;

  it("counts security events and refused requests by code only, never by user or address", async () => {
    const email = "metrics-user@example.com";
    await signUp(ctx, email);
    // Wrong password for a known user (stored event) and for an unknown email (no user, no event).
    await ctx.http.post("/api/v1/auth/login").send({ email, password: "Wrong-Horse-9-Battery" });
    await ctx.http.post("/api/v1/auth/login").send({ email: "nobody@example.com", password: "Wrong-Horse-9-Battery" });
    await ctx.http.post("/api/v1/auth/login").set("Origin", "https://evil.example").send({ email, password: "x" });

    const text = await scrape();
    expect(text).toMatch(/payzen_security_events_total\{type="REGISTERED",severity="INFO",env="test"\} 1/);
    expect(text).toMatch(/payzen_security_events_total\{type="LOGIN_FAILED",severity="LOW",env="test"\} 1/);
    expect(text).toMatch(/payzen_security_rejections_total\{code="INVALID_CREDENTIALS",env="test"\} 2/);
    expect(text).toMatch(/payzen_security_rejections_total\{code="CSRF_FAILED",env="test"\} 1/);
    expect(text).toMatch(/payzen_security_event_write_failures_total\{env="test"\} 0/);
    expect(text).not.toContain("example.com");
    expect(text).not.toMatch(/Wrong-Horse|user_?id=/i);
  });
});

describe("metrics endpoint without a token", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it("does not exist", async () => {
    const res = await ctx.http.get("/api/v1/metrics").set("Authorization", `Bearer ${TOKEN}`);
    expect(res.status).toBe(404);
  });
});

describe("readiness", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close().catch(() => undefined);
  });

  it("reports applied migrations, then fails while a migration is failed or mid-flight", async () => {
    const ok = await ctx.http.get("/api/v1/health/ready");
    expect(ok.status).toBe(200);
    expect(ok.body.data.checks).toEqual({ database: "ok", migrations: "ok" });

    // A row Prisma leaves when a migration failed (finished_at NULL, not rolled back).
    // Fresh app: the earlier "ok" is cached per instance for 30 s.
    const fresh = await createTestApp();
    await fresh.prisma.$executeRaw`INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, applied_steps_count) VALUES ('test-failed-migration', 'x', '99999999999999_test_failed', now(), 0)`;
    try {
      const res = await fresh.http.get("/api/v1/health/ready");
      expect(res.status).toBe(503);
      expect(res.body.data.checks).toEqual({ database: "ok", migrations: "failed" });
    } finally {
      await fresh.prisma.$executeRaw`DELETE FROM _prisma_migrations WHERE id = 'test-failed-migration'`;
      await fresh.app.close();
    }
  });

  it("reports draining once shutdown starts, while liveness stays up", async () => {
    await ctx.app.get(ShutdownState).beforeApplicationShutdown("SIGTERM");
    const res = await ctx.http.get("/api/v1/health/ready");
    expect(res.status).toBe(503);
    expect(res.body.data.status).toBe("draining");
    expect((await ctx.http.get("/api/v1/health/live")).status).toBe(200);
  });
});

describe("graceful shutdown", () => {
  it("waits for an in-flight job before the database pool closes", async () => {
    const ctx = await createTestApp();
    const jobs = ctx.app.get(JobsService);
    let jobDoneAt = 0;
    let rows: unknown;
    const run = jobs.run("shutdown-probe", async () => {
      await new Promise((r) => setTimeout(r, 300));
      rows = await ctx.prisma.$queryRaw`SELECT 1::int AS one`;
      jobDoneAt = performance.now();
    });
    await ctx.app.close();
    const closedAt = performance.now();
    await run;
    expect(rows).toEqual([{ one: 1 }]);
    expect(jobDoneAt).toBeGreaterThan(0);
    expect(jobDoneAt).toBeLessThanOrEqual(closedAt);
    expect(jobs.snapshot().find((j) => j.name === "shutdown-probe")).toMatchObject({ failures: 0, runs: 1 });
  });
});
