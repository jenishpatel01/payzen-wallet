# Phase reports

All work dated 2026-11-28. Nothing is committed to git yet.

## Phase 1: Architecture and audit
- **Implemented:** code-level frontend audit and feature inventory; architecture; database design; API contract; threat model.
- **Files:** `docs/audit.md`, `docs/architecture.md`, `docs/database.md`, `docs/api.md`, `docs/security.md`.
- **External facts verified:** Circle USDC addresses (testnet + mainnet) from Circle's official page; LI.FI `/v1/quote` + `/v1/status` and CoinGecko `/simple/price` parameters from their docs; Nest 12 is ESM-only; `nestjs-zod` doesn't support Nest 12 yet (so validation uses a small in-house zod pipe).
- **Blockers:** none.

## Phase 2: Foundation
- **Implemented:** NestJS 12 ESM project in `backend/`, strict TypeScript, validated env (refuses unsafe production config), Prisma 7 + `@prisma/adapter-pg`, pino logging with redaction, Swagger, helmet/CORS/body limits, error envelope, zod validation, pagination, idempotency store, audit log, health checks, Vitest.
- **Database:** isolated local cluster (`scripts/local-postgres.mjs`, port 5433) using the installed PostgreSQL 18. The existing system service and its password were not touched.
- **Dependencies:** `@nestjs/*` 12, `@nestjs/throttler` 6.8, `prisma`/`@prisma/client` 7.10.1, `pg`, `argon2`, `viem`, `@solana/kit` + program clients, `zod` 4, `helmet`, `cookie-parser`, `nestjs-pino`, `decimal.js`; dev: `vitest`, `unplugin-swc`, `supertest`, `@swc-node/register`, `typescript-eslint`.
- **Redis/BullMQ:** not added (no Redis on the machine, and not needed yet). Jobs coordinate through Postgres; see architecture.md.

## Phase 3: Core accounts
- **APIs:** `/auth/*` (11), `/users/me*` (6), `/security/sessions|devices|events*`.
- **Database:** users, profiles, settings, sessions, devices, auth_challenges, security_events, audit_logs.
- **Tests:** 18 auth integration tests; unit tests for the password policy and hashing.

## Phase 4: Wallet infrastructure
- **APIs:** `/wallets*` (10), `/networks*` (3), `/assets*` (2).
- **Database:** wallets, wallet_accounts, wallet_ownership_challenges, wallet_assets, blockchain_networks, supported_assets, asset_prices. Seed: 15 networks (7 testnets enabled, 7 mainnets disabled, Bitcoin planned), 12 USDC/native assets.
- **Tests:** wallet integration tests (validation, ownership proof, balances, soft delete); live read-only check on all 7 testnets passed.

## Phase 5: Transactions and payments
- **APIs:** `/transactions/*` (5), `/payments/*` (18), `/pay/:slug`, `/copilot/analyze`.
- **Database:** transaction_intents, transactions, transaction_events, payment_requests, payment_links, payment_recipients, recurring rules/executions, idempotency_keys.
- **Migrations:** `tx_intent_verified`, `payment_request_relations`.
- **Tests:** 27 transaction + 10 payment integration tests.
- **Fixed during testing:** viem caches `eth_blockNumber` (~4 s), which lagged confirmation counts; now read with `cacheTime: 0`.

## Phase 6: Financial features
- **APIs:** `/portfolio/*` (3), `/notifications/*` (4); market data adapter (CoinGecko).
- **Database:** portfolio_snapshots, notifications, asset_prices.
- **Honesty rules enforced:** no generated history, no P&L without cost basis, testnet assets valued as "no market value", stale and missing prices flagged.

## Phase 7: Advanced
- **APIs:** `/swaps/*` (4), `/security/approvals*` (4), `/security/apps*` (3), `/security/overview`, `/admin/*` (4).
- **Database:** swap_quotes, swap_orders, token_approvals, connected_applications.
- **Tests:** approval discovery → revoke transaction → confirmed → allowance zero → REVOKED; admin roles; LI.FI parsing and error classes (mocked HTTP).
- **Blockers:** LI.FI can't be live-verified on testnets; no threat-intelligence provider.

