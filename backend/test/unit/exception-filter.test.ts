import type { ArgumentsHost } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AllExceptionsFilter } from "../../src/common/exception.filter.js";

/** Runs one exception through the filter and returns the response it wrote. */
function respond(exception: unknown) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const filter = new AllExceptionsFilter({ securityRejections: { inc: vi.fn() }, serverErrors: { inc: vi.fn() } } as never, { capture: vi.fn() } as never);
  const host = { switchToHttp: () => ({ getResponse: () => ({ status }), getRequest: () => ({ id: "req", method: "POST" }) }) };
  filter.catch(exception, host as unknown as ArgumentsHost);
  return { status: (status.mock.calls[0] as unknown[])[0], body: json.mock.calls[0]![0] as { error: { code: string; message: string } } };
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
});
