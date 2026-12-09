# PAYZEN WALLET: Engineering documentation

| Document | What it covers |
| --- | --- |
| [audit.md](audit.md) | Frontend audit and feature inventory (what is real, mock, planned) |
| [architecture.md](architecture.md) | System architecture, modules, request lifecycle, background jobs |
| [database.md](database.md) | ER diagram, schema decisions, money types, retention, backups |
| [api.md](api.md) | API conventions and the full endpoint list ([openapi.json](openapi.json)) |
| [authentication.md](authentication.md) | Accounts, sessions, CSRF, codes, lockout, passkeys/2FA evaluation |
| [blockchain.md](blockchain.md) | Wallet model, chain adapters, send/receive, swaps, approvals, recurring payments, network status |
| [security.md](security.md) | Threat model, controls, known findings |
| [frontend-integration.md](frontend-integration.md) | Frontend ↔ backend contract, screen by screen |
| [testing.md](testing.md) | Test strategy and latest results |
| [infrastructure.md](infrastructure.md) | Deployment architecture, Docker, local development, CI/CD, hosting, DNS/TLS, Redis (shared rate limits), costs, what was verified |
| [environment.md](environment.md) | Every variable per app and environment, secrets, database roles, rotation |
| [operations.md](operations.md) | Operations overview: health, logging, metrics, disaster recovery, incident response, deployment checklist, security hardening |
| [deployment-setup.md](deployment-setup.md) | GitHub environments, staging setup, production gate and checklists |
| [backup-and-recovery.md](backup-and-recovery.md) | Automated backups, restore runbook, RPO/RTO, restore drills and drill log |
| [monitoring.md](monitoring.md) | Prometheus/Grafana setup, alert rules and runbooks, Sentry |
| [logging.md](logging.md) | Log format, correlation ids, redaction, shipping and retention |
| [secrets.md](secrets.md) | Secret inventory, scanning, leak response |
| [deployment.md](deployment.md) | Release procedure, configuration, migrations, scaling |
| [production-readiness.md](production-readiness.md) | What must be true before real funds or mainnet; infrastructure status by verification level; manual tasks |
| [release/](release/beta-readiness.md) | Testnet beta: [readiness](release/beta-readiness.md), [release checklist](release/release-checklist.md), [rollback plan](release/rollback-plan.md), [known limitations](release/known-limitations.md), [performance baselines](release/performance-baselines.md) |
| [audit/](audit/README.md) | Phase 7 auditor package: [security assessment](audit/phase-7-security-assessment.md), [architecture](audit/system-architecture.md), [remediation tracker](audit/remediation-tracker.md), [external audit checklist](audit/external-audit-checklist.md). Internal work, not an external audit |
| [phase-reports.md](phase-reports.md) | Per-phase implementation reports |
| [wallet-connection.md](wallet-connection.md) | Web wallet: embedded non-custodial keys, vault encryption, signing workflow, what was verified |
| [mobile.md](mobile.md) | Native mobile app (Expo/React Native): architecture, screens, security model, integration, run/build |
| [mobile-qa.md](mobile-qa.md) | Mobile app QA results and what still needs device testing |
| [compliance/](compliance/regulatory-assessment.md) | Phase 7 [regulatory assessment](compliance/regulatory-assessment.md), [data protection](compliance/data-protection-assessment.md), [operational controls](compliance/operational-controls.md), [questions for counsel](compliance/external-legal-review.md). Not legal advice; no approval exists |
| [operations/](operations/production-readiness.md) | Phase 7 [go-live gates](operations/production-readiness.md), [on-call runbook](operations/on-call-runbook.md), [incident escalation](operations/incident-escalation.md), [secret rotation](operations/secret-rotation.md), [service dependencies](operations/service-dependency-map.md) |
| [audit/production-readiness-scorecard.md](audit/production-readiness-scorecard.md) | Phase 7 readiness by category, and the [final report](audit/phase-7-final-report.md) |

Backend code: [`../backend`](../backend/README.md). Web frontend: [`../frontend`](../frontend/README.md); web paths in these documents (`src/`, `e2e/`, `scripts/trailer/`, `exports/`, `public/`, `next.config.ts`) are relative to that folder, and web commands run from it. Mobile app: [`../mobile`](../mobile/README.md).

**One rule above all:** the PAYZEN backend is non-custodial. It never receives or stores private keys, seed phrases or signing secrets, and it never reports a transaction as successful without chain confirmation data.
