# Production readiness scorecard

Phase 7, 2026-12-09. A factual state per category. **There are no percentages or scores.** Each
category has a required piece of evidence. It is complete only when that evidence exists for the
real environment. Documentation alone never makes a category complete.

"Responsible party" names a role. The only person known is the project owner (the repository
owner). No team members, auditors or counsel have been named or engaged.

## Classifications

| Classification | Meaning |
| --- | --- |
| VERIFIED AND COMPLETE | The required evidence exists |
| IMPLEMENTED BUT NOT EXTERNALLY VERIFIED | Built and tested internally; no independent party has checked it |
| PARTIALLY COMPLETE | Some of the required evidence exists; named parts are missing |
| NOT IMPLEMENTED | Does not exist |
| REQUIRES EXTERNAL AUDITOR | Can only be closed by an independent security review |
| REQUIRES LEGAL OR REGULATORY REVIEW | Can only be closed by counsel or a regulator |
| BLOCKED BY MANUAL CONFIGURATION | Code is ready; needs accounts, a plan change, purchases or people |

## Overall

| Question | Answer |
| --- | --- |
| Ready for real funds or mainnet? | **No.** `ALLOW_MAINNET=false` stays |
| Ready for production? | **No.** No hosted environment exists |
| Ready for a private testnet beta? | **No.** Phase 6 blockers B2–B6 remain open ([../release/beta-readiness.md](../release/beta-readiness.md)) |
| Has an external audit passed? | **No external audit has taken place** |
| Any regulatory approval? | **None.** No counsel engaged, no regulator contacted |

## Required categories

