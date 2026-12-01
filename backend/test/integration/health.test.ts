import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp, type TestContext } from "../helpers/app.js";

describe("health", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it("liveness and readiness are public and report the database", async () => {
    expect((await ctx.http.get("/api/v1/health/live")).body.data.status).toBe("ok");
    const ready = await ctx.http.get("/api/v1/health/ready");
    expect(ready.status).toBe(200);
    expect(ready.body.data.checks.database).toBe("ok");
  });

  it("network registry states integration status honestly", async () => {
    const nets = (await ctx.http.get("/api/v1/networks")).body.data as { id: string; integrationStatus: string; transactable: boolean; isTestnet: boolean }[];
    expect(nets.filter((n) => !n.isTestnet).every((n) => n.integrationStatus === "planned" && !n.transactable)).toBe(true);
    expect(nets.find((n) => n.id === "ethereum-sepolia")).toMatchObject({ integrationStatus: "implemented", transactable: true });
    // Configured networks without an RPC URL are not usable.
    expect(nets.find((n) => n.id === "polygon-amoy")).toMatchObject({ rpcConfigured: false, readable: false });
  });

  it("rejects bodies over 64 KB and non-JSON bodies", async () => {
    const big = await ctx.http.post("/api/v1/auth/login").send({ email: "a@b.co", password: "x".repeat(70_000) });
    expect(big.status).toBe(413);
    const form = await ctx.http.post("/api/v1/auth/login").type("form").send("email=a@b.co");
    expect(form.status).toBe(415);
  });
});

describe("database outage", () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp({ envOverrides: { DATABASE_URL: "postgresql://nobody:nothing@127.0.0.1:1/none" } });
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it("readiness fails and data endpoints return 503 without leaking driver details", async () => {
    const ready = await ctx.http.get("/api/v1/health/ready");
    expect(ready.status).toBe(503);
    expect(ready.body.data.checks.database).toBe("down");
    expect((await ctx.http.get("/api/v1/health/live")).status).toBe(200);
    const res = await ctx.http.get("/api/v1/networks");
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(JSON.stringify(res.body)).not.toMatch(/127\.0\.0\.1|nobody|ECONNREFUSED/);
  });
});
