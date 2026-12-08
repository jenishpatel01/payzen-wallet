# Audit readiness

What an external security auditor or penetration tester needs to start on PAYZEN, and the state they
will find. Written at the end of Phase 5 (2026-12-08).

## Status, stated plainly

- PAYZEN has **not** been independently audited or penetration-tested.
- It holds **no** SOC 2, ISO 27001, PCI DSS or other certification or attestation, and none is
  implied by this documentation.
- It runs on **testnets only** (`ALLOW_MAINNET=false`). Nothing has been deployed to production.
- The security work so far is internal engineering review plus automated tests and scans. The
  results, including what is still open, are in [security-findings.md](security-findings.md).

## Proposed audit scope

| In scope | Where |
| --- | --- |
| Web wallet: key storage, signing-intent checks, signing flows | `frontend/src/lib/wallet/`, `frontend/src/components/app/{send,swap,security}/` |
| Mobile wallet: key storage, signing-intent checks, WalletConnect | `mobile/src/lib/wallet/`, `mobile/src/` screens |
| API: authentication, sessions, MFA, authorization, transaction prepare/submit, approvals, Copilot risk engine | `backend/src/modules/` |
| Chain integration: RPC pool, quorum, signed-transaction verification | `backend/src/modules/chains/` |
| Data model and migrations | `backend/prisma/` |
| CI/CD and secrets handling | `.github/workflows/`, [../secrets.md](../secrets.md) |

| Out of scope (stated in the threat model) | Why |
| --- | --- |
| Users' device OS and browser | Not controllable by PAYZEN |
| Smart contracts | PAYZEN deploys none; it calls standard ERC-20, ERC-721/1155 and Permit2 contracts |
| Third-party providers (RPC, LI.FI, TronGrid, Resend, Expo push, Sentry) | External services; PAYZEN's handling of their responses *is* in scope |

The non-custodial design is the property most worth verifying: recovery phrases and private keys
must never reach the server. See [wallet-security.md](wallet-security.md) and ground rule 1 in the
[README](README.md).

## Evidence index

| Control | Implementation | Automated evidence | Documentation |
| --- | --- | --- | --- |
| Client verifies what it signs | `frontend/src/lib/wallet/intent.ts`, `mobile/src/lib/wallet/chains/evm.ts` | `frontend/src/lib/wallet/__tests__/intent.test.ts`, `mobile` chains tests | [wallet-security.md](wallet-security.md) |
| Server verifies what it broadcasts | `transactions.service.ts`, `evm.adapter.ts` `compareEvmTx` | `test/integration/transactions.test.ts`, `contract-calls.test.ts` | [../blockchain.md](../blockchain.md) |
| Authentication, TOTP, backup codes, reauthentication | `backend/src/modules/auth/` | `auth.test.ts`, `mfa.test.ts`, `test/unit/totp.test.ts` | [authentication.md](authentication.md) |
| Sessions, rotation, reuse detection | `session.service.ts` | `session-security.test.ts`, `mobile-session.test.ts` | [session-management.md](session-management.md) |
| Authorization (IDOR) | ownership-scoped queries in every service | `authorization-matrix.test.ts` (48 tests) | [security-testing.md](security-testing.md) |
| Approvals (ERC-20, NFT operator, Permit2) | `security/approvals.service.ts`, `chains/approvals-abi.ts` | `wallets-security.test.ts` | [blockchain-integrations.md](blockchain-integrations.md) |
| Transaction risk, non-blocking | `copilot/risk/` | `test/unit/risk-engine.test.ts`, `test/integration/risk-engine.test.ts` | [transaction-risk.md](transaction-risk.md) |
| Security monitoring | `metrics.service.ts`, `ops/monitoring/alerts.yml` | `observability.test.ts`, `ops/monitoring/tests/alerts.test.yml` (promtool) | [incident-response.md](incident-response.md) |
| SAST, SCA, licenses, secrets | `.github/workflows/security-scan.yml`, `secret-scan.yml` | CI runs | [security-testing.md](security-testing.md#security-ci) |
| Backups | `backend/scripts/db-backup-job.mjs`, `db-tools.mjs` | backup and restore-drill workflows | [../backup-and-recovery.md](../backup-and-recovery.md) |

Test totals at the end of Phase 5 (local runs on `phase-5/web-hardening`; CI runs the same
suites on every pull request):

| Package | Result |
| --- | --- |
| Backend (Vitest, real PostgreSQL) | 430 passed, 3 skipped (34 files) |
| Web (Vitest) | 47 passed (7 files) |
| Mobile (Jest) | 41 passed (6 suites) |
| Alert rules (promtool) | all rule tests pass, 28 rules |

The web app was also driven in a real browser against a running backend
(`frontend/e2e/live-wallet.e2e.mjs`, 33 of 33 checks, production build; run by hand, not in CI):
sign-up, wallet creation, receive, payment request, the refusal of an unfunded send, ownership
proof, two-factor enrollment, approval scan and the script policy. **Not exercised:** broadcasting
a transfer, a swap or a revoke (no funded testnet wallet), and the mobile app on a device.

## Open items an auditor should know about

| Item | State |
| --- | --- |
| F-07 Web vault protected by a password, not hardware | Accepted and documented; inherent to browser wallets |
| F-09 One RPC provider can lie about chain state | Partially mitigated: two-provider agreement on confirmations when two or more endpoints are configured |
| F-19 Passkeys | Not implemented (no stable relying-party domain yet) |
| F-21 WalletConnect commercial license | Open; owner decision needed |
| Threat intelligence | No provider configured; Copilot says so in every analysis |
| Alerting | Rules exist and are tested; **no receiver is connected and no on-call rota exists** |
| Production | Not deployed; production deploys require reviewer approval in GitHub environments |

## Before an engagement starts

These are manual, outside the repository:

1. **A staging deployment** on testnets with the production configuration (cookies `Secure`,
   `TRUST_PROXY` set, two or more RPC endpoints per network), and test accounts for the testers.
2. **Repository read access** for the auditor. No production secrets are needed or should be
   shared.
3. **A named contact** for findings, and agreed rules of engagement: no mainnet, no denial of
   service against third-party providers.
4. **An alert receiver**, so the engagement itself shows up in monitoring.
5. **A decision on F-21**, or confirmation that it is accepted for the audit.
6. **RPC providers that serve approval scans** on every network in scope
   ([requirements](blockchain-integrations.md#provider-requirements-for-scanning)).

## Keeping this current

Each finding's status changes only in the branch that changes the code, and that branch's pull
request explains how it was verified. Re-run the full scans (`security-scan.yml`, `workflow_dispatch`)
before handing over a commit for audit, and record that commit's SHA here.
