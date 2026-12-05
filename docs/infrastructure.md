# Infrastructure

How PAYZEN is built, run locally, tested in CI, released and hosted. Companion documents:
[environment.md](environment.md) (every variable, per environment), [operations.md](operations.md)
(monitoring, backups, disaster recovery, incident response, deployment checklist) and
[deployment.md](deployment.md) (the release procedure).

**Status (Phase 4, 2026-12-05):** everything below is implemented in the repository and tested
locally. Nothing has been deployed: no hosting account, domain, registry or GitHub remote is
connected yet. The CI/CD workflows have not run on GitHub. Docker is not installed on the
development machine, so the images are built for the first time by CI (see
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

**Not used, on purpose.** Every job is idempotent and coordinated through Postgres, and no code path
needs a cache or queue that Postgres can't provide at current scale. Adding Redis now would add a
paid dependency, a new failure mode and a new secret without adding safety. Phase 4 instead fixed the
real job-reliability gaps (an unhandled-rejection crash, shutdown ordering, failure monitoring; see
[architecture.md](architecture.md#background-jobs)).

Add Redis (with BullMQ / `@nestjs/throttler` Redis storage) when one of these becomes true:

| Trigger | What Redis gives |
| --- | --- |
| 3+ API instances, or abuse that per-instance rate limits can't contain | Shared rate-limit counters (today each instance counts separately, so limits are ×N) |
| Email or push volume large enough that delivery must leave the request path with retries | Queues with retry/backoff and a dead-letter queue |
| Webhook ingestion from providers | Durable intake queue |

The job functions are isolated service methods, so moving them onto BullMQ workers is mechanical.

## Containers

| Image | Dockerfile target | Contents | Runs as |
| --- | --- | --- | --- |
| API | `backend/Dockerfile` → `runtime` (default) | `dist/`, production `node_modules`, migration folder names (for readiness). No npm/npx. Files root-owned, read-only to the app user. `RELEASE` (git SHA) baked in. | uid 10001 |
| Migrations | `backend/Dockerfile` → `migrate` | Full build tree with the Prisma CLI. Runs `prisma migrate deploy` then the idempotent seed, and exits. | uid 10001 |
| Web | `frontend/Dockerfile` | Next standalone server (`server.js`, static assets, `public/`). Not used on Vercel. | uid 10001 |

- Multi-stage builds; Node 24 on Debian bookworm-slim; `npm ci` from the lockfiles.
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
| [`ci.yml`](../.github/workflows/ci.yml) | every PR, push to main | **Backend:** typecheck, lint, migration safety gate (diffed against the PR base), `migrate deploy` on an empty Postgres 18, schema-drift check, seed twice, all tests, build, prod audit (fails on critical). **Web:** typecheck, lint, tests, build. **Mobile:** typecheck, lint, tests, `expo config`, allow-list of public env in `eas.json`. **PRs:** dependency review (fails on new high). **Containers:** build all three images, non-root check, Trivy (fixable critical fails), Compose smoke test (health through the web proxy, metrics, Postgres restart recovery, SIGTERM graceful exit). | none |
| [`release.yml`](../.github/workflows/release.yml) | CI green on a push to main | Push `payzen-api:<sha>` and `payzen-migrate:<sha>` to GHCR with SBOM and provenance. If the `staging` environment is configured: migrate staging, trigger the deploy hook, verify the exact release serves. | `GITHUB_TOKEN` (packages: write); staging secrets |
| [`deploy-production.yml`](../.github/workflows/deploy-production.yml) | manual, full SHA | Verifies the SHA is on main, CI passed and images exist; shows bundled migrations; **waits for approval** (`production` environment); records the current release as rollback target; forward-only migrations; deploy hook; waits until `payzen_build_info` reports the new SHA; smoke checks. Rollback = rerun with the previous SHA and `run_migrations=false`. | production secrets, only after approval |
| [`ops-checks.yml`](../.github/workflows/ops-checks.yml) | nightly, manual | Read-only live check of every configured testnet RPC (identity pin, head, balances, fees, token metadata); readiness of staging and production if their URLs are set. | optional `RPC_URLS_JSON` |

Principles: default token permission `contents: read`, widened per job only where needed; every
third-party action pinned to a commit SHA (version in a comment); no workflow deploys to production
without a human approving that run; production deploys only what CI built and tested.

### One-time GitHub setup (not done yet: the repository has no remote)

1. Push the repository; protect `main` (require PR review and the CI checks `Backend`, `Web`, `Mobile`,
   `Container images and Compose smoke test`; no force pushes).
2. Settings → Environments → `production`: **required reviewers** (at least one person other than the
   author), deployment branches limited to `main`. Add secrets `DIRECT_DATABASE_URL`,
   `DEPLOY_HOOK_URL`, `METRICS_TOKEN` and variable `API_BASE_URL`.
3. Same for `staging` (reviewers optional).
4. Repository variables `STAGING_API_BASE_URL`, `PRODUCTION_API_BASE_URL` for the nightly readiness check;
   optional secret `RPC_URLS_JSON` for your own RPC provider URLs.
5. GHCR: keep the packages private; add a retention rule (e.g. keep the last 30 SHA tags) so image
   storage stays inside the free allowance.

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

| Check | Result |
| --- | --- |
| Backend typecheck, lint, 281 tests (unit + integration on Postgres 18) | ✅ local |
| Web typecheck, lint (0 errors, 1 existing warning), 19 tests, production build, standalone build | ✅ local |
| Mobile typecheck, lint, 40 tests | ✅ local |
| `npm ci` on a fresh clone without `.env` (was failing) | ✅ fixed and verified |
| API image steps without Docker: clean-context install → build → prune; pruned build served `/health/ready` (database + migrations ok), metrics with token, Swagger off, JSON logs | ✅ local simulation |
| Web standalone server: pages, static assets, `/api/v1` proxy to the API, production CSP headers | ✅ local |
| Migration gate: blocks destructive SQL, accepts reviewed marker, detects edited and back-dated migrations | ✅ local, in a scratch clone |
| Schema drift check (`prisma migrate diff --exit-code`) catches a removed index | ✅ local |
| Encrypted backup → restore into empty DB → row counts equal; wrong passphrase, tampered archive, non-empty target refused | ✅ local drill |
| Workflow YAML structure, job/step references, SHA pins, `bash -n` on every `run` block | ✅ local |
| `docker build`, `docker compose up`, Trivy scans, SIGTERM in a container | ❌ not run here (no Docker); runs in CI |
| Workflows on GitHub, staging/production deploys, real backups of a hosted database, uptime monitors | ❌ need a remote and accounts |
| `actionlint` | ❌ not run (binary download not permitted in this session); run it once locally or add it to CI |
