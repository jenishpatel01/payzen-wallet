# Operations

Monitoring, backups, disaster recovery, incident response and the deployment checklist.
Architecture and hosting: [infrastructure.md](infrastructure.md). Configuration: [environment.md](environment.md).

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

## Logging

- **Format:** one JSON object per line (pino) with `service`, `env`, `release`, `context`, request
  id (`X-Request-Id`, accepted from the client if well-formed, otherwise generated and returned).
- **Request logs:** method, path without query string, status, response time; 5xx at `error`, others
  at `info`; health probes are not logged.
- **Never logged** (enforced in code, covered by tests): request and response bodies, cookies,
  `Authorization` and `X-CSRF-Token` headers, `Set-Cookie`, one-time codes (production), passwords,
  private keys, recovery phrases (the server never receives them), full RPC URLs (only hosts, since URLs
  often carry API keys), database URLs. Audit metadata passes through `redact()`, which masks keys
  matching `password|secret|token|otp|code|cookie|authorization|seed|mnemonic|phrase|private|signature|apikey`.
- **Shipping:** platforms (Render, Railway, Fly) capture stdout. Forward it to a log service with
  search and alerting (Grafana Cloud Loki, Better Stack; both have free tiers) and set retention
  to 30 days for application logs. Audit records live in the database (`audit_logs`).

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

### Alerts to configure

| Alert | Condition (PromQL sketch) | Severity |
| --- | --- | --- |
| API down | uptime monitor on `/health/ready` fails 2 checks in a row | page |
| Database down | `payzen_db_up == 0` for 2 min | page |
| Migration not applied | `payzen_db_migrations_pending > 0` for 10 min | page |
| Error spike | `increase(payzen_http_server_errors_total[5m]) > 10` | page |
| Latency | p95 of `payzen_http_request_duration_seconds` > 2 s for 10 min | ticket |
| Job failing | `payzen_job_consecutive_failures >= 5` | page for `tx-monitor`, ticket for others |
| Job stale | `time() - payzen_job_last_success_timestamp_seconds{job="tx-monitor"} > 300` | page |
| Confirmations stuck | `payzen_tx_monitor_lag_seconds > 600` | page |
| RPC degraded | `payzen_rpc_quorum_capable == 0` or any endpoint `state="open"` for 15 min | ticket |
| Indexer stuck | `payzen_indexer_last_run_age_seconds > 900` (when enabled) | ticket |
| Memory | resident memory > 85 % of the instance limit for 15 min | ticket |

### Uptime

Use an external monitor (UptimeRobot, Better Stack or similar; free tiers check every few minutes)
on `https://api…/api/v1/health/ready` and `https://app…/` for staging and production, alerting by
email plus a phone app. The nightly `ops-checks.yml` workflow is a second opinion, not a monitor.

### Error tracking

Unhandled errors are logged as structured `error` lines with the request id and counted in
`payzen_http_server_errors_total`; job failures are logged with the job name and counted. That is
enough to alert and investigate with a log service. A dedicated error tracker (Sentry has a free
tier) is **not wired in**: it needs an account and DSN, and its SDK must be configured to drop
request bodies, cookies and headers (`sendDefaultPii: false`, `beforeSend` scrubbing with the same
rules as `redact()`). Add it when the team wants grouped issues and release tracking.

## Backups

Two independent layers. Neither is operational until set up on the hosted database **and** a
restore from it has succeeded.

| Layer | What | Retention | Recovery point |
| --- | --- | --- | --- |
| 1. Provider point-in-time recovery | managed Postgres WAL archiving (choose a plan that includes it) | the plan's window, target ≥ 7 days | seconds to minutes |
| 2. Logical dumps | `npm run db:backup` (pg_dump `-Fc`, verified with `pg_restore --list`, sha256, AES-256-GCM encrypted) to object storage in **another provider or account** (e.g. Backblaze B2 / Cloudflare R2 bucket with versioning and object lock) | daily for 35 days, monthly for 12 months | up to 24 h |

```bash
cd backend
BACKUP_DATABASE_URL=postgresql://payzen_backup:...@host/db?sslmode=require \
BACKUP_PASSPHRASE=... npm run db:backup -- --out ./backups
# → payzen-<db>-<UTC>.dump.enc, .sha256, .json (size, tables, pg_dump version)
```

- Run it from a scheduled job that has `pg_dump` matching the server's major version (e.g. a
  platform cron job or a scheduled GitHub workflow with the PostgreSQL client installed), then upload
  the three files. Not scheduled in this repository yet: it needs the storage bucket and its credentials.
- `BACKUP_PASSPHRASE` lives in the secret manager **and** in an offline store (password manager vault
  of two people). Without it, encrypted archives are unrecoverable.
- Backups contain email addresses, public wallet addresses and transaction history, but never keys
  or recovery phrases. Treat them as confidential personal data.
