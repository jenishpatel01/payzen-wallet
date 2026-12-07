# Deployment

## Topology

```
Internet ──TLS──▶ CDN / load balancer ──▶ Next.js (frontend, proxies /api/v1) ──▶ PAYZEN API (2+ instances)
                                                                                  ├─▶ Managed PostgreSQL (PITR)
                                                                                  ├─▶ RPC providers (2+ per network)
                                                                                  └─▶ Email / market data / swap providers
```

Keeping the API behind the Next proxy (same origin) is the simplest secure setup. If the API gets its own hostname instead, use a sibling subdomain, set `CORS_ORIGINS` to the web origin, and keep cookies host-only (`__Host-`).

## Configuration

All variables are documented in [`backend/.env.example`](../backend/.env.example) and, per environment with secret classification, in [environment.md](environment.md). They are validated at boot. Production rules enforced by the validator: `COOKIE_SECURE=true`, a real `EMAIL_PROVIDER`, non-empty `CORS_ORIGINS`. Store secrets in the platform's secret manager (AWS Secrets Manager, GCP Secret Manager, Doppler…), never in images or the repo.

Blockchain (Phase 2):

| Variable | Purpose |
| --- | --- |
| `RPC_URLS_<NETWORK_ID>` | Comma-separated endpoints per network, e.g. `RPC_URLS_AVALANCHE_FUJI`, `RPC_URLS_TRON_NILE`. **Configure at least two independent providers per network** in any shared environment: with one, confirmations aren't cross-checked (`quorumCapable: false`). Each endpoint is pinned to its network (chain id / genesis) before use; a wrong one is disabled and logged by host. |
| `RPC_TIMEOUT_MS` | Per-attempt timeout (default 10 s) |
| `TRONGRID_API_KEY` | Optional; sent only to `*.trongrid.io` |
| `INDEXER_ENABLED` | `true` to index incoming transfers (default `false`). Runs only where `JOBS_ENABLED=true`; safe on several instances (leased cursors) |
| `INDEXER_INTERVAL_MS`, `INDEXER_MAX_BLOCKS`, `INDEXER_BACKFILL_BLOCKS`, `INDEXER_NATIVE_SCAN` | Tick interval, blocks per network per tick, first-run history window, native block-body scanning (1 RPC call per block) |
| `ALLOW_MAINNET` | Must stay `false` |

Size provider plans for the indexer: with native scanning on, each enabled EVM/TRON network costs about one call per block plus one `eth_getLogs` per tick.

Frontend: `NEXT_PUBLIC_PAYZEN_BACKEND=1`, `PAYZEN_API_ORIGIN=<internal API URL>`. API: `TRUST_PROXY=<number of proxies>` (1 behind Next alone, 2 with a load balancer in front).

## Release steps

Releases go through GitHub Actions ([infrastructure.md](infrastructure.md#cicd)):

1. **PR → main:** `CI` must pass (tests, migration safety gate, schema-drift check, image build + scan, Compose smoke test) and the PR must be reviewed.
2. **Release** (automatic after CI on main): publishes `payzen-api:<sha>` and `payzen-migrate:<sha>` to GHCR and, when configured, migrates and deploys **staging**, then verifies that exactly `<sha>` is serving.
3. **Deploy production** (manual, full SHA, approval required): verifies the SHA (on main, CI green, images exist), applies forward-only migrations with the `migrate` image, triggers the deploy hook, waits for `payzen_build_info{release="<sha>"}` and readiness, runs smoke checks.
4. **Rollback:** run **Deploy production** with the previous SHA (recorded in the run summary) and `run_migrations=false`.

The same steps by hand (e.g. before the pipeline is connected):

```bash
cd backend
npm ci
npm run check                     # typecheck, lint, tests (needs TEST_DATABASE_URL), build
npm run db:check-migrations       # blocks unreviewed destructive SQL
docker build -t payzen-api --build-arg RELEASE=$(git rev-parse HEAD) .
docker build -t payzen-migrate --target migrate .
docker run --rm -e DATABASE_URL="$DIRECT_DATABASE_URL" payzen-migrate   # migrate deploy + idempotent seed
# deploy payzen-api on the platform; it reports ready only once its migrations are applied
curl -fsS https://api.example.com/api/v1/health/ready
npm run check:live                # read-only RPC check of every configured testnet
```

Container: `backend/Dockerfile` (`runtime` and `migrate` targets) and `frontend/Dockerfile`, described in [infrastructure.md](infrastructure.md#containers). The images are built, scanned and smoke-tested by CI; they have not been built on the development machine (no Docker there).

Probes: liveness `GET /api/v1/health/live`, readiness `GET /api/v1/health/ready` (fails when Postgres is unreachable, when a migration bundled with the build is pending or failed, and while draining on shutdown). Swagger is disabled in production.

## Scaling notes

- The API is stateless apart from Postgres; run several instances.
- Background jobs are safe on every instance (row locks / unique constraints). At larger scale, give jobs their own deployment (`JOBS_ENABLED=true` there, `false` on web instances).
- With more than one instance set `REDIS_URL` so rate limits are shared ([infrastructure.md](infrastructure.md#redis)); without it each instance counts separately. Queues (BullMQ) only when job volume needs retries and dead-letter queues.
- Connection pool: `DATABASE_POOL_MAX` per instance; keep the sum under the database's connection limit (or use PgBouncer in transaction mode).

## Operations

Overview and checklists: [operations.md](operations.md). Setup guides: [deployment-setup.md](deployment-setup.md), [monitoring.md](monitoring.md), [logging.md](logging.md), [backup-and-recovery.md](backup-and-recovery.md), [secrets.md](secrets.md).

- Logs are JSON (pino) with request ids, `env` and `release`; they contain no bodies, cookies or auth headers.
- Metrics: `GET /api/v1/metrics` (Prometheus, `METRICS_TOKEN`): request latency by route, 5xx, jobs, monitor lag, transactions in flight, indexer, RPC endpoint health.
- Error tracking: structured error logs + `payzen_http_server_errors_total`; optional Sentry reporting with scrubbing when `SENTRY_DSN` is set ([monitoring.md](monitoring.md#error-tracking-sentry-optional)).
- Rotating `SESSION_SECRET` invalidates CSRF tokens and live one-time codes; sessions themselves survive (they're hashed with SHA-256, not the secret). Rotate during low traffic or add dual-key support first.
