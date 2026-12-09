# Operational controls

Phase 7, 2026-12-09. The controls a regulator, auditor or partner would expect from a wallet
operator, and where each one stands. "Implemented" means present in the repository and tested.
"Operating" means running in a hosted environment with a person responsible; **no control is
operating yet**, because there is no hosted environment and no named team.

Legal applicability of each area is in [regulatory-assessment.md](regulatory-assessment.md).

| Area | Control | State | Evidence / gap |
| --- | --- | --- | --- |
| Access control (users) | Argon2id passwords, lockout, two-step verification, session rotation with reuse detection, recent-auth for sensitive actions | Implemented | [../authentication.md](../authentication.md), Phase 7 fixes P7-01–03 |
| Access control (admins) | Role-based admin endpoints, audit-logged | Partly | No MFA or recent-auth requirement for admin actions (P7-06); no four-eyes approval |
| Access control (infrastructure) | Least-privilege DB roles, scoped storage keys, GitHub environments | Designed | Nothing hosted; no access review process |
| Change management | PRs, CI gates (tests, migration safety, drift, image scan), deploys only of CI-built images from `main` | Partly | No branch protection or required reviews (plan); production approval gate blocked (P7-07). See [../release/production-release-governance.md](../release/production-release-governance.md) |
| Logging and audit trail | Audit log for account, wallet, admin and payment actions; security events; structured logs with redaction | Implemented | No shipping or retention in place; 30-day target vs CERT-In 180 days (decision L-3) |
| Record keeping | Transactions and events never deleted by the retention job | Implemented | Retention periods for audit logs and security events not set (counsel) |
| Incident response | Severity levels, containment (stop transactions), rollback, breach notification steps | Documented | [../operations/incident-escalation.md](../operations/incident-escalation.md). No on-call people named; never exercised |
| Regulatory incident reporting | CERT-In 6-hour reporting; DPDP Board notification | **Missing** | Contacts and templates not prepared; applicability L-3 |
| Business continuity | Encrypted backups, restore tooling, rollback by SHA | Implemented, not operating | [../audit/disaster-recovery-verification.md](../audit/disaster-recovery-verification.md): no backups are being taken |
| Key management (server) | Secrets validated at boot, rotation procedures | Documented | [../operations/secret-rotation.md](../operations/secret-rotation.md); `MFA_ENCRYPTION_KEY` has no in-place rotation |
| Key management (users) | Non-custodial: keys on device only | Implemented | Users bear key loss; must be explained in the terms |
| Transaction safety | Intent verification before signing, server re-verification, chain pinning, `ALLOW_MAINNET=false`, Copilot risk warnings | Implemented | Swap router not allow-listed (P7-05) |
| Sanctions screening | — | **Missing** | No screening of destination addresses or users. Recommended even if not a VASP (L-4) |
| KYC / customer due diligence | — | **Not built, deliberately** | Only if counsel concludes PAYZEN is a reporting entity (L-1). Do not collect identity data before that |
| Suspicious activity reporting | — | **Missing** | Only if L-1 says PAYZEN is a reporting entity |
| Vendor management | Provider list in [../operations/service-dependency-map.md](../operations/service-dependency-map.md) | Partly | No contracts or data processing agreements (none of the services exist) |
| Customer complaints / grievance | — | **Missing** | Contact and process required under DPDP (DP-3) |
| User communication of risk | Testnet labels; placeholder terms and privacy pages | Partly | Placeholders must be replaced with counsel-reviewed text |
| Security testing | Unit, integration and E2E tests; SAST, dependency and secret scans in CI; Phase 5 and 7 internal reviews | Implemented | **No independent audit or penetration test** |
| Vulnerability disclosure | — | **Missing** | No `SECURITY.md` or bug bounty |

## Before any public or mainnet release

1. Counsel decisions L-1 to L-4 ([external-legal-review.md](external-legal-review.md)).
2. Named owners for incident response, regulatory reporting and grievances.
3. Admin MFA (P7-06), branch protection and the approval gate (P7-07).
4. A published vulnerability disclosure contact.
5. Sanctions screening, if counsel or the risk appetite requires it.
