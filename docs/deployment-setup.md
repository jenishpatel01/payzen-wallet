# Deployment setup (GitHub, staging, production)

One-time configuration outside the repository that the workflows need. Nothing here has been
done for production; **staging** exists as an empty GitHub environment (created automatically by the
first Release run) with no secrets and no protection rules. Nothing is deployed.

Related: [infrastructure.md](infrastructure.md) (architecture, hosting choice),
[deployment.md](deployment.md) (release procedure), [environment.md](environment.md) (every
variable), [backup-and-recovery.md](backup-and-recovery.md), [monitoring.md](monitoring.md),
[secrets.md](secrets.md).

## Current repository state (checked 2026-12-07)

| Item | State |
| --- | --- |
| Remote | `github.com/jenishpatel01/payzen-wallet`, **private** |
| CI on GitHub | ✅ ran green on PRs and on `main` (fe575cc) |
| Release images | ✅ `ghcr.io/jenishpatel01/payzen-api:<sha>` and `payzen-migrate:<sha>` published for fe575cc |
| Environments | `staging`: exists, no secrets, no rules. `production`, `backups`: do not exist |
| Branch protection on `main` | ❌ GitHub refuses it for this private repository on the current plan ("Upgrade to GitHub Pro or make this repository public") |
| Secret scanning / push protection | ❌ not available on this plan for a private repository; the `Secret scan` workflow (gitleaks) is the substitute |

### Plan constraint on the production approval gate

GitHub's documentation states that on **Free, Pro and Team** plans, deployment protection rules such
as **required reviewers are only available for public repositories**. Environments and environment
secrets in private repositories need Pro, Team or Enterprise. So, for this private repository, the
`production` environment **cannot** have required reviewers unless the repository becomes public or
moves to GitHub Enterprise Cloud.

`deploy-production.yml` checks the environment through the API before doing anything and **refuses to
run** if `production` doesn't exist or has no required reviewers. This is deliberate: without the gate,
anyone who can start a workflow could deploy to production with production secrets. Do not remove
the check. Options, in order of preference:

