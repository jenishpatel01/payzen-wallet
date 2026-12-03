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

All variables are documented in [`backend/.env.example`](../backend/.env.example) and validated at boot. Production rules enforced by the validator: `COOKIE_SECURE=true`, a real `EMAIL_PROVIDER`, non-empty `CORS_ORIGINS`. Store secrets in the platform's secret manager (AWS Secrets Manager, GCP Secret Manager, Doppler…), never in images or the repo.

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

```bash
cd backend
npm ci
npm run check                     # typecheck, lint, tests (CI uses its own TEST_DATABASE_URL), build
npx prisma migrate deploy         # forward-only, run once per release before new instances take traffic
npm run db:seed                   # idempotent reference data (networks, assets)
npm run check:live                # read-only: endpoint pins, heads, fees, verified-token metadata per testnet
node --enable-source-maps dist/main.js
```

Container: `backend/Dockerfile` (multi-stage, non-root user, healthcheck on `/health/live`). It hasn't been built yet (Docker wasn't available on the development machine), so build and scan it in CI before relying on it.

Probes: liveness `GET /api/v1/health/live`, readiness `GET /api/v1/health/ready` (fails when Postgres is unreachable). Swagger is disabled in production.

## Scaling notes

- The API is stateless apart from Postgres; run several instances.
- Background jobs are safe on every instance (row locks / unique constraints). At larger scale, give jobs their own deployment (`JOBS_ENABLED=true` there, `false` on web instances).
- Add Redis when running more than one instance and you need **shared rate limits** (`@nestjs/throttler` Redis storage), or when job volume needs retries and dead-letter queues (BullMQ).
- Connection pool: `DATABASE_POOL_MAX` per instance; keep the sum under the database's connection limit (or use PgBouncer in transaction mode).

## Operations

- Logs are JSON (pino) with request ids; ship them to your log platform. They contain no bodies, cookies or auth headers.
- Error monitoring: add Sentry (or similar) with `beforeSend` scrubbing; not wired yet.
- Metrics to add: request rate/latency by route, `transactions` by status, monitor lag (`now - min(last_checked_at)` for PENDING), RPC error rate per network, email failures.
- Backups and retention: [database.md](database.md#backups).
- Rotating `SESSION_SECRET` invalidates CSRF tokens and live one-time codes; sessions themselves survive (they're hashed with SHA-256, not the secret). Rotate during low traffic or add dual-key support first.
