import type { ArgumentsHost } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AllExceptionsFilter } from "../../src/common/exception.filter.js";
import { busy } from "../../src/common/errors.js";

/** Runs one exception through the filter and returns the response it wrote. */
function respond(exception: unknown) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const headers: Record<string, string> = {};
  const capture = vi.fn();
  const filter = new AllExceptionsFilter({ securityRejections: { inc: vi.fn() }, serverErrors: { inc: vi.fn() } } as never, { capture } as never);
  const res = { status, setHeader: (k: string, v: string) => (headers[k] = v) };
  const host = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ id: "req", method: "POST" }) }) };
  filter.catch(exception, host as unknown as ArgumentsHost);
  return { status: (status.mock.calls[0] as unknown[])[0], body: json.mock.calls[0]![0] as { error: { code: string; message: string } }, headers, reported: capture.mock.calls.length };
}

describe("exception filter", () => {
  it("answers a body-parser error as a client error", () => {
    const res = respond(Object.assign(new Error("request entity too large"), { status: 413, type: "entity.too.large" }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("doesn't blame the client when an upstream error happens to carry a 4xx status", () => {
    const res = respond(Object.assign(new Error("provider rate limit"), { status: 429 }));
    expect(res.status).toBe(500);
    expect(res.body.error).toMatchObject({ code: "INTERNAL", message: "Something went wrong" });
  });

  it("answers a pool that can't get a database connection as a temporary outage, not a bug", () => {
    for (const err of [new Error("timeout exceeded when trying to connect"), new Error("Connection terminated due to connection timeout", { cause: new Error("Connection terminated unexpectedly") })]) {
      const res = respond(err);
      expect(res.status).toBe(503);
      expect(res.body.error).toMatchObject({ code: "DATABASE_UNAVAILABLE", message: "The service is temporarily unavailable" });
      expect(res.reported).toBe(0);
    }
  });

  it("tells a client when to retry after a busy refusal", () => {
    const res = respond(busy("PAYZEN is busy right now. Please try again in a few seconds.", 5));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("SERVER_BUSY");
    expect(res.headers["Retry-After"]).toBe("5");
    expect(res.reported).toBe(0);
  });
});
