# PAYZEN audit package

Prepared in Phase 7 (2026-12-09) for an **independent** security review. It is internal work:
**no external audit, penetration test, contract audit or certification has taken place**, and nothing
in this folder should be quoted as if one had.

Scope of the product: non-custodial wallet (web + mobile) and API, testnets only
(`ALLOW_MAINNET=false`), no hosted environment yet.

## Contents

| Document | What it answers |
| --- | --- |
| [system-architecture.md](system-architecture.md) | Components, trust boundaries, data flows, wallet lifecycle, signing and authentication architecture, data model |
| [phase-7-security-assessment.md](phase-7-security-assessment.md) | The Phase 7 security re-audit: findings P7-01…P7-12 with reproduction and status (this is the "security assessment" of the package) |
| [threat-model.md](threat-model.md) | What changed in the threat model since Phase 5 |
| [wallet-security-review.md](wallet-security-review.md) | Key storage, signing, import/recovery |
| [smart-contract-review.md](smart-contract-review.md) | No owned contracts; network inventory; external contract dependencies |
| [api-security-review.md](api-security-review.md) | Request pipeline, authorization model, all 108 endpoints |
| [infrastructure-security-review.md](infrastructure-security-review.md) | Containers, database, Redis, secrets, CI/CD, backups, monitoring |
| [production-infrastructure-verification.md](production-infrastructure-verification.md) | What is actually configured (nothing hosted yet) |
| [disaster-recovery-verification.md](disaster-recovery-verification.md) | Backup and restore drill evidence |
| [software-supply-chain-review.md](software-supply-chain-review.md) | Dependencies, licences, provenance, actions, base images |
| [test-evidence.md](test-evidence.md) | Every check run in Phase 7 and its result |
| [known-limitations.md](known-limitations.md) | Open findings and assurance limits |
| [remediation-tracker.md](remediation-tracker.md) | Status of every Phase 5 and Phase 7 finding |
| [external-audit-checklist.md](external-audit-checklist.md) | How to engage and run the external review |
| [production-readiness-scorecard.md](production-readiness-scorecard.md) | Factual readiness by category |
| [phase-7-final-report.md](phase-7-final-report.md) | Phase 7 summary and recommendation |

Some of these arrive through separate Phase 7 pull requests (infrastructure, backups, release
governance, final report); a link may not resolve until its pull request is merged.

Related: compliance ([../compliance/](../compliance/)), operations ([../operations/](../operations/)),
release governance ([../release/production-release-governance.md](../release/production-release-governance.md)),
Phase 5 security docs ([../security/](../security/)).

## Rules for this folder

- No secrets, private keys, user data or production credentials, ever.
- Every claim names the file, test or command it rests on.
- A finding's status changes only with evidence in the same pull request.
