# Environment and secrets

Every configuration value PAYZEN reads, which of them are secrets, and how they differ between
development, staging and production. Templates with safe placeholders: [`backend/.env.example`](../backend/.env.example),
[`frontend/.env.example`](../frontend/.env.example), [`mobile/.env.example`](../mobile/.env.example),
[`.env.example`](../.env.example) (Docker Compose).

## Rules

1. **Three separate environments, nothing shared:** separate databases, database roles, session
   secrets, metrics tokens and provider keys for development, staging and production. A staging
   credential must never open production.
2. **Secrets live in the hosting provider's secret store** (Render/Railway environment groups,
   Vercel encrypted env vars, GitHub environment secrets for the pipeline). Never in the
   repository, Docker images, `eas.json`, chat or tickets. `.env` files are gitignored; only
   `.env.example` with placeholders is committed.
3. **Browser and app bundles hold no secrets.** Anything named `NEXT_PUBLIC_*` (web) or `EXPO_PUBLIC_*`
   (mobile) is compiled into code anyone can read. Provider keys stay on the PAYZEN server. CI
   enforces an allow-list for `eas.json`.
4. **Fail closed at startup.** The API validates every variable at boot ([`src/config/env.ts`](../backend/src/config/env.ts))
   and refuses to start on a missing or malformed value, printing variable names and reasons,
   never values. An empty value counts as unset.
5. **No private keys or recovery phrases anywhere in configuration.** PAYZEN is non-custodial; there is
   no signing key to configure.

## API (backend)

