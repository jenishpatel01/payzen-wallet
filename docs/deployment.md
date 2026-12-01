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

Frontend: `NEXT_PUBLIC_PAYZEN_BACKEND=1`, `PAYZEN_API_ORIGIN=<internal API URL>`. API: `TRUST_PROXY=<number of proxies>` (1 behind Next alone, 2 with a load balancer in front).

## Release steps

```bash
cd backend
npm ci
npm run check                     # typecheck, lint, tests (CI uses its own TEST_DATABASE_URL), build
npx prisma migrate deploy         # forward-only, run once per release before new instances take traffic
npm run db:seed                   # idempotent reference data (networks, assets)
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