- Infrastructure configuration backup: everything except secrets is in git (Dockerfiles, Compose,
  workflows, migrations, docs). Keep an export of environment variable **names** per environment and
  the secrets themselves in the password manager, so a platform account loss is recoverable.

## Restore

Always restore into a **new, empty** database; never overwrite the live one. The script refuses
anything else.

```bash
createdb payzen_restore_YYYYMMDD                       # or create it in the provider console
BACKUP_PASSPHRASE=... npm run db:restore -- \
  --file payzen-payzen-20261205T000000Z.dump.enc \
  --target-url postgresql://owner:...@host/payzen_restore_YYYYMMDD \
  [--compare-with <source URL>]                        # drills: exact row counts
DIRECT_DATABASE_URL=<restored URL> npx prisma migrate status   # must be "up to date"
```

It verifies the checksum, authenticates and decrypts the archive, restores in a single transaction
(all or nothing), checks the migration history and prints row counts. Then, in an incident:
put the API in maintenance (scale to zero or block at the edge), point `DATABASE_URL` at the
restored database, deploy, verify readiness and a few known records, reopen traffic. Keep the old
database until the incident review is closed.

For provider PITR, follow the provider's restore-to-new-database flow, then the same verification.

### Restore drills

Quarterly, and after any change to the backup process: restore the latest production dump into a
scratch database with `--compare-with` against a staging copy or a quiesced source, run
`prisma migrate status`, start an API against it with `JOBS_ENABLED=false` and check
`/health/ready`. Record date, archive, duration and result. Restore time is your real RTO input.

**Drill log**

| Date | Source | Result |
| --- | --- | --- |
| 2026-12-05 | local `payzen_dev` (development, seeded) | ✅ 34 tables / 62 rows, counts equal, migrate status clean, restore 0.5 s. Wrong passphrase, tampered archive and non-empty target all refused. **Local test only, not a production drill.** |

## Disaster recovery

Targets for the first production phase (revisit when real funds are involved):

| Objective | Target | Basis |
| --- | --- | --- |
| RPO (data loss) | ≤ 5 min | provider PITR; ≤ 24 h if only dumps survive |
| RTO (time to restore service) | ≤ 4 h | new DB from PITR or dump + redeploy of a known image |

| Scenario | Response |
| --- | --- |
| API instance crash / bad node | platform restarts it (liveness); other instances serve (readiness) |
| Bad release | rerun **Deploy production** with the previous SHA, `run_migrations=false` |
| Bad migration (data intact) | roll the app back; write a forward fix migration; never edit the applied one |
| Data corruption / accidental deletion | PITR to just before the event into a new DB; verify; switch `DATABASE_URL` |
| Database provider outage | wait if short; otherwise restore the latest dump at another provider (same Postgres major), deploy the API there |
| Hosting provider outage | run the same images on another container platform with the env-var export; repoint DNS (Cloudflare TTL 5 min on `api` and `app`) |
| RPC provider outage | the pool fails over automatically to the other configured providers; add a provider via `RPC_URLS_*` and redeploy if all are down. Transactions stay `PENDING` (never guessed) until chain data is available. |
| Leaked secret | rotate ([environment.md](environment.md#rotation)), review audit logs, invalidate sessions if `SESSION_SECRET` or the database leaked |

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
- [ ] Daily encrypted dumps scheduled to separate storage; **one restore drill from a hosted backup passed**
- [ ] GitHub: `main` protected, `production` environment with required reviewers, secrets set
- [ ] DNS + TLS: `app` and `api` hostnames, Full (strict) if Cloudflare proxies; HSTS on the web host
- [ ] `TRUST_PROXY` verified on staging (audit-log IP = your IP)
- [ ] At least two independent RPC providers per enabled network (`payzen_rpc_quorum_capable == 1`)
- [ ] Email provider domain verified (SPF, DKIM, DMARC); push credentials uploaded to Expo
- [ ] Metrics scraped, alerts above configured and tested once, uptime monitors on both hostnames
- [ ] Log shipping with 30-day retention; on-call named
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
| Secrets | validated at boot, never echoed, never in images or bundles (CI allow-list for `eas.json`), rotation documented |
| Dependencies | backend `ws` and `cross-spawn` advisories fixed in Phase 4; remaining accepted/known items in [security.md](security.md#known-findings); CI audits production deps, reviews new dependencies on PRs, scans images |
| CI/CD | `contents: read` default, SHA-pinned actions, production secrets only after human approval, deploys only CI-built images of commits on main |
| Debug settings | production refuses insecure cookies, console email and pretty logs; Swagger disabled; stack traces never returned to clients |
| Rate limiting | per instance (shared limits need Redis, see [infrastructure.md](infrastructure.md#redis)); depends on correct `TRUST_PROXY` |
