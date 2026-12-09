# External audit checklist

For engaging an independent application-security and blockchain-security firm. Ticked items are
done in the repository; unticked items need the project owner or the auditor. Nothing here has been
reviewed by an external party yet.

## Before requesting quotes

- [x] Auditor package in this folder (architecture, threat model, wallet, API, blockchain,
      infrastructure, findings, evidence, limitations).
- [x] Scope proposal: [../security/audit-readiness.md](../security/audit-readiness.md#proposed-audit-scope).
- [x] Every known finding listed with status ([remediation-tracker.md](remediation-tracker.md)); no
      finding hidden or downgraded to pass a gate.
- [ ] Decide the engagement type: source-code review + application penetration test (web, API,
      mobile), with a wallet/signing focus. A smart-contract audit is **not** needed: PAYZEN owns no
      contracts.
- [ ] Fix or explicitly accept the open MEDIUM findings or put them in scope. P7-05 and P7-06 are fixed
      on branch `phase-7/security-remediation` (merge it first); P7-07 is open.
- [ ] Freeze a commit for the review and tag it (`audit-YYYY-MM-DD`); later changes go through a
      fix-review round.

## Environment the auditor needs

- [ ] A **staging** deployment reachable over HTTPS (does not exist yet:
      [production-infrastructure-verification.md](production-infrastructure-verification.md)).
- [ ] Test accounts: two users (for IDOR), one with two-step verification on, one `SUPPORT`, one
      `ADMIN`. Created by the owner in staging, credentials shared through a password manager, never
      in tickets or email.
- [ ] Testnet funds on each network in scope (faucets need a person).
- [ ] Mobile builds: an iOS TestFlight build and an Android APK pointed at staging (not built yet).
- [ ] Read access to the repository at the frozen commit (a separate GitHub account for the auditor,
      removed after the engagement).
- [ ] Rules of engagement: allowed targets (staging only), rate limits they may trip, contact for
      emergencies, no social engineering of real users, no production testing.

## What to give the auditor (no secrets)

| Item | Location |
| --- | --- |
| Architecture and data flows | [system-architecture.md](system-architecture.md) |
| Threat model | [threat-model.md](threat-model.md), [../security/threat-model.md](../security/threat-model.md) |
| Findings so far | [phase-7-security-assessment.md](phase-7-security-assessment.md), [../security/security-findings.md](../security/security-findings.md) |
| Endpoint inventory | [api-security-review.md](api-security-review.md#endpoint-inventory); OpenAPI: `docs/openapi.json` |
| Database schema | `backend/prisma/schema.prisma`, migrations |
| Blockchain inventory | [smart-contract-review.md](smart-contract-review.md) |
| Test evidence | [test-evidence.md](test-evidence.md) |
| Dependencies | lockfiles; [software-supply-chain-review.md](software-supply-chain-review.md) |
| Infrastructure | [infrastructure-security-review.md](infrastructure-security-review.md) |

Never share: `.env` files, `SESSION_SECRET`, `MFA_ENCRYPTION_KEY`, `BACKUP_PASSPHRASE`, database
URLs, provider keys, user data, or anyone's recovery phrase. Staging secrets are rotated after the
engagement.

## During and after

- [ ] Triage each reported issue into [remediation-tracker.md](remediation-tracker.md) with the
      auditor's ID and severity (keep their severity; add ours only as a note).
- [ ] Fix, then ask the auditor to **re-test** the fixes; record which ones they confirmed.
- [ ] Publish the auditor's report only with their permission, and only claim what it says
      (for example "issues X–Y re-tested as fixed on commit Z"), never "audited and secure".
- [ ] Repeat for any change to signing, key storage, authentication or the release pipeline before
      mainnet.
