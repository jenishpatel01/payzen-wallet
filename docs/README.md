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
| [infrastructure.md](infrastructure.md) | Deployment architecture, Docker, local development, CI/CD, hosting, DNS/TLS, Redis decision, costs |
| [environment.md](environment.md) | Every variable per app and environment, secrets, database roles, rotation |
| [operations.md](operations.md) | Health, logging, metrics and alerts, backups and restore, disaster recovery, incident response, deployment checklist, security hardening |
| [deployment.md](deployment.md) | Release procedure, configuration, migrations, scaling |
| [production-readiness.md](production-readiness.md) | What must be true before real funds or mainnet |
| [phase-reports.md](phase-reports.md) | Per-phase implementation reports |
| [wallet-connection.md](wallet-connection.md) | Web wallet: embedded non-custodial keys, vault encryption, signing workflow, what was verified |
| [mobile.md](mobile.md) | Native mobile app (Expo/React Native): architecture, screens, security model, integration, run/build |
| [mobile-qa.md](mobile-qa.md) | Mobile app QA results and what still needs device testing |

Backend code: [`../backend`](../backend/README.md). Web frontend: [`../frontend`](../frontend/README.md); web paths in these documents (`src/`, `e2e/`, `scripts/trailer/`, `exports/`, `public/`, `next.config.ts`) are relative to that folder, and web commands run from it. Mobile app: [`../mobile`](../mobile/README.md).

**One rule above all:** the PAYZEN backend is non-custodial. It never receives or stores private keys, seed phrases or signing secrets, and it never reports a transaction as successful without chain confirmation data.
