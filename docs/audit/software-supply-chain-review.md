# Software supply chain review

Phase 7, 2026-12-09. Covers where third-party code and images come from, how they are checked, how
PAYZEN's own artifacts are built and traced, and what is still open. Evidence was produced on the
development machine on 2026-12-09 unless a GitHub run is named.

## Inventory

| Input | Source | How it is fixed | Checked by |
| --- | --- | --- | --- |
| Backend npm packages | npm registry | `package-lock.json` (640 entries), `npm ci` only | npm audit (CI), OSV-Scanner, license policy, registry signatures |
| Web npm packages | npm registry | `package-lock.json` (531 entries), `npm ci` only | same |
| Mobile npm packages | npm registry | `package-lock.json` (1,134 entries), `npm ci` only | same; EAS build config allow-list |
| GitHub Actions | GitHub | **all 41 `uses:` references pinned to a full commit SHA** (version in a comment) | review on change |
| Scanner images | GHCR | gitleaks and OSV-Scanner pinned **by digest** | — |
| Base images | Docker Hub | `node:${NODE_VERSION}-bookworm-slim` **by tag** (P7-09) | Trivy on built images |
| Compose / ops images | Docker Hub | `postgres:18-bookworm`, `redis:8-alpine`, Prometheus, Alertmanager, Pushgateway, Grafana, Loki, Alloy by version tag | local use only |
| Mobile native build | Expo EAS (cloud) | `eas.json` profiles; public env allow-listed in CI | no store or preview build produced in Phase 7 |

PAYZEN publishes two artifacts: `ghcr.io/jenishpatel01/payzen-api:<sha>` and
`ghcr.io/jenishpatel01/payzen-migrate:<sha>`. The web app has a Dockerfile and is built and scanned
in CI, but Release does not publish it.

## Checks run on 2026-12-09

| Check | Result |
| --- | --- |
| `npm audit` (all and `--omit=dev`) for backend, web and mobile | 0 advisories at every severity in all six runs |
| OSV-Scanner over the three lockfiles | "No issues found" (2,305 lockfile entries) |
| `npm audit signatures` | backend 573, web 454, mobile 1,410 packages with verified registry signatures; 201 / 150 / 374 with verified provenance attestations; no invalid signatures reported |
| License policy (`ops/security/check-licenses.mjs`) | passed: 2,650 packages, 6 documented exceptions in use |
| gitleaks over the full history (550 commits) | no leaks found |
| GitHub, `main` at 2026-12-08 16:27 UTC | CI, Security scan (Semgrep, OSV, licenses), Secret scan and Release all `success` |

## How builds are controlled

- **Dependencies:** `npm ci` refuses to run if the lockfile and `package.json` disagree. Lockfile
  `integrity` hashes are checked on install. Lifecycle scripts **do run** in CI and in the image
  builds (Prisma needs them); the jobs that only need code (`backup.yml`, the signer contract
  install, Playwright driver) use `--ignore-scripts`.
- **CI permissions:** every workflow defaults to `contents: read`. Only the image job in
  `release.yml` has `packages: write`. Deploy jobs get `packages: read` and environment secrets.
  See [production-release-governance](../release/production-release-governance.md#least-privilege-ci).
- **Images:** built by `release.yml` from the commit that passed CI on a push to `main`, tagged with
  that full SHA, with `RELEASE=<sha>` baked in (served as `payzen_build_info`). The API image has
  BuildKit provenance and an SBOM attached. The migration image has neither.
- **Image scanning:** Trivy scans the API and web images in CI and fails on fixable CRITICAL
  findings only.
- **Release checks:** `verify-release.sh` refuses a candidate that is not a 40-character SHA on
  `main` with a green CI run and both images published.

## Findings

| ID | Severity | Finding | State |
| --- | --- | --- | --- |
| P7-08 | LOW | Deploys reference images by mutable tag (`:<sha>`), not by digest. Anyone with `packages: write` could re-push a tag between verification and deploy. | Fix on `phase-7/release-governance`: digest resolved at verification, enforced for migrations and re-checked before the deploy hook |
| P7-09 | LOW | Base images are pulled by tag, so a rebuild of the same commit can pick up a different base. | Open. Pin `node:*-bookworm-slim` by digest and update it deliberately |
| SC-1 | LOW | No automated dependency update (no Dependabot or Renovate configuration). Advisories are caught by the weekly scan, but fixes are manual. | Open |
| SC-2 | LOW | GitHub dependency review is skipped (the API returns 403 for this private repository on its plan). CI `npm audit` fails only on CRITICAL; OSV-Scanner fails on any advisory but runs on push and weekly, not as a required PR check. | Open: make OSV a required check once branch protection is available |
| SC-3 | LOW | Images are not signed (no cosign / Sigstore), and the migration image has no provenance or SBOM. Traceability depends on GHCR access control and the SHA tag. | Open |
| SC-4 | INFO | Lifecycle scripts of 2,000+ transitive packages run during builds. Mitigated by the lockfile, signature verification and scanning, not eliminated. | Accepted for now |
| SC-5 | INFO | GitHub secret scanning and push protection are unavailable on this private repository's plan. gitleaks covers it in CI. | Plan limitation |
| SC-6 | INFO | Mobile binaries are built on Expo's infrastructure. No build has been produced or reviewed for a release. | Review once a store build exists |

No compromised or typosquatted package was found. That is a statement about the checks above, not
a guarantee: scanners only know published advisories.

## Before production

1. Merge the P7-08 change and pin base images by digest (P7-09).
2. Add Dependabot or Renovate for npm, GitHub Actions and Docker, with grouped weekly PRs.
3. Make CI, Security scan and Secret scan required checks on `main` (needs branch protection,
   [P7-07](phase-7-security-assessment.md)).
4. Sign the API and migration images (cosign keyless from the Release workflow) and verify the
   signature at deploy.
