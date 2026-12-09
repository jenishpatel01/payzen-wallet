# Phase 7 final report

PAYZEN Wallet, security audit preparation and production readiness verification. 2026-12-09.

**In one paragraph:** Phase 7 found and fixed one HIGH and one MEDIUM issue, plus two LOW, each with
a test that failed before the fix. It then assembled the package an external auditor needs and
verified what actually exists outside the repository. The answer is: CI and the container registry,
and nothing hosted. Backup and restore work in an isolated drill. Releases can now be pinned to
verified image digests. The legal and operational questions that only people can answer are written
down. **PAYZEN is not ready for production, real funds or mainnet. No external audit has taken
place, and no regulatory approval exists.** `ALLOW_MAINNET=false` is unchanged and nothing was
deployed.

## Classifications used

VERIFIED AND COMPLETE · IMPLEMENTED BUT NOT EXTERNALLY VERIFIED · PARTIALLY COMPLETE ·
NOT IMPLEMENTED · REQUIRES EXTERNAL AUDITOR · REQUIRES LEGAL OR REGULATORY REVIEW ·
BLOCKED BY MANUAL CONFIGURATION

## 1. Security re-audit findings

Full detail: [phase-7-security-assessment.md](phase-7-security-assessment.md). No CRITICAL findings.

