import { Logger } from "@nestjs/common";
import { RpcUnavailableError } from "../chain.types.js";

/**
 * RPC provider pool: one per network, shared by every request to that network.
 *
 * - Endpoints are ordered by health, then measured latency (EWMA).
 * - Each attempt has a hard timeout. Retryable failures (transport errors,
 *   429/5xx, provider rate limits) move to the next endpoint after an
 *   exponential backoff with jitter. Answers (including JSON-RPC errors such as
 *   "execution reverted") are returned or thrown as is, never retried.
 * - Circuit breaker: after `failureThreshold` consecutive failures an endpoint
 *   is skipped for `openMs`, then given one trial request (half-open).
 * - Identity pinning: before first use, each endpoint must prove it serves the
 *   expected network (EVM chain id, Solana/TRON genesis). A mismatch disables
 *   that endpoint for the life of the process.
 * - Concurrency limit per network, so a burst can't exhaust provider quotas.
 * - Quorum reads ask several endpoints and refuse to answer when they disagree.
 *
 * Only the endpoint host is ever logged or exposed: RPC URLs often carry API keys.
 */

export class EndpointIdentityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EndpointIdentityError";
  }
}

/** Providers answered differently to a security-sensitive read. */
export class InconsistentRpcError extends Error {
  constructor(
    readonly networkId: string,
    readonly answers: Record<string, string>,
  ) {
    super(`RPC providers disagree for ${networkId}`);
    this.name = "InconsistentRpcError";
  }
}

export class RpcTimeoutError extends Error {
  constructor(ms: number) {
    super(`RPC request timed out after ${ms} ms`);
    this.name = "TimeoutError";
  }
}

export interface PoolOptions<T> {
  timeoutMs: number;
  /** Total attempts across endpoints for one request (default: min(4, 2 × endpoints)) */
  maxAttempts?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  failureThreshold?: number;
  openMs?: number;
  maxConcurrent?: number;
  /** True when the error means "this provider failed", not "this is the answer". */
  isRetryable: (err: unknown) => boolean;
  /** Throws EndpointIdentityError when the endpoint serves another network. */
  verifyIdentity?: (client: T, signal: AbortSignal) => Promise<void>;
  /** Test hooks */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
}

export type EndpointHealthState = "healthy" | "degraded" | "open" | "misconfigured";

export interface EndpointStats {
  endpoint: string;
  state: EndpointHealthState;
  latencyMs: number | null;
  consecutiveFailures: number;
  successes: number;
  failures: number;
  lastError: string | null;
}

interface EndpointState<T> {
  label: string;
  client: T;
  index: number;
  consecutiveFailures: number;
  openUntil: number;
  latency: number | null;
  successes: number;
  failures: number;
  lastError: string | null;
  identity: "unknown" | "ok" | "mismatch";
}

/** Host only, so keys in paths or query strings never reach logs or API responses. */
export function endpointLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid-url";
  }
}

const EWMA = 0.3;

export class ProviderPool<T> {
  private readonly log = new Logger("RpcPool");
  private readonly endpoints: EndpointState<T>[];
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly random: () => number;
  private inFlight = 0;
  private disagreementCount = 0;
  private readonly waiters: (() => void)[] = [];

  constructor(
    readonly networkId: string,
    endpoints: { label: string; client: T }[],
    private readonly opts: PoolOptions<T>,
  ) {
    if (!endpoints.length) throw new RpcUnavailableError(networkId, new Error("No RPC URL configured"));
    this.endpoints = endpoints.map((e, index) => ({ ...e, index, consecutiveFailures: 0, openUntil: 0, latency: null, successes: 0, failures: 0, lastError: null, identity: opts.verifyIdentity ? "unknown" : "ok" }));
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
  }

  /** Quorum reads where endpoints returned different answers, since process start. */
  get disagreements() {
    return this.disagreementCount;
  }

  get size() {
    return this.endpoints.filter((e) => e.identity !== "mismatch").length;
  }

  /** Healthy endpoints first (fastest first, config order breaking ties), then half-open ones due a trial. */
  private candidates(): EndpointState<T>[] {
    const t = this.now();
    const usable = this.endpoints.filter((e) => e.identity !== "mismatch");
    const closed = usable.filter((e) => e.consecutiveFailures < this.threshold);
    const halfOpen = usable.filter((e) => e.consecutiveFailures >= this.threshold && e.openUntil <= t);
    const byLatency = (a: EndpointState<T>, b: EndpointState<T>) => (a.latency ?? Number.MAX_SAFE_INTEGER) - (b.latency ?? Number.MAX_SAFE_INTEGER) || a.index - b.index;
    return [...closed.sort(byLatency), ...halfOpen.sort((a, b) => a.index - b.index)];
  }

  private get threshold() {
    return this.opts.failureThreshold ?? 3;
  }

  private backoff(attempt: number) {
    const base = this.opts.baseBackoffMs ?? 150;
    const cap = this.opts.maxBackoffMs ?? 2000;
    const exp = Math.min(cap, base * 2 ** (attempt - 1));
    return Math.round(exp / 2 + (this.random() * exp) / 2); // "equal jitter"
  }