| Category | Required evidence | Status | Evidence | Outstanding work | Responsible party |
| --- | --- | --- | --- | --- | --- |
| Wallet security | Signing and recovery validation | IMPLEMENTED BUT NOT EXTERNALLY VERIFIED | Keys and phrases never leave the device (code review, [wallet-security-review.md](wallet-security-review.md)); web sign-up, wallet creation, recovery and refusals covered by browser E2E on every PR; native transfers signed and confirmed on Sepolia, Nile and Devnet (2026-12-08, local); P7-04 fixed (mobile typed data limited to session testnets) | Mobile on a device: sign-in and wallet recovery worked in Expo Go on one iPhone (2026-12-08, reported by the owner), but no preview build, no send from the phone and no Android run (B5); independent review; web vault is password-based (F-07, accepted) | Project owner; external auditor (not engaged) |
| Application security | Security assessment and tests | IMPLEMENTED BUT NOT EXTERNALLY VERIFIED | [phase-7-security-assessment.md](phase-7-security-assessment.md): P7-01–04 fixed with regression tests; 108 endpoints reviewed; 464 backend tests incl. 8 security integration suites; Semgrep, OSV, gitleaks clean | P7-05 (swap router allow-list), P7-06 (admin MFA), P7-03 remainder, P7-10; penetration test | Project owner; external auditor |
| Smart contracts | Relevant contract review | VERIFIED AND COMPLETE (no owned contracts) | PAYZEN deploys and owns **no** contracts ([smart-contract-review.md](smart-contract-review.md)); external contracts it calls are listed (USDC, USDT, Permit2 pinned, LI.FI routers) | External contract risk stays: LI.FI routers not allow-listed (P7-05) | Project owner |
| Infrastructure | Verified hosted services | BLOCKED BY MANUAL CONFIGURATION | Images build and run as non-root (2026-12-09); Compose smoke test green in CI; GHCR publishing verified | Every hosted service ([production-infrastructure-verification.md](production-infrastructure-verification.md)) | Project owner |
| Database | Production configuration | BLOCKED BY MANUAL CONFIGURATION | Schema validates; 13 migrations pass the safety gate (0 blocking); role design (app / migrator / read-only backup) | No production database, roles, encryption at rest, PITR or network rules | Project owner |
| Backups | Successful external restore drill | BLOCKED BY MANUAL CONFIGURATION | **Isolated local** drill: 124,267 rows restored and matched in 2.7 s; tamper, wrong-key and writable-role refusals ([disaster-recovery-verification.md](disaster-recovery-verification.md)) | Storage, `BACKUPS_ENABLED`, hosted drill, PITR. **The required evidence (an external drill) does not exist** | Project owner |
| Monitoring | Verified alert delivery | BLOCKED BY MANUAL CONFIGURATION | 29 alert rules valid and unit-tested; Alertmanager config valid (2026-12-09) | Scrape target and receivers. **No alert has reached a person** | Project owner; on-call (not named) |
| Authentication | MFA / session validation | IMPLEMENTED BUT NOT EXTERNALLY VERIFIED | MFA, session, mobile-session, authorization and Phase 7 regression suites pass (114/114 in the focused run, full suite green); P7-01 and P7-02 fixed | P7-03 remainder, P7-10 targeted lockout, passkeys, admin MFA (P7-06) | Project owner |
| Performance | Phase 6 test evidence | PARTIALLY COMPLETE | k6 profiles and lab baselines on one Starter-sized instance ([../release/performance-baselines.md](../release/performance-baselines.md)) | Run against staging | Project owner |
| Compliance | Legal and regulatory review | REQUIRES LEGAL OR REGULATORY REVIEW | Assessment, data inventory, controls and 15 questions for counsel ([../compliance/](../compliance/external-legal-review.md)) | Every decision, first L-1 (PMLA VDA service provider status) and L-14 (operating entity); privacy notice is a placeholder | Project owner; counsel (not engaged) |
| Operations | Incident and recovery procedures | PARTIALLY COMPLETE | On-call runbook, escalation, secret rotation, dependency map, go-live gates ([../operations/](../operations/production-readiness.md)); rollback scripts tested locally | **No people named**; nothing rehearsed on hosted infrastructure; no transaction kill switch; reporting routes not prepared | Project owner |
| Release process | Protected deployment pipeline | BLOCKED BY MANUAL CONFIGURATION | Least-privilege CI, SHA-tagged images, deploy only of `main` commits with green CI; digest pinning (#30, tested against GHCR); production workflow **refuses** to run without required reviewers | Branch protection and required reviewers unavailable on the current GitHub plan (P7-07); image signing | Project owner (plan decision) |

## Additional categories

| Category | Status | Evidence | Outstanding work |
| --- | --- | --- | --- |
| Mobile app | PARTIALLY COMPLETE | Typecheck, lint, 51 tests; sign-in and wallet recovery in Expo Go on one iPhone (2026-12-08) | Preview/store build, send from a phone, Android |
| Software supply chain | PARTIALLY COMPLETE | 0 advisories, signatures verified, licences checked, 41 actions SHA-pinned, gitleaks clean on 585 commits across all branches | Base images by digest (P7-09), automated updates (SC-1), image signing (SC-3) |
| Data protection | PARTIALLY COMPLETE | Minimal collection, truncated IPs, redacted logs, retention job | Privacy notice, scrubbing after deactivation, grievance contact, age approach (DP-1–DP-4) |
| Independent assurance | REQUIRES EXTERNAL AUDITOR | Auditor package ([README.md](README.md), [external-audit-checklist.md](external-audit-checklist.md)) | Engagement, report, remediation |

## What changes the answers

- **Private testnet beta:** close B2–B6. That needs a staging environment, monitoring with a real
  receiver, hosted rollback and restore rehearsals, a mobile preview build on two phones, and named
  people.
- **Production (testnet-only service):** the above, plus the GitHub plan decision (P7-07), backups
  with PITR, P7-06, and counsel's answers to L-1, L-3, L-7 and L-14.
- **Mainnet / real funds:** all of the above, plus an external audit with its findings remediated,
  P7-05, balance quorum, and every blocking legal decision answered.