## Phase 8: Frontend integration
- **Implemented:** API client + types, Next rewrite proxy, auth screens + sign-out wired behind `NEXT_PUBLIC_PAYZEN_BACKEND`, new `/reset-password` screen, honest footer copy in backend mode, frontend tooling excludes `backend/`.
- **Files modified:** `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `.gitignore`, `src/components/auth/auth-screens.tsx`, `src/components/auth/auth-shell.tsx`, `src/components/app/app-shell.tsx`. **Created:** `src/lib/api/{client,auth,types}.ts`, `src/app/(auth)/reset-password/page.tsx`, `.env.example`.
- **Tests:** frontend `npm run check` ✓; browser E2E 15/15.
- **Not connected (by rule):** wallet screens, because there's no client signer yet.

## Phase 9: Testing and security
- **Results:** 100/100 backend tests, typecheck/lint/build clean, live read-only checks OK, `npm audit` reviewed (one accepted dev-tooling advisory).
- **Fixed during review:** `prisma/seed.ts` loaded `.env` on import, which put developer RPC URLs back into the test process; it now loads env only when run as a CLI. The CSRF token check was moved to authenticated routes only (public auth routes rely on the Origin check), so signing in again with a live session works.
- **Outstanding:** see [production-readiness.md](production-readiness.md).

## Infrastructure, DevOps and deployment (2026-12-05)

Requested as "Phase 4" of the product plan; unrelated to "Phase 4: Wallet infrastructure" above.

| Area | Status | Where |
| --- | --- | --- |
| Infrastructure audit | ✅ done | findings below |
| Docker (API runtime + migrate images, web image, Compose) | ✅ built and smoke-tested locally with Docker Desktop (2026-12-05): migrations + seed, readiness direct and via the web proxy, metrics auth, Postgres restart, SIGTERM drain (exit 0), non-root images. Repeated in GitHub CI, where Trivy found 0 fixable critical vulnerabilities in the API and web images | [infrastructure.md](infrastructure.md#containers) |
| Database reliability (FK indexes, direct URL for migrations, pool error logging, migration-aware readiness, safety gate, drift check) | ✅ implemented and tested locally | [database.md](database.md#backups) |
| Redis / BullMQ | ⏸ intentionally not added (no current need); triggers documented | [infrastructure.md](infrastructure.md#redis) |
| Background-job supervision | ✅ implemented and tested | [architecture.md](architecture.md#background-jobs) |
| CI/CD (PR + main checks, image release, staging, approval-gated production, rollback, nightly ops checks) | 🟡 PR checks ✅ green on GitHub (PR #1, 2026-12-05: backend 281 tests, web, mobile, dependency review, container build + scan + Compose smoke test). Release, staging and production workflows not run yet (they need a merge to `main` and hosting accounts) | [infrastructure.md](infrastructure.md#cicd) |
| Hosting recommendation and cost estimate | ✅ documented; nothing purchased or deployed | [infrastructure.md](infrastructure.md#hosting) |
| Secrets / environment management | ✅ validation and documentation; secret stores not set up (no accounts) | [environment.md](environment.md) |
| Monitoring (metrics endpoint, structured logs, alert rules, uptime) | 🟡 endpoint and logs tested; scraping, alerts, uptime monitors not set up | [operations.md](operations.md#metrics) |
| API reliability (timeouts, graceful shutdown, readiness/liveness, draining) | ✅ implemented and tested | [architecture.md](architecture.md#graceful-shutdown) |
| Blockchain infrastructure | ✅ validated existing failover/quorum/reorg handling (tests pass); added passive RPC health metrics; signing and custody untouched; mainnet off | [operations.md](operations.md#metrics) |
| Backup and disaster recovery | 🟡 tooling + local drill; hosted backups not operational | [operations.md](operations.md#backups) |
| Security hardening | ✅ container, CI and dependency hardening; review table | [operations.md](operations.md#security-hardening-review-phase-4) |

**Audit findings that were fixed**

- `npm ci` failed on any machine without `backend/.env` (`prisma.config.ts` required `DATABASE_URL` for `prisma generate`).
- The indexer's interval callback had no outer catch: a database error mid-tick was an unhandled rejection, which terminates Node.
- Shutdown disconnected Prisma (in `onModuleDestroy`) before the HTTP server drained and before job intervals stopped.
- Readiness did not notice an unmigrated database.
- Nine foreign keys on cascade-delete paths had no index (user/account deletion scanned `transactions` and `transaction_intents`).
- The runtime image had no way to run migrations (Prisma CLI is a dev dependency, pruned).
- No CI, no image scanning, no migration safety checks, no restore tooling, no metrics.
- `ws` and `cross-spawn` advisories had patched releases available (backend and web updated; mobile left for the next Expo SDK upgrade).
- Web `.env.example` lacked variables the code reads; `PAYZEN_API_ORIGIN` being build-time was undocumented.

**Remaining blockers at the time (2026-12-05):** GitHub remote and environment protection rules;
hosting and database accounts; domain and DNS; secret-store setup; storage bucket for dumps; uptime
monitor and metrics scraper; first hosted restore drill; `TRUST_PROXY` verification on staging;
`actionlint` run. Since then the remote exists, CI and Release ran on GitHub and `actionlint` passes;
see the completion report below.

## Infrastructure completion (2026-12-07)

Completes the infrastructure phase above: only work that was missing, on branch
`phase-4-completion` (not pushed). Mainnet stays off; transaction signing is untouched.

| Area | Status | Where |
| --- | --- | --- |
| Automated daily backups (encrypted, read-only role enforced, verified after upload, 35 daily / 12 monthly, alerting) | ✅ implemented, verified locally against S3-compatible storage; not enabled anywhere | [backup-and-recovery.md](backup-and-recovery.md) |
| Disaster recovery (runbook, PITR requirements, RPO/RTO, quarterly drill workflow, checklist) | ✅ documented and drill steps verified locally; **no hosted restore performed** | [backup-and-recovery.md](backup-and-recovery.md#restore) |
| Staging deploy (partial config named, manual redeploy/rollback, migrations before traffic, identity ×3, failure stage reported) | ✅ implemented, scripts verified in a Linux container; staging not configured | [deployment-setup.md](deployment-setup.md) |
| Production gate (refuses without required reviewers; SHA on main, CI green, images exist; config check) | ✅ implemented; production blocked: required reviewers unavailable for this private repository on its plan | [deployment-setup.md](deployment-setup.md#plan-constraint-on-the-production-approval-gate) |
| Monitoring (19 tested alerts incl. backup failure/freshness, dashboard, Alertmanager example, local stack, CI validation) | ✅ verified locally; no account connected | [monitoring.md](monitoring.md) |
| Sentry (optional, scrubbed, environment + release) | ✅ implemented and tested; no DSN | [monitoring.md](monitoring.md#error-tracking-sentry-optional) |
| Logging (level names, ISO time, credential-field redaction, error scrubbing fix, Alloy → Loki with retention) | ✅ verified locally | [logging.md](logging.md) |
| Shared rate limiting (Redis, atomic, per IP + per account, fail-safe) | ✅ verified with two instances and a live Redis outage | [infrastructure.md](infrastructure.md#redis) |
| Secret scanning (gitleaks full history in CI) | ✅ history clean locally | [secrets.md](secrets.md#scanning) |
| Retention cleanup (batched, indexed, idempotent, metrics; never financial/audit data) | ✅ verified on PostgreSQL; deactivated-user scrubbing ❌ | [database.md](database.md#retention) |

**Audit findings fixed:** provider URLs with API keys could reach logs through error causes; rate
limits were per process; retention jobs were documented but missing; the production workflow
could run against an unprotected (auto-created) `production` environment; deploy helper scripts
lacked the executable bit; docs still said there was no remote and CI had never run.

**Checks run (local, 2026-12-07):** backend typecheck, lint, 302 tests (with Redis), migration gate
(0 blocking, 6 index-locking warnings acceptable before launch), empty-database migrate + drift
check + seed twice; web typecheck, lint (0 errors, 1 existing warning), 19 tests, build; mobile
typecheck, lint, 40 tests; Docker images and Compose smoke; actionlint; promtool/amtool; gitleaks.
