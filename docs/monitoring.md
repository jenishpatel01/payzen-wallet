# Monitoring and alerting

What PAYZEN exposes, the ready-made Prometheus/Grafana configuration in
[`ops/monitoring/`](../ops/monitoring), how to connect it to Grafana Cloud or a self-hosted stack,
and what to do when each alert fires.

**Status (2026-12-07):** configuration implemented and tested locally: `promtool` rule tests for
every alert, a local Prometheus + Alertmanager + Pushgateway + Grafana stack scraping the Compose
API, and the real backup job firing and clearing `PayzenBackupFailed`. **No monitoring account is
connected; no environment is monitored yet.** Nothing in this document is active until you set it
up below.

## What the API exposes

`GET /api/v1/metrics` (Prometheus text) exists only when `METRICS_TOKEN` is set and requires
`Authorization: Bearer <METRICS_TOKEN>` (401 otherwise). Every series carries `env` (APP_ENV).
Labels are bounded: route **patterns** (never raw paths, ids or query strings), status class,
job name, network id, RPC **host** only. The metric list is in
[operations.md](operations.md#metrics).

Backup results are pushed by the backup job to a Prometheus Pushgateway (optional,
`BACKUP_PUSHGATEWAY_URL`) as `payzen_backup_*{job="payzen_backup", env}`.

## Files

| File | Purpose |
| --- | --- |
| `ops/monitoring/prometheus.yml` | scrape config: API (bearer token from a file) + Pushgateway |
| `ops/monitoring/alerts.yml` | 19 alert rules (below) |
| `ops/monitoring/tests/alerts.test.yml` | `promtool test rules`: every alert firing, and near misses not firing |
| `ops/monitoring/alertmanager.yml` | example routing (`page` / `ticket`); no receivers configured |
| `ops/monitoring/grafana/dashboards/payzen-overview.json` | dashboard (uid `payzen-overview`), data source and `env` selectable |
| `ops/monitoring/grafana/provisioning/` | data sources + dashboard provider for the local stack |
| `ops/monitoring/docker-compose.monitoring.yml` | local stack, images pinned |

CI (`ci.yml` → *Monitoring config*) runs `promtool check config`, the rule tests, `amtool
check-config` and a dashboard parse on every change.

## Option A: Grafana Cloud (managed, free tier available)

No account has been created; check the current free-tier limits before relying on them.

1. Create a stack. In **Connections → Prometheus**, note the remote-write URL; you need an agent to
   scrape the API, because Grafana Cloud does not scrape private endpoints by itself. Either:
   - **Grafana Alloy** next to the API or anywhere that can reach it, with a `prometheus.scrape`
     job equivalent to `prometheus.yml` (target `api.<domain>:443`, scheme `https`, bearer token
     file) and `prometheus.remote_write` to the stack; or
   - Grafana Cloud's hosted **Metrics Endpoint** integration (scrapes a public HTTPS URL with a
     bearer token) if it is available on your plan.
