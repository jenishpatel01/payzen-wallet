# Operations

Operations overview: health, logging, metrics, disaster recovery, incident response and the
deployment checklist. Detailed guides: [monitoring.md](monitoring.md) (setup, alerts, runbooks,
Sentry), [logging.md](logging.md), [backup-and-recovery.md](backup-and-recovery.md),
[deployment-setup.md](deployment-setup.md), [secrets.md](secrets.md). Architecture and hosting:
[infrastructure.md](infrastructure.md). Configuration: [environment.md](environment.md).

> Nothing in this document is running in a hosted environment yet. "Implemented" means the code,
> scripts and workflows exist and were tested locally; monitoring, backups and alerting become
> operational only once they are set up on real infrastructure **and** verified there.

## Health endpoints

| Endpoint | Use | Fails when |
| --- | --- | --- |
| `GET /api/v1/health/live` | container/orchestrator liveness (restart on failure) | the process can't answer |
| `GET /api/v1/health/ready` | load-balancer routing, deploy verification, uptime monitors | database unreachable · a migration bundled with this build is pending or failed · shutting down (draining) |
| `GET /api/v1/admin/system` | admins/support (authenticated) | — reports database, migrations, per-instance job status, RPC provider health per network, in-flight transactions, indexer cursors |

Responses contain states only (`ok`, `down`, `pending`), never hosts, versions or error text.
With `REDIS_URL` set, readiness also reports `redis: ok|down`; Redis being down never makes the
instance unready (rate limiting falls back to per-instance counting).

## Logging

One JSON object per line with level name, ISO time, `service`, `env`, `release` and the request id
(`X-Request-Id`); bodies, headers, cookies and query strings are never logged, credential fields are
redacted and provider URLs scrubbed from errors. Shipping (platform log streams or Alloy → Loki)
and 30-day retention: [logging.md](logging.md).

## Metrics

`GET /api/v1/metrics` in Prometheus format, enabled only when `METRICS_TOKEN` is set, with
`Authorization: Bearer <METRICS_TOKEN>`. Scrape it every 30–60 s from Grafana Cloud (free tier) or any
Prometheus. Every series carries `env`.

| Metric | Type | Meaning |
| --- | --- | --- |
| `payzen_http_request_duration_seconds{method,route,status}` | histogram | latency and request count by route **pattern** (bounded labels) |
| `payzen_http_server_errors_total{code}` | counter | 5xx responses by error code |
| `payzen_job_runs_total{job,outcome}` | counter | `success` / `failure` / `skipped_overlap` per job |
| `payzen_job_duration_seconds{job}` | histogram | run time |
| `payzen_job_last_success_timestamp_seconds{job}` | gauge | freshness |
| `payzen_job_consecutive_failures{job}` | gauge | failure streak (0 after a success) |
| `payzen_db_up`, `payzen_db_migrations_pending` | gauge | database reachability, unapplied/failed migrations |
| `payzen_transactions_in_flight{status}` | gauge | outgoing SUBMITTED / PENDING |
| `payzen_tx_monitor_lag_seconds` | gauge | age of the least recently checked in-flight transaction |
| `payzen_indexer_pending_transfers`, `payzen_indexer_cursor_failures{network}`, `payzen_indexer_last_run_age_seconds{network}` | gauge | incoming-transfer indexer health |
| `payzen_rpc_endpoint_state{network,endpoint,state}` | gauge | circuit state per RPC host (healthy/degraded/open/misconfigured) |
| `payzen_rpc_endpoint_latency_ms`, `payzen_rpc_endpoint_failures` | gauge | EWMA latency, failures since start |
| `payzen_rpc_quorum_capable{network}` | gauge | 2+ usable providers (confirmations cross-checked) |
| `payzen_build_info{release,node}` | gauge | which build serves (deploy verification) |
| `payzen_process_*`, `payzen_nodejs_*` | various | CPU, memory, event-loop lag, GC |

