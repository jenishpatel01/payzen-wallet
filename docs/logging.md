# Logging

**Status (2026-12-07):** the log format, redaction and the Alloy → Loki pipeline are implemented
and were tested locally (Compose API → Alloy → Loki, queried by request id; secrets sent in a
request were absent from Loki). **No hosted log service is connected.** Retention applies only
once a log backend is chosen and configured.

## Format

The API writes one JSON object per line to stdout ([`src/common/logging.ts`](../backend/src/common/logging.ts),
pino via nestjs-pino). In development `LOG_FORMAT=pretty` prints single-line text instead;
production refuses pretty logs.

```json
{"level":"info","time":"2026-12-07T14:26:17.989Z","service":"payzen-api","env":"production","release":"<git sha>",
 "req":{"id":"7f6c…","method":"POST","url":"/api/v1/auth/login"},"res":{"statusCode":401},"responseTime":210,"msg":"request completed"}
```

| Field | Meaning |
| --- | --- |
| `level` | `trace` `debug` `info` `warn` `error` `fatal` (names, not numbers). Requests ending in 5xx log at `error`; 4xx at `info` |
| `time` | ISO-8601 UTC |
| `service`, `env`, `release` | which deployment and build wrote the line |
| `req.id` | **correlation id**: the caller's `X-Request-Id` if well-formed (8–64 of `A-Z a-z 0-9 -`), else a new UUID; echoed in the `X-Request-Id` response header and in error bodies (`error.requestId`); the unhandled-error line carries it as `requestId`, and so do Sentry events |
| `req.method`, `req.url` | URL **without** query string |
| `context` | component for non-request lines (`Jobs`, `TxMonitor`, `Retention`, `RateLimit`, …) |
| `err` | `type`, `message`, `code`, `status`, `stack`, `cause` (3 levels), all scrubbed |

`LOG_LEVEL` sets the minimum level (`info` in staging and production). Health-check requests are
not logged.

## What is never logged

- Request and response **bodies** (passwords, one-time codes, signed transactions), headers,
  cookies and query strings: the serializers keep only id, method, path and status.
- Fields named `password`, `token`, `accessToken`, `refreshToken`, `sessionToken`, `secret`,
  `sessionSecret`, `apiKey`, `privateKey`, `mnemonic`, `seedPhrase`, `recoveryPhrase`,
  `authorization`, `cookie` (top level and one level deep) are replaced with `[REDACTED]`, as a
  second line of defense if code ever logs such an object.
- Error messages and stacks pass through `scrubText`: URLs are reduced to `scheme://host/[redacted]`
  (RPC provider keys live in URL paths), bearer/basic credentials and JSON-RPC request bodies are removed.
- PAYZEN is non-custodial: private keys and recovery phrases never reach the server at all.

Tested by `test/unit/logging.test.ts` (shape, correlation id, header/body exclusion, field
redaction, URL scrubbing) and `test/unit/core.test.ts` (scrubber).

## Shipping and retention

Logs go to stdout; collection and retention belong to the platform or a shipper. Pick one:

| Option | How | Retention |
| --- | --- | --- |
| Hosting platform's log streams (Render, Railway, Fly) | the platform collects stdout; add a log stream / drain to a log service (Better Stack, Grafana Cloud Logs, Datadog) in its dashboard | the platform keeps a short window; the log service's plan sets the rest |
| Grafana Alloy → Loki or Grafana Cloud Logs | [`ops/logging/alloy.config`](../ops/logging/alloy.config) on a host where the API runs as a container | Loki: `LOKI_RETENTION_PERIOD` ([`ops/logging/loki.yml`](../ops/logging/loki.yml)); Grafana Cloud: plan |

**Target retention: 30 days** for application logs: long enough for incident reviews, short
enough to limit personal data (request paths can contain ids). Audit and security events are **not** logs: they live in
the database (`audit_logs`, `security_events`) and are never deleted by the retention job
([database.md](database.md#retention)).

Alloy labels only bounded values (`service`, `env`, `level`, `container`); `request_id` and
`release` are structured metadata, so they're searchable without one stream per request:

```logql
{service="payzen-api", env="production", level="error"}
{service="payzen-api"} | request_id="7f6c…"
```

### Local trial

```bash
docker compose -f docker-compose.yml -f ops/monitoring/docker-compose.monitoring.yml \
  -f ops/logging/docker-compose.logging.yml up -d
# Grafana http://localhost:3001 → Explore → Loki
```

### Grafana Cloud Logs

Set on the Alloy host (as secrets): `LOKI_URL` (the stack's Loki push URL), `LOKI_USERNAME`
(the Loki user id), `LOKI_PASSWORD` (an access policy token with `logs:write` only).

## Log-based alerts (optional)

Metrics already cover error rates ([monitoring.md](monitoring.md)). Useful log alerts on top:
`count_over_time({service="payzen-api", level="fatal"}[5m]) > 0` (process crashed) and a spike
of `level="error"` lines with `context="Jobs"`.