1. GitHub Enterprise Cloud (keeps the repository private; required reviewers available).
2. Make the repository public (only after a secrets review: the history scan is clean, see
   [secrets.md](secrets.md#scanning)). Also enables free secret scanning and push protection.
3. Deploy production from a platform that has its own approval step, and leave this workflow unused.

Staging deploys and backups do not need required reviewers.

## GitHub environments

Settings → Environments. For each, set **Deployment branches and tags → Selected branches → `main`**,
so only workflows running from `main` receive the secrets.

### `production`

- **Required reviewers:** at least one person other than whoever starts the deploy; **Prevent
  self-review** on (see the plan constraint above).
- Secrets: `DEPLOY_HOOK_URL`, `METRICS_TOKEN` (same value as the production API's), and
  `DIRECT_DATABASE_URL` (migration role, direct connection, `sslmode=require`) unless migrations
  run on the platform (`MIGRATIONS_BY_PLATFORM=true`).
- Variables: `API_BASE_URL` (`https://api.<your domain>`), optional `MIGRATIONS_BY_PLATFORM`.

Secrets are released to a job only after a reviewer approves that run.

### `staging`

Same names with staging values (separate database, separate API service, separate
`METRICS_TOKEN`). Reviewers optional. With **none** of the four set, Release only publishes images
(the summary says so); with only some set, the staging deploy fails and names what's missing.

### `backups`

Used by `backup.yml` and `restore-drill.yml`; secrets and variables in
[backup-and-recovery.md](backup-and-recovery.md#setup-manual-outside-the-repository). **No required
reviewers** (scheduled runs cannot wait). Deployment branches: `main`.

### Never use repository-level secrets for these

`release.yml` reads `DEPLOY_HOOK_URL`, `METRICS_TOKEN` and `DIRECT_DATABASE_URL` in its staging job.
A repository-level secret with one of those names would be visible to that job (environment values
override repository values only when set). Keep deploy credentials in environments only.

### Repository variables and secrets

| Name | Kind | Purpose |
| --- | --- | --- |
| `BACKUPS_ENABLED` | variable | `true` enables Backup and Restore drill |
| `STAGING_API_BASE_URL`, `PRODUCTION_API_BASE_URL` | variable | nightly readiness check (`ops-checks.yml`) |
| `RPC_URLS_JSON` | secret | optional own RPC URLs for the nightly live chain check |

## Staging setup

1. Hosting (recommended in [infrastructure.md](infrastructure.md#hosting): Render): create a
   **staging** Postgres (separate project), then a web service **from an existing image**
   `ghcr.io/jenishpatel01/payzen-api:<sha>` with a GHCR pull credential (a fine-grained token with
   `read:packages` only), health check path `/api/v1/health/ready`.
2. Service environment (secret store of the platform): `NODE_ENV=production`, `APP_ENV=staging`,
   `DATABASE_URL`, `SESSION_SECRET` (new random value), `METRICS_TOKEN` (new random 32+ chars),
   `CORS_ORIGINS`, `APP_BASE_URL`, `EMAIL_PROVIDER=resend` + key, `ALLOW_MAINNET=false`,
   `TRUST_PROXY`, `RPC_URLS_*` (2+ providers per network), optional `REDIS_URL`, `SENTRY_DSN`.
   The API refuses to start on a missing or unsafe value and names it.
3. Database roles per [environment.md](environment.md#database-roles-least-privilege).
4. Copy the service's deploy hook URL into the `staging` environment secret `DEPLOY_HOOK_URL`; set
   `METRICS_TOKEN`, `DIRECT_DATABASE_URL`, variable `API_BASE_URL`.
5. Push to `main` (or run **Release** manually with a published SHA): Release publishes images →
   migrates staging → triggers the hook → waits until `payzen_build_info{release}` equals the SHA
   on three consecutive checks with readiness ok → smoke checks.
6. Verify `TRUST_PROXY` (audit-log IP equals yours) and CORS from the staging web origin.

**Rollback on staging:** Actions → Release → Run workflow with the previous SHA and
`run_migrations=false`.

## Production readiness gate (what the workflow checks)

Every **Deploy production** run, before approval:

| Check | Where |
| --- | --- |
| `production` exists and has ≥ 1 required reviewer | `deploy-production.yml` (GitHub API) |
| Input is a full 40-character lowercase SHA | `verify-release.sh` |
| Commit exists and is on `origin/main` | `verify-release.sh` |
| CI (`ci.yml`) succeeded on that SHA for a push to `main` | `verify-release.sh` |
| Both images for that SHA exist in GHCR | `verify-release.sh` (`docker manifest inspect`) |
| Each image's digest resolved and shown to the approver; later steps use only those digests | `verify-release.sh` (`image-digest.sh`) |
| Bundled migrations pass the safety gate; list shown to the approver | `check-migrations.mjs` |

After approval:

| Step | Where |
| --- | --- |
| Required secrets/variables present, `API_BASE_URL` https, `METRICS_TOKEN` ≥ 32 chars | `check-deploy-config.sh` (names what's missing, never prints values) |
| Records the currently serving release as the rollback target | workflow |
| Forward-only migrations **before** the new API version, run **by the verified digest** (URL passed via env, not argv) | `migrate.sh` |
| API tag re-resolved before the hook; a different digest stops the deploy (tag re-pushed after verification) | `deploy.sh` |
| Deploy hook; new SHA serving + ready on 3 consecutive checks; liveness, readiness ×3, `/networks` | `deploy.sh` |
| Failure summary names the stage (digest, trigger, verify, smoke) and the rollback command | `deploy.sh` |

Scripts always come from the workflow's commit on `main`, never from the release being deployed,
so a rollback to an old SHA still runs the current checks.

**Rollback:** run **Deploy production** with the previous SHA (the summary of the last run shows it)
and `run_migrations=false`. Migrations are additive, so the previous release runs on the newer
schema. Data is only restored in a declared incident ([backup-and-recovery.md](backup-and-recovery.md#restore)).

## Checklists

### Staging

- [ ] Staging database (separate account/project), roles created
- [ ] API service from a GHCR image, health check `/api/v1/health/ready`
- [ ] Service secrets set (unique `SESSION_SECRET`, `METRICS_TOKEN`), `ALLOW_MAINNET=false`
- [ ] `staging` environment: `DEPLOY_HOOK_URL`, `METRICS_TOKEN`, `DIRECT_DATABASE_URL`, `API_BASE_URL`; branches `main`
- [ ] First Release run deployed staging and verified the SHA
- [ ] `TRUST_PROXY` and CORS verified
- [ ] `STAGING_API_BASE_URL` set for the nightly check
- [ ] Optional: Redis for shared rate limits, Sentry DSN, metrics scraped

### Production

- [ ] Approval gate possible (see the plan constraint) and `production` environment with required reviewers + prevent self-review
- [ ] Production database with PITR ≥ 7 days, roles created, TLS
- [ ] API service (2 instances), `REDIS_URL` set (shared rate limits across instances)
- [ ] Environment secrets/variables set; branches `main`
- [ ] Backups enabled, first backup and **first hosted restore drill** passed and logged
- [ ] Monitoring: metrics scraped, alert rules loaded, a test alert delivered to a person; uptime monitors
- [ ] Log shipping with retention set; Sentry DSN (optional)
- [ ] DNS/TLS, `TRUST_PROXY` verified
- [ ] [production-readiness.md](production-readiness.md) blockers closed; `ALLOW_MAINNET=false`