RPC metrics are passive (from the provider pools' own bookkeeping): scraping never sends RPC traffic.

### Alerts

19 rules with tests in [`ops/monitoring/alerts.yml`](../ops/monitoring/alerts.yml); conditions,
severities and runbooks in [monitoring.md](monitoring.md#alerts). Also exported:
`payzen_redis_up`, `payzen_rate_limit_fallback_total`, `payzen_retention_deleted_rows_total{table}`,
and (pushed by the backup job) `payzen_backup_*`.

### Uptime

Use an external monitor (UptimeRobot, Better Stack or similar; free tiers check every few minutes)
on `https://api…/api/v1/health/ready` and `https://app…/` for staging and production, alerting by
email plus a phone app. The nightly `ops-checks.yml` workflow is a second opinion, not a monitor.

### Error tracking

Optional Sentry reporting is built in and off until `SENTRY_DSN` is set; it sends no request data,
users or breadcrumbs and scrubs messages and stacks ([monitoring.md](monitoring.md#error-tracking-sentry-optional)).
Unhandled errors are also logged with the request id and counted in `payzen_http_server_errors_total`.

## Backups

Provider PITR (≥ 7 days) plus daily AES-256-GCM-encrypted dumps to S3-compatible storage at another
provider (35 daily, 12 monthly), verified after upload, alerting on failure and staleness, and a
quarterly restore drill. Setup, restore procedure, bad-migration handling and the drill log:
[backup-and-recovery.md](backup-and-recovery.md). **No hosted backup or restore has been performed.**

## Restore

See [backup-and-recovery.md](backup-and-recovery.md#restore). Always into a new, empty database.

## Disaster recovery

Targets for the first production phase (revisit when real funds are involved):

| Objective | Target | Basis |
| --- | --- | --- |
| RPO (data loss) | ≤ 5 min | provider PITR; ≤ 24 h if only dumps survive |
| RTO (time to restore service) | ≤ 4 h | new DB from PITR or dump + redeploy of a known image |

Targets, not measurements: replace them with the numbers from the first two hosted restore drills.

| Scenario | Response |
| --- | --- |
| API instance crash / bad node | platform restarts it (liveness); other instances serve (readiness) |
| Bad release | rerun **Deploy production** with the previous SHA, `run_migrations=false` |
| Bad migration | [backup-and-recovery.md](backup-and-recovery.md#bad-migration) |
| Data corruption / accidental deletion | PITR to just before the event into a new DB; verify; switch `DATABASE_URL` |
| Database provider outage | wait if short; otherwise restore the latest dump at another provider (same Postgres major), deploy the API there |
| Hosting provider outage | run the same images on another container platform with the env-var export; repoint DNS (Cloudflare TTL 5 min on `api` and `app`) |
| RPC provider outage | the pool fails over automatically to the other configured providers; add a provider via `RPC_URLS_*` and redeploy if all are down. Transactions stay `PENDING` (never guessed) until chain data is available. |
| Leaked secret | [secrets.md](secrets.md#when-a-secret-leaks) |

## Incident response

1. **Detect:** alert or report. Open an incident note (time, symptom, who is on it).
2. **Assess severity:** SEV1 = funds-affecting correctness (wrong status or balance shown, wrong
   transaction prepared), data exposure, or full outage; SEV2 = partial outage or degraded
   confirmations; SEV3 = minor.
3. **Contain:** for SEV1 correctness issues, stop the flow first: scale the API to zero or block
   `POST /api/v1/transactions/*` at the edge. A wrong answer is worse than no answer.
   Keep `ALLOW_MAINNET=false`.
4. **Fix or roll back:** prefer rollback to the previous release; restore data only for corruption.
5. **Communicate:** status message to users for SEV1/SEV2; notify affected users and authorities
   as required for personal-data breaches.
6. **Review** within a week: timeline, root cause, actions with owners. Add a test or an alert so
   it can't recur silently.

Before production: name an on-call person and a backup for each week, and put their contacts and this
procedure where both can reach them without the production systems.

## Deployment checklist

**Before the first production deploy**

- [ ] Independent security review and production-readiness items in [production-readiness.md](production-readiness.md) closed
- [ ] Separate staging and production: databases, roles ([environment.md](environment.md#database-roles-least-privilege)), secrets
- [ ] Production DB plan with point-in-time recovery, same region as the API; encrypted at rest
- [ ] Backups enabled (`BACKUPS_ENABLED`), storage with versioning/object lock at another provider; **one restore drill from a hosted backup passed** and logged
- [ ] GitHub: `production` environment with required reviewers (needs a plan or visibility that allows it, see [deployment-setup.md](deployment-setup.md#plan-constraint-on-the-production-approval-gate)), secrets set; `main` protected where the plan allows
- [ ] DNS + TLS: `app` and `api` hostnames, Full (strict) if Cloudflare proxies; HSTS on the web host
- [ ] `TRUST_PROXY` verified on staging (audit-log IP = your IP)
- [ ] At least two independent RPC providers per enabled network (`payzen_rpc_quorum_capable == 1`)
- [ ] Email provider domain verified (SPF, DKIM, DMARC); push credentials uploaded to Expo
- [ ] Metrics scraped, `alerts.yml` loaded, one alert delivered to a person, uptime monitors on both hostnames, backup heartbeat
- [ ] Log shipping with 30-day retention; `REDIS_URL` set when running 2+ instances; on-call named
- [ ] `ALLOW_MAINNET=false`

**Every release**

- [ ] CI green on the SHA (tests, migration gate, drift check, image scan, Compose smoke test)
- [ ] Deployed to staging by Release and checked there
- [ ] Migrations reviewed (destructive ones carry the reviewed marker and a verified backup)
- [ ] Run **Deploy production** with the full SHA; approver checks the summary
- [ ] Workflow confirms `payzen_build_info` = SHA and smoke checks pass
- [ ] Watch error rate, latency and job metrics for 30 minutes

## Security hardening review (Phase 4)

| Area | State |
| --- | --- |
| Containers | non-root uid 10001, app files root-owned (read-only to the app), no npm in runtime images, read-only root FS + dropped capabilities + `no-new-privileges` in Compose, ports bound to localhost, no secrets in build context or layers |
| API exposure | only `/api/v1`; Swagger off in production; metrics require a token and don't exist without one; health responses carry no internals |
| Database | separate roles per purpose (documented), TLS via `sslmode`, statement timeout 15 s, connect timeout 5 s, bounded pool |
| CORS / cookies | exact origin allow-list; `__Host-` secure cookies enforced in production; CSRF on unsafe requests |
| TLS | platform-managed certificates; HSTS (2 y, preload) from the API in production |
| Secrets | validated at boot, never echoed, never in images or bundles (CI allow-list for `eas.json`), full-history gitleaks scan on every PR, rotation and leak response documented ([secrets.md](secrets.md)) |
| Dependencies | backend `ws` and `cross-spawn` advisories fixed in Phase 4; remaining accepted/known items in [security.md](security.md#known-findings); CI audits production deps, reviews new dependencies on PRs, scans images |
| CI/CD | `contents: read` default, SHA-pinned actions, production secrets only after human approval, deploys only CI-built images of commits on main |
| Debug settings | production refuses insecure cookies, console email and pretty logs; Swagger disabled; stack traces never returned to clients |
| Rate limiting | shared across instances through Redis when `REDIS_URL` is set (atomic, per IP and per account, falls back to per-instance counting if Redis fails; [infrastructure.md](infrastructure.md#redis)); depends on correct `TRUST_PROXY` |
