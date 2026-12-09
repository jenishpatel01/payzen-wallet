# Production release governance

How a change reaches production, who can do what, and how a running release is traced back to its
source. Phase 7, 2026-12-09. Workflow details: [../deployment-setup.md](../deployment-setup.md).
Release checklists: [release-checklist.md](release-checklist.md). Rollback:
[rollback-plan.md](rollback-plan.md).

**Status:** the pipeline below is implemented and its scripts were tested against the real GitHub
repository and GHCR images. **No production release has ever happened.** Two controls cannot be
switched on with the repository's current GitHub plan: branch protection, and required reviewers
on the `production` environment. Without the second, **Deploy production refuses to run**. That is
intended: there is no unapproved path to production.

## The release process

| # | Step | Control | Enforced by |
| --- | --- | --- | --- |
| 1 | Work on a branch, never on `main`; Conventional Commits; one logical change per PR | Reviewable history | Convention (branch protection would enforce it, blocked by plan) |
| 2 | Open a PR with objective, scope, evidence, tests, security and operational impact, rollback and risks | Reviewer sees the full picture | Convention |
| 3 | CI on the PR: backend (typecheck, lint, migration safety gate, drift check, tests, build), web (+ browser E2E), mobile, container build + Trivy, monitoring config, Semgrep, OSV, licences, gitleaks full history | No untested code merges | `ci.yml`, `security-scan.yml`, `secret-scan.yml`. Not *required* checks until branch protection exists |
| 4 | Review and approval by someone other than the author | Four eyes on every change | **Not enforceable today** (plan). Until then the owner records the review in the PR |
| 5 | Merge to `main` (merge commit; history never rewritten) | Single source of releases | Convention |
| 6 | **Release** builds `payzen-api` and `payzen-migrate` from that commit after CI passes on the push, tags them with the full SHA, bakes `RELEASE=<sha>` into the API, and attaches provenance and an SBOM to the API image | Every image traces to one commit | `release.yml` (only job with `packages: write`) |
| 7 | **Staging** (when configured): resolve the digests, run migrations from the migration image **by digest**, deploy, wait until `payzen_build_info` reports the SHA three times in a row with readiness, then smoke checks | The same artifact is tested before production | `release.yml` → `migrate.sh`, `deploy.sh` |
| 8 | **Deploy production** with the full SHA. The verify job checks: SHA format, commit on `main`, CI green on a push for it, both images published. It resolves each image's digest and lists the bundled migrations for the approver | Only CI-built images of `main` commits are candidates | `deploy-production.yml` → `verify-release.sh`, `check-migrations.mjs` |
| 9 | **Approval** by a required reviewer of the `production` environment, who checks the SHA, digests and migrations in the summary. Production secrets are released to the job only after approval | Human gate before any production credential is used | GitHub environment protection. **Blocked by plan**; the workflow refuses to run without it |
| 10 | **Deploy**: record the serving release as the rollback target; migrate by digest; re-resolve the API tag and stop if its digest changed; call the hook; verify identity ×3 and smoke checks; watch for 30 minutes; write the release note | What was approved is what runs; failures name the stage and the rollback | `deploy-production.yml` → `migrate.sh`, `deploy.sh` |

**Rollback** is step 8–10 again with the previous SHA and `run_migrations=false`. The same checks
apply. Scripts always come from the workflow's commit on `main`, so an old release is deployed
with today's checks.

**Emergency changes** go through the same steps. There is no manual or local-build path to
production, and none should be added.

## Least-privilege CI

| Workflow | Default | Elevated (job) | Secrets |
| --- | --- | --- | --- |
| CI | `contents: read` | — | none |
| Security scan, Secret scan | `contents: read` | — | none |
| Release | `contents: read` | images: `packages: write`; staging: `packages: read`, `actions: read` | `staging` environment only |
| Deploy production | `contents: read` | verify: `actions: read`, `packages: read`; deploy: `packages: read` | `production` environment, **after approval** |
| Backup, Restore drill | `contents: read` | — | `backups` environment |
| Ops checks | `contents: read` | — | `RPC_URLS_JSON` (testnet URLs) |

All 41 third-party action references are pinned to full commit SHAs. `GITHUB_TOKEN` is the only
registry credential CI uses. Deploy hooks and database URLs never appear in logs: the hook is never
echoed, and URLs reach containers through the environment, not argv.

## Traceability and immutable artifacts

- **Source → image:** the image tag *is* the commit SHA. The API carries `RELEASE=<sha>` and exports
  it as `payzen_build_info{release}`, which every deploy reads back before it counts as done.
- **Image → content:** a GHCR tag can be re-pushed by anyone with write access to the package, so
  a tag is not immutable. A digest is. Since Phase 7 (P7-08):
  - `verify-release.sh` resolves each image's digest at verification and shows it to the approver
    (`image-digest.sh`).
  - `migrate.sh` runs the migration image **by that digest**. It refuses to run without one.
  - `deploy.sh` re-resolves the API tag right before the deploy hook and **stops if the digest
    changed**. It refuses to run without a verified digest.
- **Remaining gap:** the hosting hook receives the image **by tag** (provider compatibility). A
  re-push in the seconds between the re-check and the provider's pull is not detected. Close it by
  passing `repo@digest` if the chosen provider accepts it, and by signing images (SC-3 in
  [../audit/software-supply-chain-review.md](../audit/software-supply-chain-review.md)).
- **Web app:** Release does not publish a web image. A web deployment (e.g. Vercel) is traceable
  only through the provider's commit metadata. Decide this when hosting is chosen.
- **Mobile:** built by EAS from a SHA with the `preview` profile. Record the build number and SHA in
  the release note ([release-checklist.md](release-checklist.md)).

## Verification of the Phase 7 changes (2026-12-09)

| Test | Result |
| --- | --- |
| `verify-release.sh` against `main` `9d813d6` (real GitHub API and GHCR) | ✓ on main, CI green, images published; outputs `api_digest=sha256:29ab05d8…`, `migrate_digest=sha256:678d5e74…` (matches the digest recorded for Release run 48108158102) |
| `verify-release.sh` with a commit not on `main` | refused: "is not on main" |
| `deploy.sh` with a digest that doesn't match the tag | stopped at stage `digest`, nothing triggered; summary explains; hook URL absent from the summary |
| `deploy.sh` with the matching digest | passed the digest check, then failed at `trigger` (no hook server in the test, as intended) |
| `deploy.sh` / `migrate.sh` without a digest | refused |
| `migrate.sh` by digest | ran `image@sha256:…` |
| `migrate.sh` with a malformed or unknown digest | refused / failed with the migration-failure summary |
| shellcheck (all scripts), actionlint (all workflows) | clean |

These are local runs against real registries; the workflows themselves can't run end to end until
`staging` and `production` are configured.

## Open governance items

| Item | Blocker |
| --- | --- |
| Branch protection: required PR review and required checks on `main` | GitHub plan (P7-07) |
| Required reviewers on `production` | GitHub plan (P7-07) |
| Image signing and verification at deploy | Not built (SC-3) |
| Base images pinned by digest | Not done (P7-09) |
| Automated dependency updates | Not configured (SC-1) |
| Web artifact traceability | Hosting not chosen |
