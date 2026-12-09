# Known limitations and vulnerabilities (auditor view)

What an auditor should know before scoping. Product-level limitations for testers stay in
[../release/known-limitations.md](../release/known-limitations.md); this page adds the security and
assurance view as of 2026-12-09. (One line there is out of date: the app has since run on one
physical iPhone in Expo Go on 2026-12-08; sends from a phone, Android and store builds are still
untested.)

## Open security findings

| ID | Severity | Summary | Where |
| --- | --- | --- | --- |
| P7-07 | MEDIUM | No branch protection; production approval gate unavailable on the plan | [phase-7-security-assessment.md](phase-7-security-assessment.md#p7-07--medium--main-is-unprotected-and-the-production-gate-cant-be-configured-on-the-plan) |
| P7-08 | LOW | Deploy by image tag (fix proposed) | same, P7-08 |
| P7-09 | LOW | Base images by tag | same, P7-09 |
| P7-10 | LOW | Targeted sign-in pause, now for new devices only (trusted devices still sign in) | same, P7-10 |
| F-07 | MEDIUM (accepted) | Web vault protected by a password, not hardware | [../security/security-findings.md](../security/security-findings.md) |
| F-09 | MEDIUM (partial) | One RPC provider per network can lie | same |
| F-15 | INFO | No threat-intelligence feed configured | same |
| F-19 | INFO | No passkeys | same |
| F-21 | INFO (legal) | WalletConnect Community License above free thresholds | [../compliance/external-legal-review.md](../compliance/external-legal-review.md) |

P7-03, P7-05 and P7-06 are fixed on branch `phase-7/security-remediation` (see the
[remediation tracker](remediation-tracker.md)); they leave this list once that branch is merged.

## Assurance limits

- **No independent review has happened.** No penetration test, no external code audit, no
  certification. Everything in this folder is internal.
- **No owned smart contracts**, so no contract audit is applicable; external contracts are
  dependencies outside PAYZEN's control ([smart-contract-review.md](smart-contract-review.md)).
- **No hosted environment exists.** Every infrastructure, backup, monitoring and release control has
  been exercised only locally or in CI ([production-infrastructure-verification.md](production-infrastructure-verification.md)).
- **Live-network evidence is thin:** one native transfer each on Ethereum Sepolia, TRON Nile and
  Solana Devnet (2026-12-08), sent by a script using the mobile signing code; no token transfer, no
  WalletConnect session against a live dApp, no swap.
- **Mobile:** no end-to-end suite; Android build not completed locally; biometric binding untested
  outside Expo Go.
- **Load:** measured on one local machine (Phase 6); not on hosted infrastructure.
