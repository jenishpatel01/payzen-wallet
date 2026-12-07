import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Options } from "pino-http";
import type { Env } from "../config/env.js";
import { serializeError } from "./redact.js";

const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Field names whose values never belong in a log line, at the top level and one level down. */
const NEVER_LOGGED = [
  "password",
  "newPassword",
  "currentPassword",
  "token",
  "accessToken",
  "refreshToken",
  "sessionToken",
  "secret",
  "sessionSecret",
  "apiKey",
  "privateKey",
  "mnemonic",
  "seedPhrase",
  "recoveryPhrase",
  "authorization",
  "cookie",
];

/** Paths for pino's fast redaction. Request/response serializers below already drop headers. */
export const LOG_REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  ...NEVER_LOGGED,
  ...NEVER_LOGGED.map((k) => `*.${k}`),
];

/**
 * pino-http options for the API. One JSON object per line on stdout; the platform (or a log
 * shipper) collects it, and retention is set there (docs/logging.md).
 */
export function loggerOptions(env: Pick<Env, "LOG_LEVEL" | "LOG_FORMAT" | "APP_ENV" | "RELEASE">): Options {
  return {
    level: env.LOG_LEVEL,
    // Every line says which deployment and release wrote it.
    base: { service: "payzen-api", env: env.APP_ENV, ...(env.RELEASE ? { release: env.RELEASE } : {}) },
    // 5xx at error level so log-based alerting can key on it; 4xx stay info (expected client errors).
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : "info"),
    // Log shippers (Loki, Better Stack, Datadog, Render log streams) read severity and time
    // without a mapping: "level":"warn" and ISO-8601 instead of pino's numbers.
    ...(env.LOG_FORMAT === "json" ? { formatters: { level: (label: string) => ({ level: label }) }, timestamp: () => `,"time":"${new Date().toISOString()}"` } : {}),
    redact: { paths: LOG_REDACT_PATHS, censor: "[REDACTED]" },
    // Correlation id: a well-formed X-Request-Id from the caller or proxy, else a new UUID; echoed
    // back in the response and included in every log line of the request.
    genReqId: (req: IncomingMessage, res: ServerResponse) => {
      const incoming = req.headers["x-request-id"];
      const id = typeof incoming === "string" && REQUEST_ID.test(incoming) ? incoming : randomUUID();
      res.setHeader("X-Request-Id", id);
      return id;
    },
    // Never log request bodies: they can contain passwords, codes and signed payloads.
    serializers: {
      // Error messages from RPC clients contain provider URLs (and their API keys).
      err: serializeError,
      req: (req: { id: string; method: string; url: string }) => ({ id: req.id, method: req.method, url: req.url.split("?")[0] }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
    autoLogging: { ignore: (req) => (req.url ?? "").startsWith("/api/v1/health") },
    transport: env.LOG_FORMAT === "pretty" ? { target: "pino-pretty", options: { singleLine: true } } : undefined,
  };
}
