import { createTransport, parseEnvelope, type ClientOptions } from "@sentry/core";
import { HttpRequestError } from "viem";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";
import { ErrorReportingService } from "../../src/infra/error-reporting.service.js";

const base = { DATABASE_URL: "postgresql://u:p@localhost/db", SESSION_SECRET: "s".repeat(48) };
const DSN = "https://publickey@o0.ingest.sentry.invalid/1";

function capturingTransport() {
  const sent: string[] = [];
  const transport: ClientOptions["transport"] = (opts) =>
    createTransport(opts, async (req) => {
      sent.push(typeof req.body === "string" ? req.body : new TextDecoder().decode(req.body));
      return { statusCode: 200 };
    });
  return { sent, transport };
}

describe("error reporting", () => {
  it("is off without SENTRY_DSN and never sends", async () => {
    const { sent, transport } = capturingTransport();
    const r = new ErrorReportingService(loadEnv(base), transport);
    expect(r.enabled).toBe(false);
    r.capture(new Error("boom"));
    await r.flush();
    expect(sent).toHaveLength(0);
  });

  it("rejects a non-https DSN at boot", () => {
    expect(() => loadEnv({ ...base, SENTRY_DSN: "http://key@sentry.example/1" })).toThrow(/SENTRY_DSN/);
  });

  it("sends environment, release and bounded tags, and nothing sensitive", async () => {
    const { sent, transport } = capturingTransport();
    const env = loadEnv({ ...base, SENTRY_DSN: DSN, APP_ENV: "staging", NODE_ENV: "production", RELEASE: "abc123", EMAIL_PROVIDER: "resend", EMAIL_PROVIDER_KEY: "k", CORS_ORIGINS: "https://app.example" });
    const r = new ErrorReportingService(env, transport);
    expect(r.enabled).toBe(true);

    const rpc = new HttpRequestError({ url: "https://rpc.example/v2/SECRETKEY?apikey=QSECRET", body: { method: "eth_sendRawTransaction", params: ["0xf86c...signed"] }, status: 500 });
    const err = new Error("RPC unavailable for ethereum-sepolia", { cause: rpc });
    r.capture(err, { tags: { job: "tx-monitor" }, extra: { password: "hunter2", sessionToken: "t0k", seedPhrase: "word word", note: "db postgresql://app:pw@db.internal/payzen" } });
    await r.flush();

    expect(sent).toHaveLength(1);
    const raw = sent[0]!;
    for (const secret of ["SECRETKEY", "QSECRET", "hunter2", "t0k", "word word", ":pw@", "0xf86c"]) expect(raw).not.toContain(secret);
    const [, items] = parseEnvelope(raw);
    const event = items.find(([h]) => h.type === "event")![1] as {
      environment: string;
      request?: unknown;
      user?: unknown;
      breadcrumbs?: unknown;
      extra: Record<string, unknown>;
      exception: { values: { type: string; value: string }[] };
    };
    expect(event).toMatchObject({ environment: "staging", release: "abc123", tags: { job: "tx-monitor" }, level: "error" });
    expect(event.request).toBeUndefined();
    expect(event.user).toBeUndefined();
    expect(event.breadcrumbs).toBeUndefined();
    expect(event.extra).toMatchObject({ password: "[REDACTED]", sessionToken: "[REDACTED]", seedPhrase: "[REDACTED]", note: "db postgresql://db.internal/[redacted]" });
    // The cause chain is kept (linked errors), with the provider URL cut to its host.
    const values = event.exception.values;
    expect(values.map((v) => v.type)).toEqual(["HttpRequestError", "Error"]);
    expect(values[0]!.value).toContain("https://rpc.example/[redacted]");
  });
});
