import { Inject, Injectable, Logger, type OnApplicationShutdown, Optional } from "@nestjs/common";
import {
  Client,
  createStackParser,
  createTransport,
  dedupeIntegration,
  eventFromMessage,
  eventFromUnknownInput,
  linkedErrorsIntegration,
  Scope,
  type ClientOptions,
  type ErrorEvent,
  type Event,
  type EventHint,
  type ParameterizedString,
  type SeverityLevel,
  type StackLineParser,
  type Transport,
  type TransportRequest,
} from "@sentry/core";
import { ENV, type Env } from "../config/env.js";
import { redact, scrubText } from "../common/redact.js";

/** Test hook: replaces the HTTP transport. */
export const ERROR_TRANSPORT = Symbol("ERROR_TRANSPORT");

/**
 * Optional error tracking (Sentry protocol). Off unless SENTRY_DSN is set; with it unset every
 * method is a no-op and nothing leaves the process.
 *
 * Built on @sentry/core rather than @sentry/node on purpose: no auto-instrumentation, no HTTP
 * or console breadcrumbs, no request capture. An event contains only what this service puts in
 * it (the error, its causes, a stack, a few bounded tags), and `scrub` runs on every event
 * before it is sent:
 *  - no request data (bodies, cookies, headers, query strings), no user, no breadcrumbs;
 *  - exception messages, messages and stack text pass through scrubText (provider URLs and
 *    their API keys, connection strings, bearer tokens, JSON-RPC bodies);
 *  - extra data passes through redact() (password, token, code, seed, mnemonic, private...).
 * PAYZEN is non-custodial, so keys and recovery phrases never reach the server in the first place.
 */
@Injectable()
export class ErrorReportingService implements OnApplicationShutdown {
  private readonly log = new Logger("ErrorReporting");
  private readonly client: PayzenSentryClient | null = null;


  constructor(@Inject(ENV) env: Env, @Optional() @Inject(ERROR_TRANSPORT) transport?: ClientOptions["transport"]) {
    if (!env.SENTRY_DSN) return;
    const client = new PayzenSentryClient({
      dsn: env.SENTRY_DSN,
      environment: env.APP_ENV,
      release: env.RELEASE,
      maxBreadcrumbs: 0,
      sampleRate: 1,
      tracesSampleRate: 0,
      stackParser: createStackParser(nodeStackLine),
      integrations: [dedupeIntegration(), linkedErrorsIntegration({ limit: 4 })],
      transport: transport ?? fetchTransport,
      beforeSend: (event: ErrorEvent) => scrub(event),
    });
    client.init();
    this.client = client;
    this.log.log(`Error reporting on (environment ${env.APP_ENV})`);
  }

  get enabled() {
    return this.client !== null;
  }

  /**
   * Report an unexpected error. Tags must be bounded values (route pattern, error code, job
   * name), never ids, addresses or anything user-supplied.
   */
  capture(err: unknown, context: { tags?: Record<string, string>; extra?: Record<string, unknown>; level?: SeverityLevel } = {}) {
    if (!this.client) return;
    try {
      const scope = new Scope();
      if (context.tags) scope.setTags(context.tags);
      if (context.extra) scope.setExtras(context.extra);
      scope.setLevel(context.level ?? "error");
      this.client.captureException(err, { originalException: err }, scope);
    } catch {
      /* reporting must never break the caller */
    }
  }

  /** Waits for queued events (bounded) so a shutting-down instance doesn't drop them. */
  async flush(timeoutMs = 2_000) {
    if (this.client) await Promise.resolve(this.client.flush(timeoutMs)).catch(() => false);
  }

  async onApplicationShutdown() {
    await this.flush();
  }
}

class PayzenSentryClient extends Client<ClientOptions> {
  constructor(options: ClientOptions) {
    super(options);
  }
  eventFromException(exception: unknown, hint?: EventHint): PromiseLike<Event> {
    return Promise.resolve(eventFromUnknownInput(this, this._options.stackParser, exception, hint));
  }
  eventFromMessage(message: ParameterizedString, level: SeverityLevel = "info", hint?: EventHint): PromiseLike<Event> {
    return Promise.resolve(eventFromMessage(this._options.stackParser, message, level, hint, false));
  }
}

/** V8 stack lines: "at fn (file:line:col)" and "at file:line:col". */
const nodeStackLine: StackLineParser = [
  50,
  (line) => {
    const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line);
    if (!m) return undefined;
    const filename = m[2]!.replace(/^file:\/\//, "");
    return { function: m[1] ?? "?", filename, lineno: Number(m[3]), colno: Number(m[4]), in_app: !filename.includes("node_modules") && !filename.startsWith("node:") };
  },
];

function fetchTransport(options: Parameters<ClientOptions["transport"]>[0]): Transport {
  return createTransport(options, async (req: TransportRequest) => {
    const res = await fetch(options.url, { method: "POST", body: req.body as RequestInit["body"], signal: AbortSignal.timeout(5_000) });
    return {
      statusCode: res.status,
      headers: { "x-sentry-rate-limits": res.headers.get("x-sentry-rate-limits"), "retry-after": res.headers.get("retry-after") },
    };
  });
}

/** Removes everything an error event could carry beyond the error itself. Exported for tests. */
export function scrub<E extends Event>(event: E): E {
  delete event.request;
  delete event.user;
  delete event.breadcrumbs;
  delete event.server_name;
  if (event.message) event.message = scrubText(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = scrubText(ex.value);
    for (const f of ex.stacktrace?.frames ?? []) {
      delete f.vars;
      delete f.pre_context;
      delete f.context_line;
      delete f.post_context;
    }
  }
  if (event.extra) event.extra = scrubDeep(redact(event.extra)) as Record<string, unknown>;
  if (event.contexts) event.contexts = { runtime: { name: "node", version: process.version } };
  return event;
}

function scrubDeep(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return scrubText(v);
  if (depth > 5 || v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => scrubDeep(x, depth + 1));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x, depth + 1)]));
}
