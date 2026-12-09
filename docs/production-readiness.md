# Production readiness checklist

Status legend: ✅ done · 🟡 partial · ❌ not done. **PAYZEN is not ready to handle real customer funds.** It is a working testnet backend with the foundations in place.

For the controlled testnet beta, see [release/beta-readiness.md](release/beta-readiness.md).

## Must be true before any real funds or mainnet

| # | Item | Status |
| --- | --- | --- |
| 1 | Independent security review + penetration test (backend and frontend) | ❌ |
| 2 | Real client signer implemented and reviewed (embedded wallet, hardware, WalletConnect) | 🟡 embedded web wallet implemented (encrypted vault, on-device signing, see [wallet-connection.md](wallet-connection.md)); not yet independently reviewed; WalletConnect and hardware wallets not built |
| 3 | At least one real testnet transfer per network, prepared → signed → broadcast → confirmed, through PAYZEN | 🟡 native transfers on 3 testnets, locally ([testing.md](testing.md#live-testnet-transfers-2026-12-08)); the other 6 and all token transfers ❌ |
| 4 | Multi-provider RPC with quorum checks for confirmations and balances on mainnet | 🟡 provider pool with failover, circuit breakers, identity pinning and quorum for receipts, TRON tx info and block hashes; needs 2+ configured providers per network; balances are single-provider reads |
| 5 | Legal and compliance review (licensing, KYC/AML scope, terms, privacy policy replacing placeholders) | ❌ |
| 6 | `ALLOW_MAINNET` turned on deliberately per environment after 1–5 | ✅ off by default |
| 7 | Incident response runbook, on-call, bug bounty | ❌ |

## Engineering

| Area | Item | Status |
| --- | --- | --- |
| Auth | Argon2id, sessions, CSRF, lockout, new-device codes, reset/change, session/device management | ✅ |
| Auth | Two-step verification (authenticator app, backup codes) | ✅ Phase 5 ([security/authentication.md](security/authentication.md)) · passkeys ❌ |
| Auth | Breached-password check, geo/impossible-travel signals | ❌ |
| Wallets | Metadata, ownership proof, balances | ✅ |
| Transactions | Prepare, verify, broadcast, monitor, idempotency, history | ✅ testnet |
| Transactions | Indexing of external incoming transfers | 🟡 implemented (EVM, TRON, Solana) with depth and reorg handling; mock-tested; not yet run against live testnets for a sustained period; no EVM internal (trace) transfers |
| Networks | BNB testnet, OP Sepolia, Avalanche Fuji, TRON Nile | 🟡 implemented, mock-tested, live reads verified 2026-12-03; no live transaction |
| Tokens | Verified registry, on-chain validation, custom tokens | ✅ · Solana token symbols (Metaplex) ❌ |
| Payments | Identity, requests, links, address book, recurring (manual approval) | ✅ |
| Payments | Fiat | ❌ needs a licensed provider |
| Swaps | LI.FI quotes/execute/bridge status | 🟡 implemented, not live-verified (no testnet liquidity) |
| Market data | CoinGecko with provenance and staleness | 🟡 implemented, needs an API key and a live check |
| Copilot | Decoding + indicators, verified vs heuristic | 🟡 no threat-intelligence feed |
| Approvals | Discovery, live allowance, revoke via transaction | ✅ EVM ERC-20; ❌ NFTs, Solana delegates, Permit2 |
| Notifications | In-app | ✅ · email fan-out ❌ · push ❌ |
| Admin | Roles, suspension, audit log, system view | ✅ · four-eyes approval ❌ · admin MFA ❌ |
| Data | Migrations, constraints, exact money types | ✅ |
| Data | Retention cleanup jobs | 🟡 expired operational data deleted by `retention-cleanup` (batched, indexed, idempotent, metrics); deactivated accounts scrubbed after 30 days by `account-erasure`; audit-log archiving ❌ ([database.md](database.md#retention)) |
| Data | Backups with PITR + restore drills | 🟡 daily encrypted backup workflow to S3-compatible storage with upload verification, retention and alerting; quarterly restore-drill workflow; full cycle verified locally. Hosted PITR, storage, enabled schedule and a drill from a hosted backup ❌ ([backup-and-recovery.md](backup-and-recovery.md)) |
| Security | Helmet, CORS, rate limits, validation, redaction, audit log | ✅ |
| Security | Frontend CSP | ✅ production CSP with a per-request script nonce, no third-party scripts, `connect-src 'self'` (inline styles still allowed) |
| Security | Shared rate limiting across instances (Redis) | 🟡 implemented and tested (two instances, live outage fallback); needs `REDIS_URL` in each multi-instance environment |
| Security | Secret scanning | 🟡 gitleaks full-history scan in CI (history clean locally); GitHub push protection unavailable on the current plan |
| Security | Dependency audit | 🟢 0 known advisories in all three lockfiles (2026-12-08); CI runs npm audit and OSV-Scanner, weekly too ([security-testing.md](security/security-testing.md#security-ci)) |
| Ops | Health/readiness, graceful shutdown, structured logs | ✅ readiness also gates on applied migrations and drains on shutdown; shutdown order fixed (Phase 4) |
| Ops | Error monitoring, metrics, alerting | 🟡 metrics, 19 tested alert rules, Grafana dashboard, Alertmanager routing example, optional Sentry with scrubbing, log shipping config; all verified locally. No monitoring, log or Sentry account connected ([monitoring.md](monitoring.md)) |
| Ops | Background-job supervision | ✅ no job can crash the process; failures counted and surfaced (Phase 4) |
| Ops | Container image built and scanned in CI; CI pipeline | ✅ CI and Release ran green on GitHub (fe575cc); images in GHCR · the Phase 4 completion workflows have not run on GitHub yet (branch not pushed) |
| Ops | Production approval gate | ❌ `production` environment missing; required reviewers are unavailable for this private repository on its plan, so the workflow refuses production deploys ([deployment-setup.md](deployment-setup.md#plan-constraint-on-the-production-approval-gate)) |
| Ops | Hosting, DNS, TLS, secrets in a secret manager | ❌ recommended design and costs in [infrastructure.md](infrastructure.md#hosting); needs accounts and a domain |
| Quality | Automated tests, typecheck, lint, build | ✅ backend 302, web 19, mobile 40 (2026-12-07, local) |
| Quality | Load tests, coverage thresholds | 🟡 k6 profiles and lab baselines on one Starter-sized instance ([release/performance-baselines.md](release/performance-baselines.md)); not run on hosted infrastructure · coverage thresholds ❌ |
| Quality | Browser E2E | 🟡 full web journey with refusals and recovery on every pull request, against a local chain stub; not against staging, no mobile E2E |
| Frontend | Auth connected to the backend | ✅ (behind the flag) |
| Frontend | Wallet screens connected | ✅ testnets, EVM (dashboard, portfolio, activity, send, receive, swap, payments, security, settings, notifications) · Solana signing ❌ |

## Phase 4 infrastructure status (2026-12-07)

"Verified locally" means run on the development machine with Docker, PostgreSQL 18, Redis and an
S3-compatible server. Nothing in the last two columns has happened yet for any item.

| Item | Implemented in repo | Verified locally | Verified in GitHub Actions | Configured externally | Verified in production |
| --- | --- | --- | --- | --- | --- |
| CI (tests, migration gate, drift, images, Compose smoke) | ✅ | ✅ | ✅ (fe575cc) | n/a | n/a |
| Release → GHCR images | ✅ | — | ✅ (fe575cc) | n/a | n/a |
| Staging deploy (auto + manual redeploy/rollback) | ✅ | ✅ scripts in a Linux container | ❌ skipped: staging not configured | ❌ | ❌ |
| Production deploy gate (reviewers check, SHA/CI/image checks, migrations first, identity ×3) | ✅ | ✅ scripts | ❌ | ❌ blocked by plan | ❌ |
| Daily encrypted backups to S3-compatible storage | ✅ | ✅ (SeaweedFS) | ❌ | ❌ | ❌ |
| Quarterly restore drill | ✅ | ✅ equivalent steps | ❌ | ❌ | ❌ |
| Shared rate limits (Redis) | ✅ | ✅ 2 instances + live outage | ❌ (Redis service added to CI) | ❌ | ❌ |
| Retention cleanup | ✅ | ✅ | ❌ | n/a | ❌ |
| Sentry error reporting | ✅ | ✅ (captured events, scrubbing) | ❌ | ❌ no account | ❌ |
| Logging format + redaction | ✅ | ✅ | ❌ | n/a | ❌ |
| Log shipping (Alloy → Loki) | ✅ config | ✅ | n/a | ❌ | ❌ |
| Prometheus alerts + Grafana dashboard | ✅ | ✅ promtool + live stack | ❌ (CI job added) | ❌ no account | ❌ |
| Secret scanning (gitleaks) | ✅ | ✅ full history | ❌ | push protection unavailable | n/a |

## Required external services and credentials

None of these exist yet; nothing has been purchased or created.

| Service | Needed for | Credentials it produces (where they go) |
| --- | --- | --- |
| Hosting for API (+ web), e.g. Render | staging, production | deploy hook URL (GitHub env), GHCR pull token (platform) |
| Managed PostgreSQL with PITR ≥ 7 days (production), separate staging DB | data | `DATABASE_URL` (platform), `DIRECT_DATABASE_URL` (GitHub env), `BACKUP_DATABASE_URL` (GitHub `backups`) |
| S3-compatible storage at another provider (R2, B2, S3) with versioning/object lock | backups | bucket-scoped key (GitHub `backups`) |
| Managed Redis with TLS | shared rate limits with 2+ instances | `REDIS_URL` (platform) |
| Grafana Cloud or a self-hosted Prometheus/Grafana/Alertmanager (+ Pushgateway) | metrics, alerts | scrape token file = `METRICS_TOKEN`; contact points; `BACKUP_PUSHGATEWAY_URL` |
| Log service (platform log stream target, or Loki/Grafana Cloud Logs) | logs, 30-day retention | `LOKI_*` or platform stream token |
| Heartbeat monitor (healthchecks.io, Better Stack, Cronitor) | backup dead-man's switch | `BACKUP_HEARTBEAT_URL` |
| Uptime monitor | external availability | — |
| Sentry (optional) | error grouping | `SENTRY_DSN` (platform) |
| Email (Resend), RPC providers (2+ per network), CoinGecko, Expo push | app features | provider keys (platform) |
| GitHub plan or visibility that allows environment required reviewers | production approval | — |
| Domain + Cloudflare DNS | TLS hostnames | — |

## Remaining manual tasks (outside the repository)

1. Decide how to get the production approval gate: GitHub Enterprise Cloud, or a public repository
   after a secrets review ([deployment-setup.md](deployment-setup.md#plan-constraint-on-the-production-approval-gate)).
2. Create environments `staging`, `backups` (and `production` once 1 is solved) with deployment branches
   `main`; add secrets and variables listed in [deployment-setup.md](deployment-setup.md).
3. Create the hosting services and databases; database roles `payzen_migrator`, `payzen_app`,
   `payzen_backup` ([environment.md](environment.md#database-roles-least-privilege)).
4. Create the backup bucket (versioning, object lock, scoped key), generate and store the backup
   passphrase offline, set `BACKUPS_ENABLED=true`, run Backup, run Restore drill, log it.
5. Create Redis and set `REDIS_URL` on every multi-instance environment.
6. Connect monitoring (scrape, `alerts.yml`, dashboard, contact points), send a test alert to a
   person, add uptime monitors and the backup heartbeat.
7. Connect log shipping with 30-day retention; optionally Sentry DSNs per environment.
8. Name on-call people; verify `TRUST_PROXY` on staging.
9. Keep `ALLOW_MAINNET=false`.
