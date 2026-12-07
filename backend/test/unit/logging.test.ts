import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import { pinoHttp } from "pino-http";
import { afterEach, describe, expect, it } from "vitest";
import { loggerOptions } from "../../src/common/logging.js";

/** Runs the API's real logger options through pino-http and returns the parsed JSON lines. */
function harness() {
  const lines: Record<string, unknown>[] = [];
  const sink = new Writable({
    write(chunk: Buffer, _enc, cb) {
      for (const l of chunk.toString().split("\n")) if (l.trim()) lines.push(JSON.parse(l) as Record<string, unknown>);
      cb();
    },
  });
  const http = pinoHttp(loggerOptions({ LOG_LEVEL: "info", LOG_FORMAT: "json", APP_ENV: "staging", RELEASE: "abc123" }), sink);
  return { lines, http };
}

let server: Server | undefined;
afterEach(() => server?.close());

describe("API logging", () => {
  it("writes one JSON object per request with level name, ISO time, release and correlation id, and no headers", async () => {
    const { lines, http } = harness();
    server = createServer((req, res) => {
      http(req, res);
      res.statusCode = req.url === "/boom" ? 500 : 200;
      res.end("ok");
    }).listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const res = await fetch(`${base}/api/v1/things?email=a@b.c`, {
      headers: { "X-Request-Id": "trace-1234abcd", authorization: "Bearer very-secret-token", cookie: "payzen_session=s3cret" },
    });
    expect(res.headers.get("x-request-id")).toBe("trace-1234abcd");
    const bad = await fetch(`${base}/boom`, { headers: { "X-Request-Id": "not valid!" } });
    const generated = bad.headers.get("x-request-id");
    expect(generated).toMatch(/^[0-9a-f-]{36}$/);
    await new Promise((r) => setTimeout(r, 20));

    const [ok = {}, err] = lines;
    expect(ok).toMatchObject({ level: "info", service: "payzen-api", env: "staging", release: "abc123", req: { id: "trace-1234abcd", method: "GET", url: "/api/v1/things" }, res: { statusCode: 200 } });
    expect(new Date(ok.time as string).toISOString()).toBe(ok.time);
    expect(err).toMatchObject({ level: "error", req: { id: generated }, res: { statusCode: 500 } });
    const raw = JSON.stringify(lines);
    for (const leaked of ["very-secret-token", "s3cret", "a@b.c"]) expect(raw).not.toContain(leaked);
  });

  it("redacts credential fields and scrubs provider URLs out of errors", () => {
    const { lines, http } = harness();
    const cause = new Error("HTTP request failed. URL: https://eth.example-rpc.io/v2/KEY123abc Request body: {\"method\":\"eth_call\"}");
    http.logger.error({
      password: "hunter2-password",
      user: { email: "x@example.com", privateKey: "0xdeadbeefprivate", recoveryPhrase: "abandon ability able" },
      sessionSecret: "session-secret-value",
      job: { apiKey: "provider-api-key", token: "push-token-value" },
      err: new Error("quote failed", { cause }),
    }, "provider call failed");

    const line = lines[0];
    expect(line).toMatchObject({ level: "error", password: "[REDACTED]", sessionSecret: "[REDACTED]", user: { privateKey: "[REDACTED]", recoveryPhrase: "[REDACTED]" }, job: { apiKey: "[REDACTED]", token: "[REDACTED]" } });
    const raw = JSON.stringify(line);
    for (const leaked of ["hunter2-password", "0xdeadbeefprivate", "abandon ability", "session-secret-value", "provider-api-key", "push-token-value", "KEY123abc", "eth_call"]) {
      expect(raw).not.toContain(leaked);
    }
    expect(raw).toContain("https://eth.example-rpc.io/[redacted]");
  });
});