  private async acquire() {
    const max = this.opts.maxConcurrent ?? 16;
    if (this.inFlight < max) {
      this.inFlight++;
      return;
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.inFlight++;
  }

  private release() {
    this.inFlight--;
    this.waiters.shift()?.();
  }

  private async attempt<R>(e: EndpointState<T>, fn: (client: T, signal: AbortSignal) => Promise<R>): Promise<R> {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        ctrl.abort();
        reject(new RpcTimeoutError(this.opts.timeoutMs));
      }, this.opts.timeoutMs);
    });
    try {
      if (e.identity === "unknown" && this.opts.verifyIdentity) {
        await Promise.race([this.opts.verifyIdentity(e.client, ctrl.signal), timeout]);
        e.identity = "ok";
      }
      const started = this.now();
      const result = await Promise.race([fn(e.client, ctrl.signal), timeout]);
      this.success(e, this.now() - started);
      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  private success(e: EndpointState<T>, ms: number) {
    if (e.consecutiveFailures >= this.threshold) this.log.log(`${this.networkId}: ${e.label} recovered`);
    e.consecutiveFailures = 0;
    e.successes++;
    e.latency = e.latency === null ? ms : Math.round(e.latency * (1 - EWMA) + ms * EWMA);
  }

  private failure(e: EndpointState<T>, err: unknown) {
    e.consecutiveFailures++;
    e.failures++;
    e.lastError = errorName(err);
    if (e.consecutiveFailures >= this.threshold) {
      e.openUntil = this.now() + (this.opts.openMs ?? 30_000);
      if (e.consecutiveFailures === this.threshold) this.log.warn(`${this.networkId}: ${e.label} circuit opened after ${e.consecutiveFailures} failures (${e.lastError})`);
    }
  }

  private mismatch(e: EndpointState<T>, err: EndpointIdentityError) {
    e.identity = "mismatch";
    e.lastError = err.message;
    this.log.error(`${this.networkId}: ${e.label} disabled: ${err.message}`);
  }

  /**
   * Runs `fn` against the best endpoint, failing over on retryable errors.
   * `failoverOnly` (broadcasts): at most one attempt per endpoint, no repeats on
   * the same endpoint. Sending the same signed bytes elsewhere is safe because
   * the network identifies the transaction by its hash.
   */
  async run<R>(fn: (client: T, signal: AbortSignal) => Promise<R>, options: { failoverOnly?: boolean } = {}): Promise<R> {
    await this.acquire();
    try {
      const list = this.candidates();
      if (!list.length) throw new RpcUnavailableError(this.networkId, new Error("Every RPC endpoint is unhealthy or misconfigured"));
      const max = options.failoverOnly ? list.length : (this.opts.maxAttempts ?? Math.min(4, list.length * 2));
      let last: unknown;
      for (let i = 0; i < max; i++) {
        const e = list[i % list.length]!;
        if (e.identity === "mismatch") continue;
        if (i > 0) await this.sleep(this.backoff(i));
        try {
          return await this.attempt(e, fn);
        } catch (err) {
          if (err instanceof EndpointIdentityError) {
            this.mismatch(e, err);
            last = err;
            continue;
          }
          if (!(err instanceof RpcTimeoutError) && !this.opts.isRetryable(err)) {
            // The provider answered; the answer is an error (e.g. a revert). Not a provider failure.
            this.success(e, 0);
            throw err;
          }
          this.failure(e, err);
          last = err;
        }
      }
      throw new RpcUnavailableError(this.networkId, last);
    } finally {
      this.release();
    }
  }

  /**
   * Asks every usable endpoint (in parallel) and returns the answer at least
   * `min` of them agree on. With a single endpoint configured there is nothing
   * to compare: the result says `quorum: false` so callers can report it.
   * Throws InconsistentRpcError when endpoints disagree and no answer reaches `min`.
   */
  async quorum<R>(fn: (client: T, signal: AbortSignal) => Promise<R>, keyOf: (r: R) => string, min = 2): Promise<{ value: R; agreeing: number; consulted: number; quorum: boolean }> {
    const list = this.candidates();
    if (list.length < 2) return { value: await this.run(fn), agreeing: 1, consulted: 1, quorum: false };
    const settled = await Promise.allSettled(
      list.map(async (e) => {
        try {
          return { e, value: await this.attempt(e, fn) };
        } catch (err) {
          if (err instanceof EndpointIdentityError) this.mismatch(e, err);
          else if (err instanceof RpcTimeoutError || this.opts.isRetryable(err)) this.failure(e, err);
          throw err;
        }
      }),
    );
    const answers = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
    const groups = new Map<string, { value: R; count: number }>();
    for (const a of answers) {
      const k = keyOf(a.value);
      const g = groups.get(k);
      if (g) g.count++;
      else groups.set(k, { value: a.value, count: 1 });
    }
    const best = [...groups.values()].sort((a, b) => b.count - a.count)[0];
    const need = Math.min(min, list.length);
    if (best && best.count >= need) return { value: best.value, agreeing: best.count, consulted: answers.length, quorum: true };
    if (groups.size > 1) {
      const detail = Object.fromEntries(answers.map((a) => [a.e.label, keyOf(a.value)]));
      this.disagreementCount++;
      this.log.warn(`${this.networkId}: providers disagree ${JSON.stringify(detail)}`);
      throw new InconsistentRpcError(this.networkId, detail);
    }
    throw new RpcUnavailableError(this.networkId, new Error(`Only ${answers.length} of ${list.length} providers answered`));
  }

  stats(): EndpointStats[] {
    const t = this.now();
    return this.endpoints.map((e) => ({
      endpoint: e.label,
      state:
        e.identity === "mismatch"
          ? "misconfigured"
          : e.consecutiveFailures >= this.threshold
            ? e.openUntil > t
              ? "open"
              : "degraded"
            : e.consecutiveFailures > 0
              ? "degraded"
              : "healthy",
      latencyMs: e.latency,
      consecutiveFailures: e.consecutiveFailures,
      successes: e.successes,
      failures: e.failures,
      lastError: e.lastError,
    }));
  }
}

function errorName(err: unknown) {
  const e = err as { name?: string; status?: number; code?: string | number };
  return [e?.name ?? "Error", e?.status ?? e?.code].filter((x) => x !== undefined).join(" ");
}
