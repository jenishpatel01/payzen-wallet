# Production infrastructure verification

Phase 7, checked **2026-12-09** from this repository and the GitHub API
(`gh api repos/jenishpatel01/payzen-wallet/...`). Nothing below is inferred from an environment
variable or a document existing; a hosted service counts as configured only when something
observable shows it. No secret value was read or printed: secrets were listed by **name** only, and
the listing came back empty.

## Classification key

| Status | Meaning |
| --- | --- |
| CONFIGURED AND VERIFIED | Exists and was observed working on 2026-12-09 |
| IMPLEMENTED BUT NOT CONFIGURED | The code or workflow is ready; no account, secret or resource exists |
| PARTIALLY CONFIGURED | Some of it exists; named gaps below |
| NOT CONFIGURED | Neither the resource nor its configuration exists |
| BLOCKED BY EXTERNAL REQUIREMENTS | Needs a purchase, plan change, legal decision or a person |

## Verification table

| Item | Target (Phase 4, [../infrastructure.md](../infrastructure.md)) | Status | Evidence (2026-12-09) |
| --- | --- | --- | --- |
| Hosting provider (API) | Render, image from GHCR by deploy hook | **NOT CONFIGURED** | `staging` environment has no `DEPLOY_HOOK_URL`; Release run 48108158102, job "Deploy staging": step "Staging configured?" succeeded and every deploy step was **skipped** |
| Hosting (web) | Render web service or Vercel Pro | **NOT CONFIGURED** | No web deploy path in any workflow; Release publishes API and migrate images only |
| Production database | Managed Postgres with PITR ≥ 7 days | **NOT CONFIGURED** | No `production` environment, no `DIRECT_DATABASE_URL` anywhere |
| Staging database | Neon Free, separate project | **NOT CONFIGURED** | `staging` environment: 0 secrets, 0 variables |
| Point-in-time recovery | Provider feature | **NOT CONFIGURED** | No database exists; PITR cannot be claimed |
| Redis | Optional, shared rate-limit counters | **IMPLEMENTED BUT NOT CONFIGURED** | `infra/rate-limit.storage.ts` + `test/integration/rate-limit.test.ts`; no hosted instance; single-instance deployments work without it |
| Object storage / backup bucket | S3-compatible at a **different** provider, versioning or object lock | **NOT CONFIGURED** | No `backups` environment (GitHub API 404); repository variable `BACKUPS_ENABLED` unset; Backup run 48071620206 ran only the "Backups not enabled" job |
| Encryption keys | `SESSION_SECRET`, `MFA_ENCRYPTION_KEY`, `BACKUP_PASSPHRASE`, `METRICS_TOKEN` in the platform secret store | **NOT CONFIGURED** | No hosted environment holds them; the API refuses to boot without `SESSION_SECRET` (`config/env.ts`) |
| DNS | Cloudflare | **NOT CONFIGURED** | No domain chosen; docs use `example.com` placeholders |
| TLS | Platform-managed certificates | **NOT CONFIGURED** | No hosted endpoint. Code side verified: production enforces `COOKIE_SECURE`, `__Host-` cookies and HSTS (`bootstrap.ts`) |
| Domain configuration (`APP_BASE_URL`, `CORS_ORIGINS`, `TRUST_PROXY`) | per environment | **NOT CONFIGURED** | Startup validation requires `CORS_ORIGINS` in production (`config/env.ts`) |
| GitHub environments | `staging`, `production`, `backups` | **PARTIALLY CONFIGURED** | `staging` exists (no rules, no secrets, created by the Release workflow); `production` and `backups` do not exist |
| GitHub deployment protection (required reviewers on `production`) | Required | **BLOCKED BY EXTERNAL REQUIREMENTS** | Not available for private repositories on the current plan ([../deployment-setup.md](../deployment-setup.md#plan-constraint-on-the-production-approval-gate)); `deploy-production.yml` refuses to run without it (verified in the workflow, step "Production approval is enforced") |
| Branch protection / rulesets on `main` | Required PR + CI | **BLOCKED BY EXTERNAL REQUIREMENTS** | `GET /branches/main/protection` and `/rulesets`: HTTP 403 "Upgrade to GitHub Pro or make this repository public" |
| CI/CD permissions | Least privilege | **CONFIGURED AND VERIFIED** | Every workflow has top-level `contents: read`; write scopes only per job (`packages: write` in Release's image job); all third-party actions pinned by commit SHA; CI, Security scan and Secret scan green on `9d813d6` (runs 48106128582, 48106128597, 48106128347) |
| Container registry | GHCR, tagged by commit SHA | **CONFIGURED AND VERIFIED** | Release run 48108158102 pushed `ghcr.io/jenishpatel01/payzen-api:9d813d60…` and `payzen-migrate:9d813d60…` (migrate manifest `sha256:678d5e74…`). Deploys reference the SHA tag, not the digest (finding P7-08) |
| Monitoring provider | Grafana Cloud (Prometheus scrape) or self-hosted Prometheus | **IMPLEMENTED BUT NOT CONFIGURED** | `ops/monitoring`: `promtool check config` OK, 29 rules valid, rule unit tests pass, `amtool check-config` OK (2026-12-09). No hosted scrape target |
| Alert delivery | Pager/chat webhook | **NOT CONFIGURED** | `ops/monitoring/alertmanager.yml` receivers `default` and `page` have no `*_configs`: alerts notify nobody |
| Logging provider | Grafana Cloud Loki or self-hosted Loki + Alloy | **IMPLEMENTED BUT NOT CONFIGURED** | `ops/logging` compose files; JSON logs with redaction (`common/redact.ts`) |
| Error tracking | Sentry protocol | **IMPLEMENTED BUT NOT CONFIGURED** | `infra/error-reporting.service.ts`; `SENTRY_DSN` unset everywhere |
| Email delivery | Resend | **IMPLEMENTED BUT NOT CONFIGURED** | `mail.service.ts`; production refuses `EMAIL_PROVIDER=log` |
| Push notifications | Expo push | **IMPLEMENTED BUT NOT CONFIGURED** | `PUSH_PROVIDER=none` default |
| RPC providers | 2+ per network, contracted | **PARTIALLY CONFIGURED** | Public endpoints only (`.env.example`); `ops-checks.yml` ran green (run 48080214178) with `RPC_URLS_JSON` absent, so it checked the defaults |
| Mobile distribution | EAS builds, App Store / Play | **NOT CONFIGURED** | `mobile/eas.json` exists; no build or store listing verified. The app was run in Expo Go on one iPhone (2026-12-08) |

## What this means

There is **no hosted environment of any kind**: no staging, no production, no backup storage. Every
infrastructure item that needs an account, a purchase or a plan change is outstanding. The code and
workflows for them exist and were tested locally; that is not the same as a working deployment.

## Owner actions, in order

1. Decide the GitHub plan question (Enterprise Cloud, public repository, or platform-side approval)
   before anything else: it gates production deploys and branch protection.
2. Create the hosting and database accounts for **staging** first; fill the `staging` environment
   (`DEPLOY_HOOK_URL`, `METRICS_TOKEN`, `DIRECT_DATABASE_URL`, variable `API_BASE_URL`) and let
   Release deploy it ([../deployment-setup.md](../deployment-setup.md#staging-setup)).
3. Create backup storage at a second provider with versioning or object lock, the `backups`
   environment, the read-only `payzen_backup` role, and set `BACKUPS_ENABLED=true`; run the first
   hosted restore drill ([disaster-recovery-verification.md](disaster-recovery-verification.md)).
4. Connect Alertmanager receivers (or Grafana contact points) and send a test page to a person.
5. Production: database with PITR, separate secrets, domain + TLS, approval gate.

Each step is owned by the project owner; no team members or contacts are named in this repository.