Secret = must be stored in the secret manager. **Req** = required (process won't start without it).

| Variable | Secret | Default | Development | Staging | Production |
| --- | --- | --- | --- | --- | --- |
| `NODE_ENV` | | `development` | `development` | `production` | `production` |
| `APP_ENV` | | from `NODE_ENV` | — | `staging` | `production` |
| `RELEASE` | | — | — | baked into image (git SHA) | baked into image |
| `PORT` | | `4000` | | platform | platform |
| `LOG_LEVEL` / `LOG_FORMAT` | | `info` / pretty in dev, json otherwise | | `info`/`json` | `info`/`json` (pretty refused) |
| `APP_BASE_URL` | | `http://localhost:6969` | local web URL | `https://app.staging…` | `https://app…` |
| `CORS_ORIGINS` | | — | local web URL | staging web origin | web origin (**req** in production) |
| `TRUST_PROXY` | | `0` | `1` behind `next dev` | count of proxies, verify | count of proxies, verify |
| `DATABASE_URL` | ✅ **req** | — | local cluster | staging DB (pooled OK) | production DB (pooled OK) |
| `DIRECT_DATABASE_URL` | ✅ | — | — | CLI/migrations only | CLI/migrations only |
| `DATABASE_POOL_MAX` | | `10` | | ≤ DB limit ÷ instances | ≤ DB limit ÷ instances |
| `SESSION_SECRET` | ✅ **req** | — | random | random (unique) | random (unique) |
| `SESSION_TTL_HOURS`, `SESSION_IDLE_MINUTES` | | 168, 720 | | | |
| `COOKIE_SECURE` | | `true` | `false` (plain http) | `true` | `true` (**enforced**) |
| `LOGIN_OTP_NEW_DEVICE` | | `true` | | `true` | `true` |
| `MFA_ENCRYPTION_KEY` | ✅ | — (two-step verification unavailable) | random | random (unique) | random (unique); **never remove** once users enrolled |
| `MFA_ENCRYPTION_KEY_PREVIOUS` | | — | — | — | only during a key rotation (see [Rotation](#rotation)) |
| `REAUTH_WINDOW_MINUTES` | | `10` | | | |
| `MAX_SESSIONS_PER_USER` | | `20` | | | |
| `ALLOW_MAINNET` | | `false` | `false` | `false` | **`false`** until audit |
| `TRANSACTIONS_PAUSED` | | `false` | `false` | `false` | incident switch: `true` refuses new transfers, payments, contract calls and swaps (`503 TRANSACTIONS_PAUSED`), including ones prepared earlier; revoking approvals still works. Restart to apply |
| `RPC_URLS_<NETWORK>` | ✅ if URL has a key | — | public testnet URLs | own provider keys, 2+ per network | own provider keys, 2+ per network |
| `RPC_TIMEOUT_MS` | | `10000` | | | |
| `TRONGRID_API_KEY` | ✅ | — | | optional | optional |
| `JOBS_ENABLED` | | `true` | | `true` | `true` (or only on a worker) |
| `TX_MONITOR_INTERVAL_MS` | | `10000` | | | |
| `INDEXER_ENABLED` + `INDEXER_*` | | `false` | | `true` once RPC plans are sized | as staging |
| `MARKET_DATA_PROVIDER` / `MARKET_DATA_API_KEY` / `MARKET_DATA_PLAN` | key ✅ | `none` | | `coingecko` + key | `coingecko` + key |
| `PRICE_STALE_SECONDS` | | `300` | | | |
| `FX_STALE_SECONDS` | | `21600` | | | |
| `SWAP_PROVIDER` / `LIFI_API_KEY` / `LIFI_INTEGRATOR` | key ✅ | `none` | | | |
| `AI_PROVIDER` / `ANTHROPIC_API_KEY` | key ✅ | `none` | | `anthropic` + key when wanted | as staging |
| `AI_MODEL` / `AI_EFFORT` / `AI_MAX_TOKENS` / `AI_TIMEOUT_MS` | | `claude-opus-5-5` / `low` / `8000` / `60000` | | | |
| `AI_DAILY_MESSAGE_LIMIT` / `AI_HISTORY_DAYS` | | `50` / `30` | | | |
| `EMAIL_PROVIDER` / `EMAIL_PROVIDER_KEY` / `EMAIL_FROM` | key ✅ | `log` | `log` | `resend` + key | `resend` + key (`log` **refused**) |
| `SMS_PROVIDER` / `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `SMS_FROM` | token ✅ | `none` (phone verification off) | `log` | `twilio` + settings, or `none` | `twilio` + settings, or `none` (`log` **refused**) |
| `PUSH_PROVIDER` / `EXPO_ACCESS_TOKEN` | token ✅ | `none` | | `expo` | `expo` |
| `METRICS_TOKEN` | ✅ | — (endpoint off) | optional | 32+ chars | 32+ chars |
| `SHUTDOWN_DRAIN_MS` | | 5000 prod, 0 otherwise | | | ≈ load-balancer health interval |
| `SHUTDOWN_TIMEOUT_MS` | | `25000` | | below platform kill timeout | below platform kill timeout |
| `HTTP_REQUEST_TIMEOUT_MS` / `HTTP_KEEPALIVE_TIMEOUT_MS` | | 30000 / 65000 | | | keep-alive > LB idle timeout |
| `PASSWORD_HASH_CONCURRENCY` / `PASSWORD_HASH_MAX_WAIT_MS` | | `2` / `5000` | | | concurrency ≈ CPU cores (64 MiB per slot); past the wait, sign-ins get 503 `SERVER_BUSY` + `Retry-After` |
| `REDIS_URL` | ✅ | — (per-instance limits) | optional | optional | **set with 2+ instances** (`rediss://`) |
| `REDIS_COMMAND_TIMEOUT_MS` | | `250` | | | slower → local fallback for that request |
| `RATE_LIMIT_USER_PER_MIN` | | `600` | | | per signed-in account, all routes |
| `SENTRY_DSN` | ✅ | — (off) | — | optional, own project/DSN | optional, own DSN (https only) |
| `RETENTION_ENABLED` | | `true` | | | |
| `RETENTION_INTERVAL_MINUTES` / `RETENTION_BATCH_SIZE` / `RETENTION_MAX_BATCHES` | | 360 / 1000 / 50 | | | see [database.md](database.md#retention) |
| `ACCOUNT_ERASURE_GRACE_DAYS` | | 30 | | | days after deactivation before personal data is scrubbed ([database.md](database.md#retention)) |

Production rules enforced at boot: `COOKIE_SECURE=true`, real `EMAIL_PROVIDER`, no `SMS_PROVIDER=log`, non-empty
`CORS_ORIGINS`, JSON logs; `APP_ENV=staging|production` requires `NODE_ENV=production`.

Operations-only (scripts, not the API): `BACKUP_DATABASE_URL` ✅ (read-only role, direct URL),
`BACKUP_PASSPHRASE` ✅ (encrypts backup archives; store it apart from the backups),
`BACKUP_S3_ENDPOINT` / `_REGION` / `_BUCKET` / `_PREFIX`, `BACKUP_S3_ACCESS_KEY_ID` ✅ /
`BACKUP_S3_SECRET_ACCESS_KEY` ✅, `BACKUP_HEARTBEAT_URL` ✅, `BACKUP_PUSHGATEWAY_URL` ✅, `BACKUP_ENV`,
`BACKUP_DAILY_DAYS` (35), `BACKUP_MONTHLY_MONTHS` (12), `PG_BIN`. Details:
[backup-and-recovery.md](backup-and-recovery.md#setup-manual-outside-the-repository).

## Web (frontend)

| Variable | Secret | When read | Notes |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_PAYZEN_BACKEND` | public | build | `1` = live backend mode |
| `NEXT_PUBLIC_ONRAMP_PROVIDER` | public | build | defaults to `simulated` |
| `PAYZEN_API_ORIGIN` | not secret, server-only | **build** | compiled into the routing manifest; rebuild to change. Per environment: staging and production builds differ |
| `COINGECKO_API_KEY` | ✅ server-only | run time | used only by `/api/market/*` route handlers; verified absent from client bundles |
| `COINGECKO_API_PLAN` | | run time | `demo` / `pro` |

On Vercel, set the variables per environment (Preview = staging values, Production = production).
For the web container they are build arguments (public ones) and runtime env (`COINGECKO_API_KEY`).

## Mobile

| Variable | Secret | Notes |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | public | per EAS profile in `eas.json`; https outside `development` (CI-enforced) |
| `EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID` | public (client id) | from Reown Cloud |

APNs/FCM credentials live in the Expo project (EAS credentials), not in the repository. The server
side of push uses `PUSH_PROVIDER`/`EXPO_ACCESS_TOKEN` on the API.

## CI/CD (GitHub)

| Name | Kind | Scope | Purpose |
| --- | --- | --- | --- |
| `DIRECT_DATABASE_URL` | secret | environments `staging`, `production` | migration role, direct URL |
| `DEPLOY_HOOK_URL` | secret | environments | provider deploy hook (treat as a credential) |
| `METRICS_TOKEN` | secret | environments | release verification after deploy |
| `API_BASE_URL` | variable | environments | `https://api…` |
| `STAGING_API_BASE_URL`, `PRODUCTION_API_BASE_URL` | variable | repository | nightly readiness check |
| `RPC_URLS_JSON` | secret | repository | optional own RPC URLs for the nightly check |
| `MIGRATIONS_BY_PLATFORM` | variable | environments | `true` when the platform runs the migrate image itself (then `DIRECT_DATABASE_URL` isn't needed in GitHub) |
| `BACKUP_DATABASE_URL`, `BACKUP_PASSPHRASE`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_HEARTBEAT_URL`, `BACKUP_PUSHGATEWAY_URL` | secret | environment `backups` | daily backup and restore drill |
| `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_PREFIX`, `BACKUP_PG_MAJOR` | variable | environment `backups` | storage location, `pg_dump` version |
| `BACKUPS_ENABLED` | variable | repository | `true` turns on Backup and Restore drill |

Environment secrets are released to a job only after the environment's protection rules pass
(required reviewers for `production`). Setup and the plan constraint on reviewers:
[deployment-setup.md](deployment-setup.md). Never create repository-level secrets with the deploy
secret names. Inventory of every secret and where it lives: [secrets.md](secrets.md).

## Database roles (least privilege)

| Role | Used by | Privileges |
| --- | --- | --- |
| `payzen_migrator` | migrate container (`DIRECT_DATABASE_URL`) | owns the schema: DDL + DML |
| `payzen_app` | API (`DATABASE_URL`) | `SELECT, INSERT, UPDATE, DELETE` on tables, `USAGE` on sequences; no DDL |
| `payzen_backup` | backup job (`BACKUP_DATABASE_URL`) | read-only (`pg_read_all_data`) |

```sql
-- run once per environment as the database owner; replace the passwords from your secret manager
CREATE ROLE payzen_app LOGIN PASSWORD '...';
GRANT CONNECT ON DATABASE payzen TO payzen_app;
GRANT USAGE ON SCHEMA public TO payzen_app;
ALTER DEFAULT PRIVILEGES FOR ROLE payzen_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO payzen_app;
ALTER DEFAULT PRIVILEGES FOR ROLE payzen_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO payzen_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO payzen_app;
CREATE ROLE payzen_backup LOGIN PASSWORD '...';
GRANT pg_read_all_data TO payzen_backup;
```

Some managed providers create one owner role per database and limit custom roles on free tiers;
there, use the owner for migrations and at least keep it out of the API if the plan allows a
second role.

## Rotation

| Secret | How | Effect |
| --- | --- | --- |
| `SESSION_SECRET` | set new value, redeploy | CSRF tokens and live one-time codes become invalid (users retry); sessions survive (stored as SHA-256 hashes). Rotate in low traffic. |
| `MFA_ENCRYPTION_KEY` | 1. Set the new key as `MFA_ENCRYPTION_KEY` and the old one as `MFA_ENCRYPTION_KEY_PREVIOUS`, redeploy. 2. Run `npm run mfa:rotate-key` (re-encrypts every authenticator secret; prints counts only; exits 1 if any secret opens with neither key). 3. Remove `MFA_ENCRYPTION_KEY_PREVIOUS` once no unused backup code depends on it | Nobody is locked out during the rotation: secrets under the old key are re-encrypted on use, and old backup codes keep working while the previous key is set. Backup codes can't be re-encrypted (only hashes are stored), so after the old key is removed, codes made before the rotation stop working: ask enrolled users to generate new ones first, or accept it if the old key leaked |
| Database passwords | create the new password on the role, update `DATABASE_URL` / `DIRECT_DATABASE_URL`, redeploy, then revoke the old one | zero downtime when the provider allows two passwords or a new role swap |
| `METRICS_TOKEN` | update API, the scraper's token file and the GitHub environment secret together | scrapes and deploy verification fail between the changes |
| `REDIS_URL` password | rotate at the provider, update, redeploy | limits fall back to per instance during the switch |
| `SENTRY_DSN` | create a new client key in the project, update, redeploy, delete the old key | none |
| Backup storage key | new bucket-scoped key, update `backups` secrets, run Backup manually, revoke old | none |
| Provider keys (Resend, CoinGecko, RPC, TronGrid, LI.FI, Expo) | issue a new key at the provider, update, redeploy, revoke old | none if done in that order |
| `DEPLOY_HOOK_URL` | regenerate in the provider, update the GitHub environment secret | old hook stops working |
| `BACKUP_PASSPHRASE` | new value for new backups; **keep old passphrases** as long as backups made with them are retained | none |

Rotate immediately after any suspected exposure (a secret in a log, commit, screenshot or chat), when
someone with access leaves, and at least yearly. Record rotations in the incident or change log.
