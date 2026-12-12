import Anthropic from "@anthropic-ai/sdk";

export const AI_PROVIDER = Symbol("AI_PROVIDER");

export interface AiTurn {
  role: "user" | "assistant";
  content: string;
}

export type AiReply =
  | { kind: "answer"; text: string; model: string; provider: string }
  /** The provider declined (safety classifier). Shown as such, never replaced with our own text. */
  | { kind: "declined"; model: string; provider: string };

export class AiUnavailableError extends Error {
  constructor(
    readonly reason: "NOT_CONFIGURED" | "RATE_LIMITED" | "PROVIDER_ERROR" | "AUTH_FAILED" | "TIMEOUT",
    message: string,
  ) {
    super(message);
  }
}

export interface AiProvider {
  readonly name: string;
  readonly configured: boolean;
  readonly model: string | null;
  reply(input: { system: string; turns: AiTurn[] }): Promise<AiReply>;
}

/** No provider configured: every request says so. Nothing is ever generated locally. */
export class NoAiProvider implements AiProvider {
  readonly name = "none";
  readonly configured = false;
  readonly model = null;
  reply(): Promise<AiReply> {
    return Promise.reject(new AiUnavailableError("NOT_CONFIGURED", "The PAYZEN AI assistant isn't set up on this server."));
  }
}

/**
 * Claude through the official SDK. The API key stays in the server's environment and is only
 * ever sent to Anthropic. Server-side refusal fallbacks are on ("default"), so a request a
 * safety classifier declines on the main model is retried on the fallback model inside the same
 * call; if the whole chain declines, the reply says so.
 */
export class AnthropicAiProvider implements AiProvider {
  readonly name = "anthropic";
  readonly configured = true;
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
    private readonly effort: "low" | "medium" | "high",
    private readonly maxTokens: number,
    timeoutMs: number,
    /** Tests only: a stand-in for the network. */
    opts: { fetch?: typeof fetch; maxRetries?: number } = {},
  ) {
    this.client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: opts.maxRetries ?? 1, ...(opts.fetch ? { fetch: opts.fetch } : {}) });
  }

  async reply({ system, turns }: { system: string; turns: AiTurn[] }): Promise<AiReply> {
    try {
      const res = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: this.maxTokens,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: this.effort },
        system,
        messages: turns.map((t) => ({ role: t.role, content: t.content })),
      });
      if (res.stop_reason === "refusal") return { kind: "declined", model: res.model, provider: this.name };
      const text = res.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      if (!text) throw new AiUnavailableError("PROVIDER_ERROR", "The assistant returned an empty answer. Try again.");
      return { kind: "answer", text, model: res.model, provider: this.name };
    } catch (err) {
      if (err instanceof AiUnavailableError) throw err;
      if (err instanceof Anthropic.RateLimitError) throw new AiUnavailableError("RATE_LIMITED", "The assistant is busy right now. Try again in a minute.");
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) throw new AiUnavailableError("AUTH_FAILED", "The assistant isn't available right now.");
      if (err instanceof Anthropic.APIConnectionTimeoutError) throw new AiUnavailableError("TIMEOUT", "The assistant took too long to answer. Try again.");
      if (err instanceof Anthropic.APIError) throw new AiUnavailableError("PROVIDER_ERROR", "The assistant isn't available right now. Try again later.");
      throw err;
    }
  }
}
