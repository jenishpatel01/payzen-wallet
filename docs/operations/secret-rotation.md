# Secret rotation

When and how to rotate PAYZEN's server-side credentials, and how to check that a rotation worked.
Inventory and storage: [../secrets.md](../secrets.md). Per-variable effects:
[../environment.md](../environment.md#rotation).

**Status 2026-12-09:** no hosted secret exists (no environment holds any secret), so **no rotation
has ever been performed or tested**. The procedures below are written from the code and the
workflows; rehearse them on staging (gate O-15 in [production-readiness.md](production-readiness.md)).

PAYZEN holds **no user signing keys or recovery phrases**. There is nothing of that kind to rotate.
A compromise of every server secret still cannot move user funds.

## Schedule

| Trigger | Rotate |
| --- | --- |
| Suspected exposure (commit, log, screenshot, chat, ticket, lost laptop) | The exposed secret, **immediately** ([../secrets.md](../secrets.md#when-a-secret-leaks)) |
| Someone with access leaves or changes role | Everything they could read |
| Provider reports a breach | That provider's keys |
| Yearly | All rotatable secrets below |
| Never in place | `BACKUP_PASSPHRASE` (new value for new backups only; old ones kept while their backups exist) |

## Order of operations (every secret)

1. **Create** the new value at its source: a new key, password or hook. Don't revoke the old one yet.
2. **Store** it in every place that consumes it (platform secret store, GitHub environment secret,
   agent files). The inventory in [../secrets.md](../secrets.md#inventory) lists them.
3. **Deploy** or restart the consumers.
4. **Verify** (table below).
5. **Revoke** the old value at the source.
6. **Record** it: date, secret name (never the value), reason, who, verification result.

Doing step 5 before step 4 is how rotations become outages.

## Per secret

| Secret | Notes | Verify with |
| --- | --- | --- |
| `SESSION_SECRET` | CSRF tokens and live one-time codes become invalid; sessions survive (stored as hashes). Do it in low traffic | Sign in on web; a state-changing request succeeds (CSRF) |
| `MFA_ENCRYPTION_KEY` | **No in-place rotation.** Changing it locks enrolled users out of two-step verification. On exposure: rotate, then have enrolled users re-enrol (support-assisted). A dual-key re-encryption job is open work ([../security/authentication.md](../security/authentication.md)) | An enrolled test user signs in with a TOTP code |
| Database passwords (`payzen_app`, `payzen_migrator`, `payzen_backup`) | New password or new role, update `DATABASE_URL` / `DIRECT_DATABASE_URL` / `BACKUP_DATABASE_URL`, redeploy, then revoke | `/health/ready` database ok; next migration or Backup run green |
| `METRICS_TOKEN` | API, scraper token file and GitHub environment secret together; scrapes and deploy verification fail in between | Scrape target up; `payzen_build_info` read by the next deploy |
| `REDIS_URL` password | Limits fall back to per instance during the switch | `redis: ok` in readiness; `PayzenRateLimitFallback` not firing |
| `DEPLOY_HOOK_URL` | Regenerate at the provider; the old hook stops working at once | Next staging deploy reaches "verify" |
| Backup storage keys | New bucket-scoped key; run Backup manually before revoking the old one | Backup run green, upload verified |
| `SENTRY_DSN` | New client key, then delete the old | A test error appears in Sentry |
| Provider keys (Resend, CoinGecko, RPC, TronGrid, LI.FI, Expo) | New key, update, redeploy, revoke | The feature works on staging (email code arrives, prices load, RPC health ok) |
| `COINGECKO_API_KEY` (web server) | Web runtime env only; never in a client bundle | Market pages load |
| GHCR pull token (platform) | `read:packages` only | Platform pulls the next image |
| GitHub tokens of people | Personal; revoke on departure | — |

Public values that are **not** secrets and need no rotation: `EXPO_PUBLIC_*`, `NEXT_PUBLIC_*`, the
WalletConnect project id (visible in the app by design).

## After rotating `SESSION_SECRET` or a database credential because of a leak

Invalidate sessions as well (delete `user_sessions` rows, or revoke by family), because an attacker
may already hold session tokens. Tell users they will need to sign in again.

## Rotation log

| Date | Secret | Environment | Reason | Verified | By |
| --- | --- | --- | --- | --- | --- |
| _none yet_ | | | | | |
