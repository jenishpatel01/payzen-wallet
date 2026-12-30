import { describe, expect, it } from "vitest";
import { AiUnavailableError, AnthropicAiProvider, NoAiProvider } from "../../src/modules/assistant/ai-provider.js";

/** Records requests and answers with a canned HTTP response. No network, no billing. */
function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? "{}")) });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "request-id": "req_test" } });
  }) as typeof fetch;
  return { fn, calls };
}

const message = (over: Record<string, unknown> = {}) => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "claude-opus-5-5",
  content: [{ type: "text", text: "A gas fee pays the network to include your transaction." }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 12 },
  ...over,
});

const provider = (f: typeof fetch) => new AnthropicAiProvider("sk-test-key", "claude-opus-5-5", "low", 8000, 10_000, { fetch: f, maxRetries: 0 });
const ask = { system: "You are the PAYZEN assistant.", turns: [{ role: "user" as const, content: "What is a gas fee?" }] };

describe("Anthropic provider", () => {
  it("sends the configured model, effort and refusal fallbacks, with the key only in the authorization header", async () => {
    const net = fakeFetch(200, message());
    const r = await provider(net.fn).reply(ask);
    expect(r).toEqual({ kind: "answer", text: "A gas fee pays the network to include your transaction.", model: "claude-opus-5-5", provider: "anthropic" });
    const [call] = net.calls;
    expect(call!.url).toContain("/v1/messages");
    expect(call!.body).toMatchObject({ model: "claude-opus-5-5", max_tokens: 8000, fallbacks: "default", output_config: { effort: "low" }, system: ask.system, messages: ask.turns });
    expect(call!.body).not.toHaveProperty("thinking");
    expect(call!.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(call!.headers.get("authorization")).toBe("Bearer sk-test-key");
    expect(JSON.stringify(call!.body)).not.toContain("sk-test-key");
  });

  it("reports a declined request instead of inventing an answer", async () => {
    const net = fakeFetch(200, message({ content: [], stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: null } }));
    expect(await provider(net.fn).reply(ask)).toEqual({ kind: "declined", model: "claude-opus-5-5", provider: "anthropic" });
  });

  it("treats an empty answer as a failure", async () => {
    const net = fakeFetch(200, message({ content: [] }));
    await expect(provider(net.fn).reply(ask)).rejects.toMatchObject({ reason: "PROVIDER_ERROR" });
  });

  it.each([
    [429, "RATE_LIMITED"],
    [401, "AUTH_FAILED"],
    [403, "AUTH_FAILED"],
    [500, "PROVIDER_ERROR"],
    [529, "PROVIDER_ERROR"],
  ])("maps HTTP %i to %s without leaking provider details", async (status, reason) => {
    const net = fakeFetch(status, { type: "error", error: { type: "api_error", message: "internal detail req_abc" } });
    const err = await provider(net.fn).reply(ask).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiUnavailableError);
    expect(err).toMatchObject({ reason });
    expect((err as Error).message).not.toContain("internal detail");
  });
});

describe("no provider", () => {
  it("never answers", async () => {
    const p = new NoAiProvider();
    expect(p.configured).toBe(false);
    await expect(p.reply()).rejects.toMatchObject({ reason: "NOT_CONFIGURED" });
  });
});
