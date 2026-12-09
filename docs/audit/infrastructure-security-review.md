# Infrastructure security review

Phase 7, 2026-12-09. Reviews the security of the infrastructure **design and code**: containers,
network exposure, secrets, database access, CI/CD and observability. No hosted environment exists
([production-infrastructure-verification.md](production-infrastructure-verification.md)), so
nothing here was observed on a real host. Every "verified" below means verified in the repository,
in a local container, or on GitHub.

## Summary

The repository contains a careful deployment design: non-root, read-only containers;
least-privilege database roles; secrets validated at boot and kept out of images; CI with read-only
defaults and SHA-pinned actions; a production deploy that refuses to run without an approval gate.
The weaknesses are about **what does not exist yet**. There is no branch protection, no approval
gate (plan limitation), no alert receiver and no backup storage. Deploys also reference mutable
tags.

## Review by area

| Area | What the code does | Verified how | Gaps |
| --- | --- | --- | --- |
| Container runtime | API and web run as uid 10001; app files root-owned; npm and corepack removed from runtime images; `HEALTHCHECK` on readiness | `backend/Dockerfile`, `frontend/Dockerfile`; images built in Phase 7 final verification ([test-evidence.md](test-evidence.md)) | Base images by tag (P7-09) |
| Container isolation (Compose reference) | `cap_drop: ALL`, `no-new-privileges`, `read_only: true` with `tmpfs` for `/tmp`, ports bound to `127.0.0.1` | `docker-compose.yml`; `docker compose config` | A hosting platform must provide the equivalent. Not verifiable until one is chosen |
| Network exposure | API serves only `/api/v1`. Swagger is off in production. `/metrics` exists only with `METRICS_TOKEN` (≥ 32 chars, compared as SHA-256 digests with `timingSafeEqual`). Health responses carry states only | `observability.module.ts`, `config/env.ts` | Metrics share the public hostname. A private network or IP allow-list at the platform would reduce exposure |
| TLS and browser transport | Production enforces secure `__Host-` cookies and HSTS (2 years, preload); CORS is an exact origin allow-list required at boot; web CSP with per-request nonce | `bootstrap.ts`, `config/env.ts`, `frontend/src/proxy.ts` | No certificate or DNS exists yet |
| Client IPs | `TRUST_PROXY` (hop count, default 0) decides which IP rate limits and audit logs see | `config/env.ts` | Must be verified on staging. Wrong values make every client share one IP bucket, or let clients spoof IPs |
| Rate limiting | Per IP and per account; shared through Redis when `REDIS_URL` is set, per instance otherwise | `test/integration/rate-limit.test.ts` (2 instances, Redis outage) | No hosted Redis. With 2+ instances and no Redis, limits multiply by the instance count |
| Database access | Three roles: `payzen_migrator` (DDL), `payzen_app` (DML only), `payzen_backup` (`pg_read_all_data`). Backup job refuses writable roles. Statement timeout 15 s, bounded pool, TLS via `sslmode` | [../environment.md](../environment.md#database-roles-least-privilege); backup refusal verified in the [DR drill](disaster-recovery-verification.md) | No hosted database. Encryption at rest and network ACLs depend on the provider |
| Secrets | Validated at boot (`SESSION_SECRET`, `MFA_ENCRYPTION_KEY` length; production refuses insecure settings); never echoed by workflows; database URLs passed to containers through the environment, not argv | [../secrets.md](../secrets.md); gitleaks full history clean (550 commits) | No secret store exists. `MFA_ENCRYPTION_KEY` cannot be rotated in place ([../security/authentication.md](../security/authentication.md)) |
| CI/CD | Default `contents: read`; `packages: write` only in the Release image job; all 41 action references pinned by SHA; deploy scripts come from `main`, not the release being deployed; production deploy checks for required reviewers before any secret is exposed | `.github/workflows/*`; runs on `9d813d6` | No branch protection (HTTP 403 on plan) and no approval gate (P7-07); tags not digests (P7-08) |
| Backups | Encrypted (AES-256-GCM) before upload, verified after upload, read-only source role, restore only into an empty target | Local drill ([disaster-recovery-verification.md](disaster-recovery-verification.md)) | No bucket, no versioning/object lock, schedule disabled |
| Logging | JSON logs; bodies, headers, cookies and query strings never logged; credential fields redacted; provider URLs scrubbed | `common/redact.ts` and its tests | No log shipping; CERT-In expects 180-day log retention for in-scope entities (see [../compliance/regulatory-assessment.md](../compliance/regulatory-assessment.md)); the documented target is 30 days |
| Alerting | 29 Prometheus rules with unit tests; Alertmanager routing | `promtool`, `amtool` (2026-12-09) | Receivers have no destinations: alerts reach nobody (P7-11) |
| Admin plane | Admin endpoints behind `RolesGuard`; actions audit-logged | Authorization matrix tests | No MFA or recent-auth requirement for admin actions (P7-06) |
| Key custody | The backend stores no private keys or recovery phrases | [wallet-security-review.md](wallet-security-review.md) | — |

## Findings

All of these appear in [phase-7-security-assessment.md](phase-7-security-assessment.md). None is
CRITICAL or HIGH for the current testnet-only state.

| ID | Severity | Summary |
| --- | --- | --- |
| P7-06 | MEDIUM | Admin actions do not require MFA or a recent sign-in |
| P7-07 | MEDIUM | No branch protection; production approval gate blocked by plan |
| P7-08 | LOW | Deploys by tag, not digest |
| P7-09 | LOW | Base images by tag |
| P7-11 | INFO | Alerting, backups and staging not connected |
| INF-1 | LOW | Log retention target (30 days) is shorter than CERT-In's 180 days, if PAYZEN is in scope. Decide with counsel; see the compliance documents |
| INF-2 | INFO | `/metrics` is reachable on the public API hostname (token-protected). Prefer a private scrape path once the platform allows it |

## Requires a hosted environment to verify

- TLS configuration and certificate renewal, HSTS on the web hostname.
- `TRUST_PROXY` against the real proxy chain.
- Platform isolation: read-only file system, dropped capabilities, private networking to the
  database and Redis.
- Database encryption at rest, network allow-list, PITR.
- Secret store access control and audit.
- An external penetration test of the deployed stack.
