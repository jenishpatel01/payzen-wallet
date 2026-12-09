# Operational production readiness

Phase 7, 2026-12-09. The operational gates PAYZEN must pass before production, each with the
**evidence** that closes it. A gate is not closed because a document or a workflow exists. It is
closed when the evidence column has been produced on the real environment and linked here.

Engineering and product items are in [../production-readiness.md](../production-readiness.md).
Infrastructure state is in [../audit/production-infrastructure-verification.md](../audit/production-infrastructure-verification.md).

**Current answer: not ready.** No hosted environment exists, nobody is on call, and no alert reaches
a person. `ALLOW_MAINNET=false` stays.

## Gates

| # | Gate | Evidence that closes it | State |
| --- | --- | --- | --- |
| O-1 | Staging exists, separate from production | Release deploys a SHA to staging; `payzen_build_info` shows it | Not started |
| O-2 | Production approval gate | `production` environment with required reviewers; one refused and one approved run | Blocked by GitHub plan |
| O-3 | Branch protection on `main` | Required PR review and required checks (CI, Security scan, Secret scan) | Blocked by GitHub plan |
| O-4 | Monitoring scrapes staging and production | Grafana/Prometheus target up for both | Implemented, not configured |
| O-5 | **An alert reaches a person** | A test page delivered and acknowledged, with the time recorded | Not configured |
| O-6 | Uptime checks on `app` and `api` | Monitor history | Not configured |
| O-7 | Logs shipped with retention decided (30 days, or 180 if CERT-In applies) | Query a request id from staging in the log service | Not configured |
| O-8 | Backups running | Two consecutive scheduled Backup runs green; heartbeat received | Not configured |
| O-9 | Hosted restore drill | Restore drill workflow run, logged in [../backup-and-recovery.md](../backup-and-recovery.md#drill-log), with measured RTO | Local drill only |
| O-10 | PITR | One point-in-time restore into a new database | Not configured |
| O-11 | Rollback rehearsed | Staging rolled back A→B→A ([../release/rollback-plan.md](../release/rollback-plan.md#6-rehearse-before-the-beta)) | Not done |
| O-12 | Transactions can be stopped | Chosen method tested on staging; clients refuse sends with a clear error | No built-in switch; method not chosen |
| O-13 | On-call named | A primary and a backup per week, written down where both can reach it ([on-call-runbook.md](on-call-runbook.md)) | **No one named** |
| O-14 | Escalation contacts | Contacts for each role in [incident-escalation.md](incident-escalation.md) filled in; provider support routes known | Roles only; no contacts |
| O-15 | Secrets in a secret store, rotation tested | One rotation of `METRICS_TOKEN` and a database password on staging ([secret-rotation.md](secret-rotation.md)) | Not configured |
| O-16 | Two RPC providers per enabled network | `payzen_rpc_quorum_capable == 1` for each | Public endpoints only |
| O-17 | `TRUST_PROXY` correct | Audit log on staging records the tester's IP prefix | Not verified |
| O-18 | Load profile on staging | k6 run compared with [../release/performance-baselines.md](../release/performance-baselines.md) | Lab only |
| O-19 | External security review | Report received, findings triaged ([../audit/external-audit-checklist.md](../audit/external-audit-checklist.md)) | Not started |
| O-20 | Legal decisions that block production | L-1, L-3, L-4, L-7, L-10, L-14 answered ([../compliance/external-legal-review.md](../compliance/external-legal-review.md)) | Not started |

## Order

O-2 and O-3 first: they decide how releases are controlled. Then staging (O-1, O-4–O-8, O-15–O-17)
and the rehearsals that need it (O-9, O-11, O-12, O-18). People and contacts (O-13, O-14) are
needed before any user is invited. O-19 and O-20 come before mainnet is considered.