| ID | Severity | Finding | Classification |
| --- | --- | --- | --- |
| P7-04 | HIGH | Mobile WalletConnect could sign EIP-712 typed data for mainnet or for no chain | IMPLEMENTED BUT NOT EXTERNALLY VERIFIED (fixed, test failed before and passes after) |
| P7-01 | MEDIUM | Change-password and deactivation password checks bypassed the sign-in lockout | IMPLEMENTED BUT NOT EXTERNALLY VERIFIED (fixed, tests) |
| P7-05 | MEDIUM | Swap router and approval spender not allow-listed | NOT IMPLEMENTED (mainnet blocker; no testnet exposure) |
| P7-06 | MEDIUM | Admin actions need no second factor or recent sign-in | NOT IMPLEMENTED |
| P7-07 | MEDIUM | `main` unprotected; production approval gate unavailable on the plan | BLOCKED BY MANUAL CONFIGURATION |
| P7-02 | LOW | Concurrent refreshes forked a session | IMPLEMENTED BUT NOT EXTERNALLY VERIFIED (fixed, test) |
| P7-03 | LOW | Response timing revealed registered emails | PARTIALLY COMPLETE (registration fixed; reset and resend open) |
| P7-08 | LOW | Deploys by tag, not digest | IMPLEMENTED BUT NOT EXTERNALLY VERIFIED (PR #30; small residual gap at the hosting hook) |
| P7-09 | LOW | Base images by tag | NOT IMPLEMENTED |
| P7-10 | LOW | Anyone knowing an email can pause its sign-in for 15 minutes | NOT IMPLEMENTED (accepted-risk candidate) |
| P7-11 | INFO | Alerts reach nobody; backups and staging off | BLOCKED BY MANUAL CONFIGURATION |
| P7-12 | INFO | Areas reviewed with no new issue | — |

Theoretical concerns are labelled as such in the assessment and were not counted as confirmed.
Phase 5 findings still open are tracked in [remediation-tracker.md](remediation-tracker.md).

## 2. External audit preparation

**REQUIRES EXTERNAL AUDITOR.** The package is in this folder ([README.md](README.md)):

- system architecture
- security assessment
- threat model changes
- wallet, smart-contract, API (108 endpoints) and infrastructure reviews
- supply chain review
- test evidence
- known limitations
- remediation tracker
- an engagement checklist ([external-audit-checklist.md](external-audit-checklist.md))

No auditor has been contacted or engaged.

## 3. Blockchain and smart-contract assessment

**VERIFIED AND COMPLETE** for the inventory: PAYZEN deploys and owns **no** smart contracts
([smart-contract-review.md](smart-contract-review.md)). It calls external contracts:

- Circle testnet USDC
- Nile USDT
- Permit2, address pinned
- LI.FI routers, **not** allow-listed (P7-05)

Client chain ids are pinned to testnets, and the server re-verifies every signed transaction
against its intent. Live confirmation exists for native transfers on Sepolia, Nile and Devnet
(local, 2026-12-08). Token transfers and the other networks are not live-tested.

## 4. Infrastructure verification

From [production-infrastructure-verification.md](production-infrastructure-verification.md), 24 items:

| Classification (infrastructure scale) | Items |
| --- | --- |
| CONFIGURED AND VERIFIED | CI/CD permissions, container registry (GHCR) |
| PARTIALLY CONFIGURED | GitHub environments (`staging` only, empty), RPC providers (public endpoints) |
| IMPLEMENTED BUT NOT CONFIGURED | Redis, monitoring, logging, error tracking, email, push |
| BLOCKED BY EXTERNAL REQUIREMENTS | Branch protection, production deployment protection |
| NOT CONFIGURED | Hosting (API, web), production and staging databases, PITR, backup storage, encryption keys in a secret store, DNS, TLS, domain configuration, alert delivery, mobile distribution |

In report terms: **BLOCKED BY MANUAL CONFIGURATION.** There is no hosted environment of any kind.
Security of the design is reviewed in [infrastructure-security-review.md](infrastructure-security-review.md).

## 5. Backup and disaster-recovery evidence

**BLOCKED BY MANUAL CONFIGURATION** for production. **Verified locally** for the mechanism
([disaster-recovery-verification.md](disaster-recovery-verification.md)).

Drill, 2026-12-09, isolated containers:

- A 76 MB synthetic database (36 tables, 124,267 rows) was backed up by the read-only role and
  encrypted (12 MB archive).
- The archive was uploaded to a local S3-compatible server, verified, fetched, and restored into a
  new database in **2.7 s**.
- Row counts equalled the manifest for all 36 tables. Migration status was clean.
- The API served sessions and history that existed before the backup.
- Writable role, missing or wrong passphrase, tampered archive and non-empty target were all refused.

**PITR is not configured and is not claimed.** No backup is being taken today, and no hosted drill
has run.

## 6. Regulatory and compliance assessment

**REQUIRES LEGAL OR REGULATORY REVIEW.** See [../compliance/](../compliance/regulatory-assessment.md).

**India**
- PMLA VDA service-provider regime: whether PAYZEN is in scope is the central question (L-1).
- DPDP Act and Rules 2025: applies; most obligations are reported to start 13 May 2027.
- CERT-In 6-hour reporting and 180-day logs: likely applicable.
- Tax, RBI/FEMA and ASCI were also reviewed.

**Other jurisdictions:** EU (MiCA, GDPR), US (FinCEN, OFAC), UK (FCA registration, financial
promotions), FATF and app stores.

**Legal requirements today**
- Privacy notice (placeholder now)
- Erasure (scrubbing not built)
- Grievance contact
- Age approach
- Data processing agreements

15 decisions for counsel are listed ([../compliance/external-legal-review.md](../compliance/external-legal-review.md)).
No counsel has been engaged.

## 7. Operational readiness

**PARTIALLY COMPLETE** for procedures; **NOT IMPLEMENTED** for people.

Written:
- 20 go-live gates with closing evidence
- on-call runbook covering all 29 alerts
- escalation roles and external reporting clocks
- secret rotation
- dependency map with single points of failure

No one is on call. No contact sheet exists, and nothing has been rehearsed on hosted infrastructure.
There is no built-in way to pause transactions.

## 8. Release governance

**PARTIALLY COMPLETE.** See [../release/production-release-governance.md](../release/production-release-governance.md).

In place:
- 10-step process
- least-privilege CI
- 41 actions pinned by SHA
- images tagged with and carrying the commit SHA
- deploys only of `main` commits with green CI
- identity verified after every deploy

Since PR #30, releases migrate and deploy only the image digests that were verified and shown to
the approver. Tested against the real GitHub API and GHCR.

**BLOCKED BY MANUAL CONFIGURATION:** branch protection and required reviewers (GitHub plan). Deploy
production therefore refuses to run.

## 9. Supply-chain review

**PARTIALLY COMPLETE.** See [software-supply-chain-review.md](software-supply-chain-review.md).

Clean:
- npm audit: 0 advisories in all six runs
- OSV-Scanner: no issues in 2,305 lockfile entries
- registry signatures: no invalid
- licence policy: passed
- gitleaks: clean on 585 commits across all branches

Open:
- base images by tag (P7-09)
- no automated updates (SC-1)
- dependency review unavailable on the plan (SC-2)
- unsigned images (SC-3)

## 10. Tests executed and actual results

Full list with commands: [test-evidence.md](test-evidence.md). Every check passed. **No test was
weakened, skipped or deleted to pass.** One mobile assertion changed from expecting a warning to
expecting a refusal, which is the P7-04 fix.

| Area | Result |
| --- | --- |
| Backend (branch with fixes) | typecheck ✓, lint ✓, `prisma validate` ✓, migration gate 0 blocking; **464 passed, 3 skipped** (38 files); the 3 Redis tests then **passed** against a throwaway Redis |
| Phase 7 reproduction | 5 of 6 new tests failed on unchanged code and 6 of 6 pass after; P7-04 test failed before and passes after |
| Web | typecheck ✓, lint ✓ (1 existing warning, fixed in #32), **47 passed**, production build ✓ |
| Mobile | typecheck ✓, lint ✓, **51 passed** |
| GitHub CI on PR #25 | all jobs pass, including browser E2E and the Compose smoke test (dependency review skipped: plan) |
| Docker | API, migration and web images build (web includes `next build`); run as uid 10001; npm absent at runtime; Compose files refuse to start without required secrets and are valid with them |
| Security scans | gitleaks, npm audit, OSV, signatures, licences: clean |
| Monitoring config | promtool config, 29 rules, rule unit tests, amtool: valid |
| Backup and restore | isolated drill passed, 6 refusal paths verified |
| Release scripts | shellcheck and actionlint clean; digest checks tested against GHCR |

Phases 1–6 functionality is intact. The full backend, web and mobile suites and the browser E2E pass
with the Phase 7 changes.

## 11. Git branches, commits and PRs

All from `main` at `9d813d6`. Commits follow Conventional Commits. History was not rewritten, and
**nothing has been merged**.

| Branch | PR | Commits | Content |
| --- | --- | --- | --- |
| `phase-7/security-audit-preparation` | [#25](https://github.com/jenishpatel01/payzen-wallet/pull/25) | 14 | P7-01–04 fixes and tests, auditor package |
| `phase-7/backup-disaster-recovery` | [#26](https://github.com/jenishpatel01/payzen-wallet/pull/26) | 2 | Restore drill record |
| `phase-7/infrastructure-verification` | [#27](https://github.com/jenishpatel01/payzen-wallet/pull/27) | 4 | Infrastructure verification, infrastructure security, supply chain |
| `phase-7/compliance-readiness` | [#28](https://github.com/jenishpatel01/payzen-wallet/pull/28) | 6 | Regulatory, data protection, controls, counsel questions |
| `phase-7/operational-readiness` | [#29](https://github.com/jenishpatel01/payzen-wallet/pull/29) | 4 | Readiness gates, on-call, escalation, rotation, dependencies |
| `phase-7/release-governance` | [#30](https://github.com/jenishpatel01/payzen-wallet/pull/30) | 5 | Digest-pinned deploys (P7-08), governance |
| `phase-7/final-audit-report` | this PR | 4 | Test evidence, scorecard, this report, docs index |

**Merge order:**
1. #25 first, because the other documents link to it.
2. #26–#30 in any order.
3. This PR last.

## 12. Outstanding external requirements

Nothing below was created, purchased or requested.

| Requirement | Owner |
| --- | --- |
| GitHub plan or visibility that allows branch protection and environment reviewers | Project owner |
| Hosting (API, web), staging and production databases with PITR, Redis | Project owner |
| Backup storage at a second provider with versioning or object lock | Project owner |
| Monitoring, log service, uptime monitor, backup heartbeat; one alert delivered to a person | Project owner |
| Domain, DNS, TLS | Project owner |
| Email provider, 2+ RPC providers per network, CoinGecko key, Expo push credentials | Project owner |
| External security audit and penetration test | Auditor (not engaged) |
| Legal review: decisions L-1 to L-15 | Counsel (not engaged) |
| Named on-call people and contact sheet | Project owner |
| WalletConnect licence decision (F-21 / L-15) | Project owner with counsel |

## 13. Critical blockers before production

1. No hosted environment: staging, production, database, backups, monitoring (P7-11).
2. No protected release path: branch protection and the approval gate are blocked by the plan (P7-07).
3. No one is on call, and no alert reaches a person.
4. No hosted restore drill and no PITR.
5. Legal status unknown: L-1 (PMLA VDA service provider), L-3 (CERT-In), L-14 (operating entity);
   the privacy notice is a placeholder.
6. Admin actions without MFA or recent auth (P7-06).

**Before mainnet,** in addition to the blockers above:
- an external audit, with its findings remediated
- P7-05 (swap router allow-list)
- balance quorum across RPC providers
- every blocking legal decision answered

## 14. Final readiness recommendation

**Do not launch to production, and do not enable mainnet or real funds.**

**Recommended next steps, in order:**
1. Review and merge the Phase 7 PRs (#25 first).
2. Decide the GitHub plan question.
3. Stand up staging with monitoring that pages a real person, and enable backups.
4. Close the Phase 6 beta blockers (B2–B6) for a private testnet beta.
5. In parallel, engage an external security auditor with this package, and counsel with the
   compliance documents.

Production with real funds should be reconsidered only after the audit report is remediated and
the blocking legal decisions are made.

Phase 7 completion does not authorise a production launch or mainnet activation. Phase 8 has not
been started.
