# Infrastructure

How PAYZEN is built, run locally, tested in CI, released and hosted. Companion documents:
[environment.md](environment.md) (every variable, per environment), [operations.md](operations.md)
(incident response, operations overview), [deployment.md](deployment.md) (the release procedure),
[deployment-setup.md](deployment-setup.md) (GitHub environments, staging setup, production gate),
[backup-and-recovery.md](backup-and-recovery.md), [monitoring.md](monitoring.md),
[logging.md](logging.md) and [secrets.md](secrets.md).

**Status (2026-12-07):** the repository is on GitHub (`jenishpatel01/payzen-wallet`, private).
CI has run green on GitHub for the Phase 4 pull request and on `main`, and Release published the
API and migration images to GHCR for `main` (fe575cc). Docker builds, the Compose stack and
`actionlint` run locally. **Nothing has been deployed:** no hosting account, domain, staging or
production service exists; staging was skipped by Release because it isn't configured. The Phase 4
completion work (backups, restore drill, secret scan, monitoring and logging configs, shared rate
limits, retention, Sentry) is tested locally and **has not run on GitHub yet** (see
[What was verified](#what-was-verified)).

## Architecture

```
                         Cloudflare DNS (+ proxy for the web origin, optional)
                                   │
         ┌─────────────────────────┴──────────────────────────┐
         ▼                                                    ▼
  Web: Next.js (Vercel, or the web container)         API: NestJS container(s)  ◀── Mobile app (Expo/EAS builds)
  app.example.com                                     api.example.com                EXPO_PUBLIC_API_URL
  proxies /api/v1/* ─────────────────────────────────▶ │
                                                       ├─▶ Managed PostgreSQL (PITR + daily encrypted dumps)
                                                       ├─▶ RPC providers, 2+ per network (failover, quorum)
                                                       └─▶ Resend (email), Expo push, CoinGecko, LI.FI
  Migrations: one-off "migrate" container per release (forward-only), before the new API version takes traffic.
```

- **Web → API:** the browser only talks to the web origin; Next proxies `/api/v1/*` to the API, so the
  session cookie stays first-party and HttpOnly. The API origin is compiled into the web build
  (`PAYZEN_API_ORIGIN`, see [environment.md](environment.md#web-frontend)).
- **Mobile → API:** the app calls the API hostname directly (`EXPO_PUBLIC_API_URL`, https only outside
  development), so the API needs its own public hostname either way.
- **Background jobs** run inside the API process (`JOBS_ENABLED=true`). They coordinate through
  Postgres (row locks, leases, unique constraints), so any number of API instances is safe. At larger
  scale run a separate "worker" deployment of the same image with `JOBS_ENABLED=true` and set it to
  `false` on the web-facing instances.
- **Non-custodial:** no infrastructure component ever holds private keys or recovery phrases. Signing
  happens on the user's device. Mainnet stays disabled (`ALLOW_MAINNET=false`).

## Redis

**Optional; used only for shared rate-limit counters.** Background jobs still coordinate through
Postgres (row locks, leases, unique constraints) and never need Redis.

`@nestjs/throttler` counters are per process by default, so with N API instances every limit is
effectively ×N, including the login and one-time-code limits. With `REDIS_URL` set
([`rate-limit.storage.ts`](../backend/src/infra/rate-limit.storage.ts)):

- counting is one atomic Lua script per request (sliding window in a sorted set, timestamps from
  Redis' own clock, a separate block key), shared by every instance;
- limits apply per IP (`default`, plus tighter per-route limits on auth and code endpoints) and per
  signed-in account (`user`, `RATE_LIMIT_USER_PER_MIN`, default 600/min across all routes);
- **fail-safe:** if Redis is slow (`REDIS_COMMAND_TIMEOUT_MS`, default 250 ms) or down, the request
  is counted in local memory instead (limits per instance, never unlimited and never failing the
  request), `payzen_rate_limit_fallback_total` counts it and `PayzenRateLimitFallback` alerts;
  readiness reports `redis: down` but stays ready;
- tested locally with two app instances sharing one Redis (`test/integration/rate-limit.test.ts`);
  CI's backend job now has a Redis service for it (not yet run on GitHub).

Use a managed Redis with TLS (`rediss://`) and a password, in the API's region; it holds no
personal data beyond hashed tracker keys and needs no persistence. Without `REDIS_URL` (one
instance, local development) limits are per process as before.

Queues (BullMQ) remain unadopted: add them when email/push volume needs retries off the request
path or when provider webhooks need a durable intake.

## Containers

| Image | Dockerfile target | Contents | Runs as |
| --- | --- | --- | --- |
| API | `backend/Dockerfile` → `runtime` (default) | `dist/`, production `node_modules`, migration folder names (for readiness). No npm/npx. Files root-owned, read-only to the app user. `RELEASE` (git SHA) baked in. | uid 10001 |
| Migrations | `backend/Dockerfile` → `migrate` | Full build tree with the Prisma CLI. Runs `prisma migrate deploy` then the idempotent seed, and exits. | uid 10001 |
| Web | `frontend/Dockerfile` | Next standalone server (`server.js`, static assets, `public/`). Not used on Vercel. | uid 10001 |

- Multi-stage builds; Node 26 on Debian bookworm-slim; `npm ci` from the lockfiles.
- **PostgreSQL version:** `docker-compose.yml` pins `postgres:19-bookworm`, but everything verified so far (migrations, tests in CI, backups, restore drills, load baselines) ran on **PostgreSQL 18**. A Postgres 18 data volume can't be opened by the 19 image (recreate it from a backup), and `pg_dump` must be at least the server's major version, so backup hosts need client 19 for a 19 server. Re-run the restore drill on 19 before relying on it.
- Base images are pinned by digest (`node:24-bookworm-slim@sha256:…` in both Dockerfiles,
  `postgres` and `redis` in `docker-compose.yml` and the CI services), so a rebuild uses the image
  that was scanned. Dependabot proposes new digests weekly.
- **No secrets in images.** Database URLs, session secrets and provider keys are injected at run time.
  The web image's build arguments (`NEXT_PUBLIC_*`, `PAYZEN_API_ORIGIN`) are public configuration.
- Health checks: API `GET /api/v1/health/live` (container) and `/health/ready` (load balancer);
  web `GET /`.
- `.dockerignore` keeps `.env*`, `node_modules`, local databases, tests and media renders out of the
  build context.
- Mobile is not containerised: builds go through Expo EAS (`mobile/eas.json`).
- **Size:** `@prisma/client` names the Prisma CLI as an optional peer, so `npm prune --omit=dev`
  alone kept the CLI tree (`prisma`, `@prisma/studio-core`, `@prisma/dev`, `@electric-sql/pglite`,
  `effect`, React; 311 packages) in the API image. The `prune` stage now removes `prisma` from its
  copy of `package.json` first. Measured with Docker Desktop on 2026-12-05: API image 1.09 GB → 758 MB
  (`node_modules` 600 → 343 MB), web 415 MB, migrate 1.31 GB (keeps the full tree; it never serves
  traffic). The Compose smoke test passed on the slim image.

```bash
docker build -t payzen-api ./backend
docker build -t payzen-migrate --target migrate ./backend
docker build -t payzen-web --build-arg NEXT_PUBLIC_PAYZEN_BACKEND=1 --build-arg PAYZEN_API_ORIGIN=https://api.example.com ./frontend
```

## Local development

Three ways, from lightest to most production-like. All of them keep mainnet off.

**1. Native, with the bundled Postgres cluster (what the team uses day to day)**

```bash
cd backend && npm ci
npm run db:local -- init        # isolated cluster on 127.0.0.1:5433, random password → backend/.env
npm run db:deploy && npm run db:seed
npm run dev                     # http://localhost:4000 (Swagger at /api/docs)
cd ../frontend && npm ci && npm run dev
```

Needs PostgreSQL 14+ binaries (18 recommended; `PG_BIN` if not on PATH). See
[backend/README.md](../backend/README.md).

**2. Docker Compose (whole stack from the Dockerfiles)**

```bash
cp .env.example .env            # set POSTGRES_PASSWORD and SESSION_SECRET
docker compose up --build       # web http://localhost:3000, API http://localhost:4000
docker compose logs -f api      # sign-up / login codes are printed here (EMAIL_PROVIDER=log)
docker compose down             # keep data;  `down -v` deletes the database volume
```

Services: `postgres` (18, volume `pgdata`, also creates `payzen_test`), `migrate` (runs once),
`api` (read-only root filesystem, all capabilities dropped, `no-new-privileges`), `web`. Every
port binds to 127.0.0.1. The API runs with `NODE_ENV=development` so plain-HTTP cookies and console
email codes work; never copy these settings to a shared environment.

**3. Native web against the Compose API:** run `docker compose up postgres migrate api`, then start
the web app with `PAYZEN_API_ORIGIN=http://127.0.0.1:4000`.

## CI/CD

| Workflow | Trigger | What it does | Credentials |
| --- | --- | --- | --- |
| [`ci.yml`](../.github/workflows/ci.yml) | every PR, push to main | **Backend:** typecheck, lint, (with Postgres and Redis services) migration safety gate (diffed against the PR base), `migrate deploy` on an empty Postgres 18, schema-drift check, seed twice, all tests, build, prod audit (fails on high). **Web:** typecheck, lint, tests, build, prod audit (fails on high). **Mobile:** typecheck, lint, tests, prod audit (fails on high), `expo config`, allow-list of public env in `eas.json`. **PRs:** dependency review (fails on new high). **Monitoring:** `promtool` config check and alert-rule tests, `amtool`, dashboard parse. **Containers:** build all three images, non-root check, Trivy (fixable critical fails), Compose smoke test (health through the web proxy, metrics, Postgres restart recovery, SIGTERM graceful exit). | none |
| [`release.yml`](../.github/workflows/release.yml) | CI green on a push to main | Push `payzen-api:<sha>` and `payzen-migrate:<sha>` to GHCR with SBOM and provenance. If the `staging` environment is configured: migrate staging, trigger the deploy hook, verify the exact release serves (partial configuration fails and names what's missing). Manual run: redeploy/roll back staging to any published SHA. | `GITHUB_TOKEN` (packages: write); staging secrets |
| [`deploy-production.yml`](../.github/workflows/deploy-production.yml) | manual, full SHA | Refuses to run unless `production` has required reviewers; verifies the SHA is on main, CI passed and images exist; shows bundled migrations; **waits for approval** (`production` environment); records the current release as rollback target; forward-only migrations; deploy hook; requires `payzen_build_info` = new SHA and readiness on 3 consecutive checks; smoke checks; failure summary names the stage. Rollback = rerun with the previous SHA and `run_migrations=false`. | production secrets, only after approval |
| [`backup.yml`](../.github/workflows/backup.yml) | daily 02:30 UTC, manual; off until `BACKUPS_ENABLED=true` | Encrypted dump (read-only role enforced) → S3-compatible storage → download and verify → monthly copy → retention → heartbeat/Pushgateway report ([backup-and-recovery.md](backup-and-recovery.md)) | `backups` environment |
| [`restore-drill.yml`](../.github/workflows/restore-drill.yml) | quarterly, manual | Latest (or chosen) backup restored into a throwaway Postgres in the runner; row counts, migrations, API readiness | `backups` environment |
| [`secret-scan.yml`](../.github/workflows/secret-scan.yml) | every PR, push to main | gitleaks over the full history, redacted output ([secrets.md](secrets.md#scanning)) | none |
| [`ops-checks.yml`](../.github/workflows/ops-checks.yml) | nightly, manual | Read-only live check of every configured testnet RPC (identity pin, head, balances, fees, token metadata); readiness of staging and production if their URLs are set. | optional `RPC_URLS_JSON` |

Principles: default token permission `contents: read`, widened per job only where needed; every
third-party action pinned to a commit SHA (version in a comment); no workflow deploys to production
without a human approving that run; production deploys only what CI built and tested.

### One-time GitHub setup

Step by step in [deployment-setup.md](deployment-setup.md): environments (`production`, `staging`,
`backups`), their secrets and variables, repository variables, GHCR retention. Two settings are
**not available for this private repository on its current plan**: branch protection on `main`, and
required reviewers on environments (GitHub offers deployment reviewers on private repositories only
with Enterprise). Production deploys therefore stay blocked by the workflow's own check until that is
resolved ([deployment-setup.md](deployment-setup.md#plan-constraint-on-the-production-approval-gate)).

### Migrations in the pipeline

1. **PR:** `scripts/check-migrations.mjs --base origin/main` blocks destructive SQL without a
   `-- payzen-migration-reviewed: <approver, reason>` line, edits to committed migrations, and
   back-dated new ones. CI applies all migrations to an empty database and fails on schema drift.
2. **Release:** the `migrate` image applies migrations with `prisma migrate deploy` (forward-only,
   never `migrate dev`/`reset`), then the idempotent seed. The API's readiness stays 503 while any
   migration bundled with its build is unapplied, so a new version never serves an old schema.
3. **Rollback:** application rollback only. Schema changes are additive (expand → migrate data →
   contract over separate releases), so the previous release runs on the newer schema. Data is
   restored from backups only in a declared incident ([operations.md](operations.md#restore)).

The deploy workflows run migrations from the GitHub runner, so the database must accept TLS
connections from the internet with a migration-only role. If your provider supports it, prefer the
platform's pre-deploy or one-off job (Render job, Railway pre-deploy command, Fly release command)
running the `migrate` image inside the private network, and drop `DIRECT_DATABASE_URL` from GitHub.

## Hosting

### Recommendation

| Component | Development | Staging | Production |
| --- | --- | --- | --- |
| API | local | Render Starter web service (Docker image from GHCR), 1 instance | Render, 2 instances (Starter is the floor; size from measured memory) |
| Jobs | in the API | in the API | in the API; separate worker service when load requires |
| PostgreSQL | local / Compose | Neon Free (separate project) | Managed Postgres **with point-in-time recovery** (Render Postgres paid tier or a Neon paid plan; confirm the plan's PITR window before choosing), same region as the API |
| Web | `next dev` | Render free web service (web image) | Vercel Pro, or a Render web service (web image) |
| DNS / TLS | — | Cloudflare (free) | Cloudflare (free); provider-managed certificates |
| Mobile builds | Expo Go / dev client | EAS Free (`preview` profile) | EAS Free or Starter (`production` profile) |
| Uptime | — | external monitor (free tier) | external monitor (free tier), 1-min checks if paid |
| Metrics | `/api/v1/metrics` locally | Grafana Cloud free tier (Prometheus scrape) | same |

Why these:

- **Render (API):** runs the exact image CI built (GHCR, pinned by SHA), has deploy hooks (used by
  `deploy.sh`), health-check routing, zero-downtime deploys and a managed Postgres in the same
  private network. Free web services sleep after inactivity, which would stop the transaction
  monitor, so staging uses the smallest paid instance. **Railway** and **Fly.io** are equivalent
  alternatives; only the deploy-hook call in `.github/scripts/deploy.sh` would change.
- **Neon (staging DB):** free, separate from production, branchable. For production either Neon
  (paid plan, longer restore window) or Render Postgres keeps the database next to the API. In both
  cases: separate development, staging and production databases and credentials, never shared.
- **Vercel (web):** best Next.js support (previews, edge cache). Its Hobby plan is for
  **non-commercial** use only, so production needs Pro. The web container on Render is the cheaper
  alternative and keeps the web→API hop inside one platform.
- **Cloudflare:** free DNS, DNSSEC, and optional proxy/WAF for the web origin.

### DNS, HTTPS and origins

| Record | Points to | Notes |
| --- | --- | --- |
| `app.example.com` | Vercel or the Render web service | Proxied (orange cloud) allowed |
| `api.example.com` | Render API service | **DNS only** (grey cloud) unless you set `TRUST_PROXY` to count Cloudflare too |
| `api.staging.example.com`, `app.staging.example.com` | staging services | same rules |

- TLS: certificates are issued by the platform (Render/Vercel, Let's Encrypt). With Cloudflare proxying,
  use SSL mode **Full (strict)**. HSTS is sent by the API in production (2 years, includeSubDomains,
  preload) and should be added to the web host once the domain is final.
- API settings: `APP_BASE_URL=https://app.example.com`, `CORS_ORIGINS=https://app.example.com`,
  `COOKIE_SECURE=true`. Web build: `PAYZEN_API_ORIGIN=https://api.example.com`. Mobile:
  `EXPO_PUBLIC_API_URL=https://api.example.com` (already in `eas.json`; replace the placeholder hosts).
- **`TRUST_PROXY` must equal the real number of proxies** in front of the API, or rate limiting and
  audit IPs are wrong: too low and every web user shares the proxy's IP (one rate-limit bucket);
  too high and clients can spoof `X-Forwarded-For`. Behind Render alone it is 1. With the Vercel
  proxy (or Cloudflare proxy) in front there are more hops, and how each one fills
  `X-Forwarded-For` is platform behaviour this repository can't test. **Verify on staging** by
  comparing the IP in the API's audit log with your own before going live.

### Estimated monthly cost

Prices checked 2026-12-05 from public pricing summaries ([Render][render], [Neon][neon],
[Vercel][vercel], [Expo][expo]); confirm on each vendor's pricing page before purchasing. Excludes
taxes, overages and paid RPC plans. **Nothing has been purchased.**

| Environment | Items | Approx. per month |
| --- | --- | --- |
| Development | local machine, GitHub free | $0 |
| Staging | Render Starter API ($7) · Render free web · Neon Free · Cloudflare Free · EAS Free · free uptime monitor | **≈ $7** |
| Production (minimum) | Render Starter API ×2 ($14) · Render Postgres Basic-1gb ($19) · Render Starter web ($7) or Vercel Pro ($20/seat) · Cloudflare Free · EAS Free | **≈ $40–55** |
| Production (realistic first year) | larger API instances after measuring memory, Postgres with more storage and longer PITR, EAS Starter ($19), Resend paid tier if volume needs it, paid RPC providers | **≈ $100–200** |

Render workspace plans (Hobby $0 / Pro $25) may apply on top depending on team size. RPC: free
tiers of commercial providers are enough for testnets; mainnet (after audit) needs paid plans,
sized by the indexer's per-block reads ([deployment.md](deployment.md#configuration)).

[render]: https://render-web.onrender.com/pricing
[neon]: https://www.trustradius.com/products/neon-serverless-postgres/pricing
[vercel]: https://strictthemes.com/guides/vercel-pricing/
[expo]: https://cresc.dev/expo-pricing-vs-cresc

## What was verified

| Check | Where | Result |
| --- | --- | --- |
| CI (backend, web, mobile, dependency review, containers + Compose smoke) on the Phase 4 PR and `main` | GitHub Actions | ✅ green (fe575cc) |
| Release: API and migration images pushed to GHCR with SBOM and provenance | GitHub Actions | ✅ fe575cc; staging deploy skipped (not configured) |
| `actionlint` on every workflow (with shellcheck) | local (Docker) | ✅ 0 findings |
| Backend typecheck, lint, unit + integration tests incl. shared rate limits (2 instances + Redis), retention, backup storage, logging, Sentry scrubbing | local | ✅ see [phase-reports.md](phase-reports.md) for the counts of the final run |
| Docker images build; Compose stack with Redis profile, monitoring and logging overlays | local | ✅ API serves the exact git SHA in `payzen_build_info`; readiness `redis: ok` |
| Backup job → S3-compatible storage (SeaweedFS) → fetch → restore with exact row counts → migrate status → API ready | local | ✅ ([drill log](backup-and-recovery.md#drill-log)) |
| Backup failure path → Pushgateway → `PayzenBackupFailed` firing in Prometheus and routed by Alertmanager, cleared by the next success | local | ✅ |
| `promtool test rules` (19 alerts, firing and near-miss cases), `promtool check config`, `amtool check-config`, every dashboard query executed against Prometheus | local | ✅ |
| Logs: Alloy → Loki, queryable by request id, bounded labels, test secrets absent, retention configurable | local | ✅ |
| Deploy scripts (`check-deploy-config`, `verify-release`, `deploy`, `migrate`) incl. failure paths, in a Linux container | local | ✅ |
| gitleaks over full history | local | ✅ 0 findings after allowlisting public EVM addresses |
| New workflows (Backup, Restore drill, Secret scan, Monitoring job, Redis service, manual staging deploy, production gate) | GitHub Actions | ❌ not run: branch not pushed |
| Staging/production deploys, hosted backups and restore, monitoring/alerting/log shipping of a hosted environment | external | ❌ no accounts exist |
