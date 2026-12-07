import { ThrottlerStorage } from "@nestjs/throttler";
import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MetricsService } from "../../src/infra/metrics.service.js";
import type { SharedThrottlerStorage } from "../../src/infra/rate-limit.storage.js";
import { createTestApp, resetDb, signUp, type TestContext } from "../helpers/app.js";

// Needs a disposable Redis (CI runs a service container). Never point this at a shared Redis:
// the test flushes the database it is given.
const REDIS = process.env.TEST_REDIS_URL;

/** POST /auth/forgot-password allows 5 requests per minute per client IP. */
const forgot = (ctx: TestContext) => ctx.http.post("/api/v1/auth/forgot-password").send({ email: "nobody@example.com" });

async function waitShared(ctx: TestContext) {
  const storage = ctx.app.get(ThrottlerStorage) as SharedThrottlerStorage;
  for (let i = 0; i < 50 && storage.mode !== "shared"; i++) await new Promise((r) => setTimeout(r, 100));
  expect(storage.mode).toBe("shared");
}

describe.skipIf(!REDIS)("shared rate limits (two API instances, one Redis)", () => {
  let a: TestContext;
  let b: TestContext;
  let redis: Redis;

  beforeAll(async () => {
    redis = new Redis(REDIS!);
    a = await createTestApp({ envOverrides: { REDIS_URL: REDIS, RATE_LIMIT_USER_PER_MIN: 5 } });
    b = await createTestApp({ envOverrides: { REDIS_URL: REDIS, RATE_LIMIT_USER_PER_MIN: 5 } });
    await Promise.all([waitShared(a), waitShared(b)]);
  });
  afterAll(async () => {
    await a?.app.close();
    await b?.app.close();
    await redis?.quit();
  });
  beforeEach(async () => {
    await resetDb(a.prisma, a.app);
    await redis.flushdb();
  });

  it("counts one client's requests across instances (5/min auth route: the 6th is refused)", async () => {
    const codes: number[] = [];
    for (const ctx of [a, b, a, b, a, b]) codes.push((await forgot(ctx)).status);
    expect(codes.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
    expect(codes[5]).toBe(429);
    // The block holds on both instances.
    expect((await forgot(a)).status).toBe(429);
    expect((await forgot(b)).status).toBe(429);
    expect(Number((await forgot(a)).headers["retry-after"])).toBeGreaterThan(0);
  });

  it("limits a signed-in account across instances, independently of other accounts", async () => {
    const alice = await signUp(a, "alice@example.com");
    const bob = await signUp(a, "bob@example.com");
    await redis.flushdb(); // start counting after sign-up
    // Alice's session on instance B (same database, same cookie).
    const aliceOnB = request.agent(b.app.getHttpServer());
    aliceOnB.jar = alice.agent.jar;
    const me = (agent: typeof aliceOnB) => agent.get("/api/v1/users/me");
    const codes: number[] = [];
    for (const agent of [alice.agent, aliceOnB, alice.agent, aliceOnB, alice.agent]) codes.push((await me(agent)).status);
    expect(codes).toEqual([200, 200, 200, 200, 200]);
    expect((await me(aliceOnB)).status).toBe(429);
    expect((await me(alice.agent)).status).toBe(429);
    // Another account from the same IP is unaffected (the per-IP limit is 300/min).
    expect((await me(bob.agent)).status).toBe(200);
  });

  it("reports Redis in readiness without making it a hard dependency", async () => {
    const r = await a.http.get("/api/v1/health/ready");
    expect(r.status).toBe(200);
    expect(r.body.data.checks.redis).toBe("ok");
  });
});

describe("rate limits without a reachable Redis", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    // Nothing listens on port 1: the storage never becomes ready.
    ctx = await createTestApp({ envOverrides: { REDIS_URL: "redis://127.0.0.1:1", REDIS_COMMAND_TIMEOUT_MS: 100 } });
    await resetDb(ctx.prisma, ctx.app);
  });
  afterAll(async () => ctx?.app.close());

  it("keeps serving and falls back to per-instance limits", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await forgot(ctx)).status);
    expect(codes).toEqual([202, 202, 202, 202, 202, 429]);
    const ready = await ctx.http.get("/api/v1/health/ready");
    expect(ready.status).toBe(200);
    expect(ready.body.data.checks).toMatchObject({ database: "ok", redis: "down" });
    const metrics = await ctx.app.get(MetricsService).registry.getSingleMetricAsString("payzen_rate_limit_fallback_total");
    expect(metrics).toMatch(/payzen_rate_limit_fallback_total\{[^}]*\} [1-9]/);
  });
});