2. **Alert rules:** import `alerts.yml` as data-source-managed rules
   (`mimirtool rules load ops/monitoring/alerts.yml` with the stack's address and a token), or
   recreate them as Grafana-managed rules.
3. **Dashboard:** Dashboards → Import → upload `payzen-overview.json`, choose the Prometheus data
   source.
4. **Contact points:** email plus a phone app (Grafana OnCall / IRM, PagerDuty, Opsgenie or Slack
   with mobile notifications). Route `severity=page` to the phone, `ticket` to email/chat.
5. Send a test notification, then trigger a real alert once (e.g. stop staging's API scrape for
   3 minutes) and confirm a person received it.

## Option B: self-hosted

`docker-compose.monitoring.yml` is the reference. For a real deployment run Prometheus,
Alertmanager, Pushgateway and Grafana on a small VM or container service you operate, with:

- `prometheus.yml` target changed to the API host, `scheme: https`, the environment's
  `METRICS_TOKEN` in the token file (mounted secret, mode 0400);
- persistent volumes for Prometheus (`--storage.tsdb.retention.time`, default here 15 d) and
  Pushgateway (`--persistence.file`, so a restart doesn't lose the last backup result);
- Grafana admin password from a secret, sign-up disabled, behind TLS and SSO if possible;
- the Pushgateway **not** public: the backup job reaches it over a private network, a tunnel, or
  an authenticating reverse proxy (put credentials in `BACKUP_PUSHGATEWAY_URL` only as a secret).

### Try it locally

```bash
# .env needs METRICS_TOKEN (32+ chars) and GRAFANA_ADMIN_PASSWORD
mkdir -p ops/monitoring/secrets && printf %s "$METRICS_TOKEN" > ops/monitoring/secrets/metrics_token
docker compose -f docker-compose.yml -f ops/monitoring/docker-compose.monitoring.yml up -d --build
# Prometheus http://localhost:9090 · Alertmanager :9093 · Pushgateway :9091 · Grafana :3001
```

`ops/monitoring/secrets/` is gitignored.

## Alerts

`severity=page`: act now. `severity=ticket`: working hours.

| Alert | Condition | Severity |
| --- | --- | --- |
| PayzenApiDown | scrape of `/api/v1/metrics` failing 2 min | page |
| PayzenApiMetricsAbsent | no scrape target at all for 10 min | page |
| PayzenHigh5xxRate | > 5 % of requests 5xx **and** ≥ 10 errors in 5 min, for 5 min | page |
| PayzenHighLatency | p95 > 2 s (matched routes) for 10 min | ticket |
| PayzenDatabaseDown | `payzen_db_up == 0` 2 min | page |
| PayzenMigrationsPending | `payzen_db_migrations_pending > 0` 10 min | page |
| PayzenTxMonitorFailing | tx-monitor ≥ 5 consecutive failures | page |
| PayzenJobFailing | any other job ≥ 5 consecutive failures | ticket |
| PayzenTxMonitorStale | tx-monitor no success for 5 min (after its first success) | page |
| PayzenTxMonitorLag | in-flight transaction unchecked > 10 min | page |
| PayzenRpcEndpointOpen | an RPC endpoint's circuit open 15 min | ticket |
| PayzenRpcFailures | > 20 failed calls to one endpoint in 15 min | ticket |
| PayzenRpcNoQuorum | a network with < 2 usable providers 15 min | ticket |
| PayzenIndexerDelayed | indexer run older than 15 min | ticket |
| PayzenIndexerCursorFailing | ≥ 5 consecutive stream failures for 15 min | ticket |
| PayzenRateLimitFallback | Redis configured but unreachable (limits per instance) | ticket |
| PayzenBackupFailed | last backup run failed | page |
| PayzenBackupStale | no successful backup for 26 h | page |
| PayzenBackupNeverReported | no backup result in the Pushgateway for 26 h | ticket |

Security alerts (failed sign-in and lockout surges, session-token reuse, two-factor disabled in bulk,
CSRF refusals, signed-transaction mismatches, RPC provider disagreement, wrong-chain endpoints) are
listed with their runbooks in [security/incident-response.md](security/incident-response.md).

Not covered by metrics, set up separately:

- **Uptime from outside** (DNS, TLS, the platform's edge): an external monitor (UptimeRobot,
  Better Stack, Grafana Synthetic Monitoring) on `https://api…/api/v1/health/ready` and
  `https://app…/` for staging and production.
- **Backup dead-man's switch:** `BACKUP_HEARTBEAT_URL` (fires even if the Pushgateway or
  Prometheus is down).
- **Memory:** add a rule once the instance size is known, e.g.
  `payzen_process_resident_memory_bytes > 0.85 * <limit bytes>` for 15 min.

### Alert routing

`alertmanager.yml` routes `severity=page` to receiver `page` and everything else to `default`.
Both are empty placeholders: alerts show in the Alertmanager UI only until you add a receiver
(webhook, Slack, PagerDuty, email). Put webhook URLs and API keys in files mounted as secrets
(`url_file`, `api_key_file`), never in the committed config. An inhibit rule silences ticket alerts
while `PayzenApiDown` fires.

## Runbooks

### PayzenApiDown

1. `curl https://api…/api/v1/health/live` and `/ready`. Live fails: the platform restarts it; check
   the platform's events and logs (crash loop? OOM? bad env var: the API names it at boot).
2. Ready fails with `database: down` → [PayzenDatabaseDown](#payzendatabasedown); `migrations` not ok
   → [PayzenMigrationsPending](backup-and-recovery.md#bad-migration).
3. Health fine but scrape fails → `METRICS_TOKEN` changed on one side (401), or the scraper's network.
4. Right after a deploy → roll back ([deployment-setup.md](deployment-setup.md#production-readiness-gate-what-the-workflow-checks)).

### PayzenHigh5xxRate

1. Dashboard → "5xx errors by code" shows which error code; logs: filter `level="error"` and the
   code; each line has `req.id`. Sentry groups the same errors if configured.
2. `SERVICE_UNAVAILABLE`-like codes during an RPC or database incident: follow that runbook.
3. Started with a deploy → roll back.

### PayzenHighLatency

Dashboard → "p95 latency by route". One route: usually an upstream (RPC, market data); check
`payzen_rpc_endpoint_latency_ms`. All routes: database (connection pool, slow queries) or CPU.

### PayzenDatabaseDown

Check the provider's status page and the database's connection limits (`DATABASE_POOL_MAX` ×
instances must stay below it). The API reports not-ready, so the platform stops routing to it;
it reconnects by itself. Data loss suspected → [backup-and-recovery.md](backup-and-recovery.md#restore).

### PayzenJobFailing

Failures are logged with `context="Jobs"` and the job name; the job's own lines carry its
context (e.g. `TxMonitor`). Jobs retry on their next
interval; consecutive failures mean a persistent cause (RPC, database, a bug). tx-monitor failing
means users' transactions are not being confirmed in PAYZEN: page-worthy, though funds are safe
on chain.

### PayzenTxMonitorLag

The monitor runs but a transaction isn't being re-checked: usually every RPC provider for that
network failing. See [PayzenRpc](#payzenrpc). Status is never guessed; it updates once chain data is
available again.

### PayzenRpc

Covers PayzenRpcEndpointOpen, PayzenRpcFailures, PayzenRpcNoQuorum. The pool fails over
automatically. Check the provider's status and quota; add or replace a provider via
`RPC_URLS_<NETWORK>` and redeploy. Without quorum, confirmations are not cross-checked against a
second provider.

### PayzenIndexerDelayed

Incoming transfers on that network aren't detected. Check RPC health for the network and the
indexer's logs; `payzen_indexer_cursor_failures` shows if one stream is stuck.

### PayzenRateLimitFallback

Redis is configured but unreachable; each instance counts limits separately (limits effectively ×
instance count) until it returns. Requests are not blocked or failed by this. Check the Redis
provider. Readiness does not depend on Redis.

### PayzenSignInsRefusedBusy

Each instance runs at most `PASSWORD_HASH_CONCURRENCY` password hashes (argon2id, 64 MiB each) and
refuses a sign-in, sign-up or password confirmation with `503 SERVER_BUSY` and `Retry-After` when it
has waited `PASSWORD_HASH_MAX_WAIT_MS` for a slot (so a refused request takes about that long, instead
of hanging until the client times out). A refusal is never counted as a wrong password. Look at `payzen_password_hash_slots{state="waiting"}`: a sustained queue means more
sign-ins than the CPU can hash. Add CPU or instances; don't lower the hash cost. A short burst
(a credential-stuffing attempt, many clients reconnecting after an outage) clears by itself; check
`PayzenLoginFailureSurge` alongside. Measured capacity: [performance-baselines.md](release/performance-baselines.md).

## Error tracking (Sentry, optional)

Implemented in [`error-reporting.service.ts`](../backend/src/infra/error-reporting.service.ts),
off unless `SENTRY_DSN` is set (then a no-op: nothing leaves the process).

- Reports unhandled 5xx responses (not 503 maintenance/dependency answers) with tags `code`,
  `method`, route pattern and the request id; background jobs on their 1st and 5th consecutive failure.
- Tagged with `environment` = `APP_ENV` and `release` = git SHA.
- Built on `@sentry/core` without auto-instrumentation: no request bodies, headers, cookies, query
  strings, user data or breadcrumbs. Messages and stacks pass through the same scrubber as the logs
  (provider URLs and keys, bearer tokens, JSON-RPC bodies); extra data through `redact()`.
- One DSN per environment, stored as a platform secret. **No DSN is committed.** No Sentry account
  exists yet.

Setup: create a project (platform "Node.js"), copy its DSN into the staging service's `SENTRY_DSN`,
redeploy; the log line "Error reporting on (environment staging)" confirms it. In the project's
settings also enable server-side data scrubbing and IP-address scrubbing as a second layer.
