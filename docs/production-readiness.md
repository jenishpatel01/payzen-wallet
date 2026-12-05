# Production readiness checklist

Status legend: ✅ done · 🟡 partial · ❌ not done. **PAYZEN is not ready to handle real customer funds.** It is a working testnet backend with the foundations in place.

## Must be true before any real funds or mainnet

| # | Item | Status |
| --- | --- | --- |
| 1 | Independent security review + penetration test (backend and frontend) | ❌ |
| 2 | Real client signer implemented and reviewed (embedded wallet, hardware, WalletConnect) | 🟡 embedded web wallet implemented (encrypted vault, on-device signing, see [wallet-connection.md](wallet-connection.md)); not yet independently reviewed; WalletConnect and hardware wallets not built |
| 3 | At least one real testnet transfer per network, prepared → signed → broadcast → confirmed, through PAYZEN | ❌ (needs a funded testnet wallet) |
| 4 | Multi-provider RPC with quorum checks for confirmations and balances on mainnet | 🟡 provider pool with failover, circuit breakers, identity pinning and quorum for receipts, TRON tx info and block hashes; needs 2+ configured providers per network; balances are single-provider reads |
| 5 | Legal and compliance review (licensing, KYC/AML scope, terms, privacy policy replacing placeholders) | ❌ |
| 6 | `ALLOW_MAINNET` turned on deliberately per environment after 1–5 | ✅ off by default |
| 7 | Incident response runbook, on-call, bug bounty | ❌ |

## Engineering

| Area | Item | Status |
| --- | --- | --- |
| Auth | Argon2id, sessions, CSRF, lockout, new-device codes, reset/change, session/device management | ✅ |
| Auth | Passkeys / TOTP | ❌ evaluated, see [authentication.md](authentication.md) |
| Auth | Breached-password check, geo/impossible-travel signals | ❌ |
| Wallets | Metadata, ownership proof, balances | ✅ |
| Transactions | Prepare, verify, broadcast, monitor, idempotency, history | ✅ testnet |
| Transactions | Indexing of external incoming transfers | 🟡 implemented (EVM, TRON, Solana) with depth and reorg handling; mock-tested; not yet run against live testnets for a sustained period; no EVM internal (trace) transfers |
| Networks | BNB testnet, OP Sepolia, Avalanche Fuji, TRON Nile | 🟡 implemented, mock-tested, live reads verified 2026-12-03; no live transaction |
| Tokens | Verified registry, on-chain validation, custom tokens | ✅ · Solana token symbols (Metaplex) ❌ |
| Payments | Identity, requests, links, address book, recurring (manual approval) | ✅ |
| Payments | Fiat | ❌ needs a licensed provider |
| Swaps | LI.FI quotes/execute/bridge status | 🟡 implemented, not live-verified (no testnet liquidity) |
| Market data | CoinGecko with provenance and staleness | 🟡 implemented, needs an API key and a live check |
| Copilot | Decoding + indicators, verified vs heuristic | 🟡 no threat-intelligence feed |
| Approvals | Discovery, live allowance, revoke via transaction | ✅ EVM ERC-20; ❌ NFTs, Solana delegates, Permit2 |
| Notifications | In-app | ✅ · email fan-out ❌ · push ❌ |
| Admin | Roles, suspension, audit log, system view | ✅ · four-eyes approval ❌ · admin MFA ❌ |
| Data | Migrations, constraints, exact money types | ✅ |
| Data | Retention cleanup jobs | ❌ |
| Data | Backups with PITR + restore drills | 🟡 tooling done (encrypted, verified dumps; guarded restore; local drill passed 2026-12-05). Hosted PITR, scheduled dumps and a drill from a hosted backup ❌ ([operations.md](operations.md#backups)) |
| Security | Helmet, CORS, rate limits, validation, redaction, audit log | ✅ |
| Security | Frontend CSP | 🟡 production CSP (no third-party scripts, `connect-src 'self'`); `script-src` still needs `'unsafe-inline'` for static pages |
| Security | Shared rate limiting across instances (Redis) | ❌ |
| Security | Dependency audit | 🟡 backend: one accepted CLI-only advisory; web: 0; mobile: 2 high / 20 moderate to review with the next Expo SDK ([security.md](security.md#known-findings)); CI audits and reviews new dependencies |
| Ops | Health/readiness, graceful shutdown, structured logs | ✅ readiness also gates on applied migrations and drains on shutdown; shutdown order fixed (Phase 4) |
| Ops | Error monitoring, metrics, alerting | 🟡 Prometheus metrics (HTTP, jobs, DB, transactions, indexer, RPC) and structured error logs implemented and tested; scraping, alert rules, uptime monitors and an error tracker not set up ([operations.md](operations.md)) |
| Ops | Background-job supervision | ✅ no job can crash the process; failures counted and surfaced (Phase 4) |
| Ops | Container image built and scanned in CI; CI pipeline | 🟡 Dockerfiles, Compose, CI (tests, migration gate, drift check, image scan, Compose smoke test), release and approval-gated production deploy implemented; not yet run on GitHub (no remote) and images never built locally (no Docker) |
| Ops | Hosting, DNS, TLS, secrets in a secret manager | ❌ recommended design and costs in [infrastructure.md](infrastructure.md#hosting); needs accounts and a domain |
| Quality | Automated tests, typecheck, lint, build | ✅ backend 281, web 19, mobile 40 (2026-12-05) |
| Quality | Load tests, coverage thresholds | ❌ |
| Frontend | Auth connected to the backend | ✅ (behind the flag) |
| Frontend | Wallet screens connected | ✅ testnets, EVM (dashboard, portfolio, activity, send, receive, swap, payments, security, settings, notifications) · Solana signing ❌ |
