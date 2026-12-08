# Secret management

Where every PAYZEN credential lives, how it is protected, how leaks are detected and what to do
when one happens. Variable-by-variable details and rotation steps: [environment.md](environment.md).

## Principles

1. **No secret in git, images, bundles, logs, tickets or chat.** `.env*` files are gitignored
   (only `.env.example` placeholders are committed); Docker build contexts exclude them; the web and
   mobile bundles receive only `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*` values (CI enforces an allow-list
   for `eas.json`).
2. **One store per consumer:** the hosting platform's secret store for running services, GitHub
   **environment** secrets for workflows, a password manager for humans and for offline copies.
3. **Separate values per environment.** A staging credential never opens production.
4. **Least privilege:** bucket-scoped storage keys, a read-only database role for backups, a
   migration role separate from the app role, `read:packages`-only registry tokens.
5. **PAYZEN holds no signing keys.** Wallet private keys and recovery phrases exist only on users'
   devices; there is nothing of that kind to store, rotate or leak server-side.

## Inventory

| Secret | Used by | Stored in | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | API | platform secret store | app role (DML only) |
| `DIRECT_DATABASE_URL` | migrations | GitHub env `staging`/`production` (or platform job) | migration role |
| `SESSION_SECRET` | API | platform | 32+ random bytes, unique per environment |
| `MFA_ENCRYPTION_KEY` | API | platform | 32 random bytes; encrypts TOTP secrets, keys backup-code hashes; separate from `SESSION_SECRET` |
| `METRICS_TOKEN` | API, scraper, deploy verification | platform, GitHub env, monitoring agent (file) | 32+ chars |
| `REDIS_URL` | API | platform | `rediss://` with password; rate-limit counters only |
| `SENTRY_DSN` | API | platform | write-only ingest key; still kept out of git |
| Provider keys (`RPC_URLS_*` with keys, `EMAIL_PROVIDER_KEY`, `MARKET_DATA_API_KEY`, `LIFI_API_KEY`, `TRONGRID_API_KEY`, `EXPO_ACCESS_TOKEN`) | API | platform | server-only |
| `COINGECKO_API_KEY` | web server routes | web platform (runtime env) | verified absent from client bundles |
| `DEPLOY_HOOK_URL` | Release / Deploy production | GitHub env only | a URL that is a credential; never echoed |
| `BACKUP_DATABASE_URL` | Backup | GitHub env `backups` | read-only role (enforced by the job) |
| `BACKUP_PASSPHRASE` | Backup, Restore drill | GitHub env `backups` **and** offline (two people) | losing it loses every backup; keep old ones while their backups exist |
| `BACKUP_S3_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` | Backup, Restore drill | GitHub env `backups` | bucket-scoped |
| `BACKUP_HEARTBEAT_URL`, `BACKUP_PUSHGATEWAY_URL` | Backup | GitHub env `backups` | |
| `LOKI_PASSWORD`, Grafana tokens, Alertmanager webhook URLs | monitoring/log agents | agent host secret files | write-only scopes |
| `RPC_URLS_JSON` | nightly ops check | GitHub repository secret | testnet provider URLs |
| `GRAFANA_ADMIN_PASSWORD`, `POSTGRES_PASSWORD` | local Compose only | local `.env` | never reuse elsewhere |

GitHub masks secret values in logs. The workflows also avoid printing them: the deploy hook is never
echoed, database URLs reach containers through the environment (not argv), configuration checks
name missing variables without values, and backup output scrubs URLs.

## Scanning

| Layer | What | Status |
| --- | --- | --- |
| `Secret scan` workflow (`.github/workflows/secret-scan.yml`) | gitleaks v8.30.1 (image pinned by digest) over the **full git history** on every PR and push to `main`; findings printed redacted; fails the check | implemented; not yet run on GitHub (branch not pushed) |
| `.gitleaks.toml` | default rules + one narrow allowlist: public EVM addresses (`0x` + 40 hex) | — |
| Local full-history scan, 2026-12-07 | 338 commits: 8 findings with default rules, all public ERC-20/contract addresses in fixtures (USDC, ARB, Permit2); **0 after the allowlist**. A random 64-hex private key and a random API key in a scratch file were still detected | ✅ local |
| CI: no secrets in mobile public config | `eas.json` env allow-list | existing |
| Image scan (Trivy) and dependency review | existing CI jobs | existing |
| GitHub secret scanning + push protection | blocks pushes containing known token formats | ❌ unavailable for this private repository on the current plan; enable it if the repository becomes public or the plan includes it |

Run the scan locally before pushing a large change:

```bash
docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:v8.30.1 \
  git /repo --config /repo/.gitleaks.toml --redact
```

A false positive (a public value) gets a **narrow** allowlist entry in `.gitleaks.toml`
(a regex for that value shape, never a whole file or directory), reviewed like code.

## When a secret leaks

A secret in a commit, log, screenshot, issue or chat counts as leaked, even if deleted quickly.

1. **Rotate first** at its source (new key, new password, regenerated hook), update the store(s),
   redeploy, then revoke the old value ([environment.md](environment.md#rotation)).
2. Check what it could reach in the meantime: provider dashboards, database `audit_logs` and
   `security_events`, storage access logs.
3. If `SESSION_SECRET` or a database credential leaked: invalidate sessions (delete
   `user_sessions` rows) after rotating.
4. Remove it from the code in a normal commit. **Rewriting git history does not un-leak it** (clones,
   forks and caches keep it); history rewrites are not part of this procedure.
5. Record it as an incident ([operations.md](operations.md#incident-response)).
