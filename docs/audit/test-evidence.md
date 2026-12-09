# Test evidence

Every check run in Phase 7 and its actual result. Local runs used the development machine (Windows
11, Node 24, Docker Desktop 29.10.1, PostgreSQL 18) on 2026-12-09. GitHub runs are named by id.
**No test was weakened, skipped or deleted to obtain a pass.**

## Phase 7 fixes: before and after

| Test | On unchanged code | After the fix |
| --- | --- | --- |
| `backend/test/integration/phase7-findings.test.ts` (P7-01 ×4, P7-02, P7-03) | **5 failed**, 1 passed | 6 passed |
| `mobile/src/__tests__/walletconnect.test.ts` "refuses typed data for a network outside the session or this build's testnets (P7-04)" | **failed** ("did not throw") | passed (7/7 in the file) |
| Focused auth run: phase7-findings + auth, mfa, session-security, mobile-session, authorization-matrix | — | 114/114 passed |

The full backend suite was first run while the new test file already existed: 37 files passed and 1
failed, with 459 tests passed, 5 failed and 3 skipped. The 5 failures are the reproductions above.

One existing mobile assertion changed: for an unapproved chain it expected a **warning** and now
expects a **refusal**. That is the behaviour change P7-04 requires.

## Backend (branch `phase-7/security-audit-preparation`)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | ✓ |
| Lint | `npm run lint` | ✓ |
| Prisma schema | `npx prisma validate` | ✓ valid |
| Migration safety gate | `npm run db:check-migrations` | 13 migrations, **0 blocking**, 3 warnings (index changes in `20261208090000_approval_kinds`, already reviewed in Phase 6) |
| Unit, integration and security tests | `npx vitest run` | **38 files passed; 464 passed, 3 skipped** (547 s) |

The suite has 18 unit files and 20 integration files on PostgreSQL. 8 of the integration files are
security suites:
- auth
- authorization matrix
- MFA
- mobile session
- rate limit
- session security
- wallets security
- Phase 7 findings

The 3 skipped tests are the shared-Redis rate-limit tests (`describe.skipIf(!REDIS)` in `rate-limit.test.ts`): no Redis was running in the full local run. They were then run on their own against a throwaway Redis 8 container (`TEST_REDIS_URL`): **4 passed, 0 skipped**. CI runs them against its Redis service. Phase 7 skipped nothing.

## Web (frontend)

| Check | Result |
| --- | --- |
| `npm run typecheck` | ✓ |
| `npm run lint` | ✓, 0 errors, 1 warning (`<img>` in `components/ui/iphone.tsx`, already present on `main`). Fixed in PR #32: 0 warnings, 47 tests and the production build still pass |
| `npx vitest run` | **7 files, 47 passed** |
| Production build | ✓ inside the web Docker image build (`next build`, standalone output), see below. CI builds in backend mode on every PR |

## Mobile

| Check | Result |
| --- | --- |
| `npm run typecheck` | ✓ |
| `npm run lint` | ✓ |
| `npx jest` | **8 suites, 51 passed** |

## GitHub Actions

| Run | Result |
| --- | --- |
| PR #25 (all code changes): CI 48313560553, Security scan 48313560565, Secret scan 48313560560 | **success**: backend, web, browser E2E (production web build → API → Postgres), mobile, container images + Compose smoke test, monitoring config, Semgrep, OSV, licences, gitleaks. Dependency review skipped (unavailable for this private repository) |
| PRs #26–#30 | Same workflows; see each PR's checks |
| `main` `9d813d6`: CI, Security scan, Secret scan, Release (48108158102) | success; images published to GHCR |

## Containers and configuration

Built from `b8bf27c` (branch `phase-7/security-audit-preparation`, all Phase 7 code changes):

| Check | Result |
| --- | --- |
| `docker build --target runtime backend` (API) | ✓ 266 s, image runs as uid **10001**, npm absent, `/app` owned by root |
| `docker build --target migrate backend` | ✓ 72 s, uid 10001 |
| `docker build frontend` (web, runs `next build`, standalone output) | ✓ 116 s, uid 10001, npm absent |
| `docker compose config -q` (root, monitoring, logging) without secrets | root and monitoring **refuse**, naming `SESSION_SECRET`, `POSTGRES_PASSWORD` and `GRAFANA_ADMIN_PASSWORD` as missing (intended: required variables fail closed); logging valid |
| The same with throwaway generated values in the environment | all three valid |
| CI on PR #25: container images + Compose smoke test (stack up, health, API through web) | ✓ |

## Security scanning

| Check | Result |
| --- | --- |
| gitleaks v8.30.1, `.gitleaks.toml`, full history of **all branches** (`--log-opts=--all`) | 585 commits, **no leaks found** |
| `npm audit` and `npm audit --omit=dev` for backend, web and mobile | 0 advisories at every severity (6 runs) |
| OSV-Scanner over the three lockfiles | No issues found (2,305 entries) |
| `npm audit signatures` | backend 573, web 454, mobile 1,410 verified registry signatures; no invalid signatures |
| Licence policy (`ops/security/check-licenses.mjs`) | passed: 2,650 packages, 6 documented exceptions |

## Monitoring configuration

| Check | Result |
| --- | --- |
| `promtool check config prometheus.yml` | SUCCESS |
| `promtool check rules alerts.yml` | SUCCESS: 29 rules |
| `promtool test rules tests/alerts.test.yml` | SUCCESS |
| `amtool check-config alertmanager.yml` | SUCCESS (2 receivers, 1 inhibit rule) |

## Backup and restore

Isolated drill, see [disaster-recovery-verification.md](disaster-recovery-verification.md):
- Backup → encrypted upload → verify → fetch → restore into a new database took 2.7 s, with 36
  tables / 124,267 rows equal to the manifest.
- The API ran on the restored data.
- 6 refusal paths were verified.

## Release scripts (PR #30)

| Check | Result |
| --- | --- |
| shellcheck on `.github/scripts/*.sh` | clean |
| actionlint on all workflows | clean |
| `verify-release.sh` on `main` `9d813d6` against GitHub and GHCR | ✓; digests `sha256:29ab05d8…` (API), `sha256:678d5e74…` (migrations) |
| `verify-release.sh` on a commit not on `main` | refused |
| `deploy.sh` with a moved tag / with the matching digest / without a digest | stopped at `digest` / passed the check / refused |
| `migrate.sh` by digest / malformed / unknown / missing digest | ran / refused / failed / refused |

## Not tested in Phase 7

These were not tested, and none is claimed:
- anything on hosted infrastructure (none exists)
- a penetration test
- mobile on Android or as a preview/store build
- live token transfers
- load on staging
