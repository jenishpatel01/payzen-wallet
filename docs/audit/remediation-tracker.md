# Remediation tracker

One row per finding from Phase 5 (F-nn) and Phase 7 (P7-nn). "Verified" means a test or an
observation shows the fix working; it does **not** mean an external party has confirmed it.
Update the row in the same pull request that changes the status.

## Phase 7

| ID | Severity | Status | Fix / evidence | Owner |
| --- | --- | --- | --- | --- |
| P7-04 | HIGH | Fixed, verified (unit test) | `fb75b0a`, test `a7f1d82`; failed before, passes after ([test-evidence.md](test-evidence.md)) | Engineering |
| P7-01 | MEDIUM | Fixed, verified (integration test) | `878167e`, test `fd4761c` | Engineering |
| P7-02 | LOW | Fixed, verified (integration test) | `9f3e0de`, test `fd4761c` | Engineering |
| P7-03 | LOW | Fixed, verified (integration test) | Registration `ba25dc6` (test `fd4761c`); reset/resend send after responding `a4d3fae`, `d977f31` (test `86f07a4`), branch `phase-7/security-remediation` | Engineering |
| P7-05 | MEDIUM | Fixed, verified (unit + integration tests) | Pinned LI.FI Diamond per chain: API `fe1eb49` (tests `53ef346`), mobile `331c4d0`, web `6a2f77e`, branch `phase-7/security-remediation` | Engineering |
| P7-06 | MEDIUM | Fixed, verified (integration test) | TOTP required on staff routes, `RecentAuthGuard` on status changes `e6936f5` (test `ebfa9fb`), branch `phase-7/security-remediation`. Alert on admin actions still to add | Engineering |
| P7-07 | MEDIUM | Open, blocked by plan | Owner decision on GitHub plan or platform-side approval | Project owner |
| P7-08 | LOW | Fix proposed | Branch `phase-7/release-governance` (digest pinned at verification, re-checked before deploy) | Engineering |
| P7-09 | LOW | Open | Pin `FROM` lines by digest; automated update PRs | Engineering |
| P7-10 | LOW | Fixed for trusted devices, verified (integration test) | Trusted device signs in past the pause, with its own limit `69a83a4` (test `86f07a4`), branch `phase-7/security-remediation`. CAPTCHA for new devices: owner decision | Engineering / Project owner |
| P7-11 | INFO | Open | Connect alert receivers; enable backups; configure staging | Project owner |

## Phase 5 (status re-checked in Phase 7)

| ID | Severity | Phase 5 status | Phase 7 check |
| --- | --- | --- | --- |
| F-01 Web signer intent check | HIGH | Fixed | Code re-read: `checkEvmTransaction` runs before `withPhrase` decrypts (`vault-store.ts`). Holds |
| F-02 Email-only second factor | MEDIUM | Fixed (optional TOTP) | Holds; MFA suite passes. Optional for users; required for staff routes since P7-06 |
| F-03 Refresh-token reuse | MEDIUM | Fixed | Holds; race found and fixed (P7-02) |
| F-04 Recent auth for sensitive actions | MEDIUM | Fixed | Holds for MFA, device trust, sign-out-others; admin status changes added (P7-06) |
| F-05 NFT / Permit2 approvals | MEDIUM | Fixed | Holds; Permit2 address pinned in API and app |
| F-06 Security events not alerted | MEDIUM | Fixed in code, not connected | Still not connected (P7-11) |
| F-07 Web vault password-based | MEDIUM | Accepted | Unchanged |
| F-08 CSP inline scripts | MEDIUM | Fixed | Nonce-based CSP in `frontend/src/proxy.ts`; holds |
| F-09 One RPC can lie | MEDIUM | Partial | Unchanged |
| F-10 Session cap | LOW | Fixed | Holds |
| F-11 Email flooding | LOW | Fixed | Holds (hourly per-account caps in `challenge.service.ts`) |
| F-12 Dependency advisories | LOW | Partly fixed | Now 0 advisories in all three packages (npm audit + OSV, 2026-12-09) |
| F-13 IDOR tests | LOW | Fixed | Authorization matrix passes |
| F-14 Security CI | LOW | Fixed | Security scan and secret scan green on `9d813d6` |
| F-15 Threat intel | INFORMATIONAL | Addressed in code | No provider configured |
| F-16 SSRF | INFORMATIONAL | No issue | Re-checked: no new outbound host |
| F-17 Webhooks | INFORMATIONAL | None | Still none |
| F-18 SQL injection | INFORMATIONAL | No issue | Re-checked raw SQL (P7-12) |
| F-19 Passkeys | INFORMATIONAL | Not implemented | Unchanged |
| F-20 Mobile chain id from API | MEDIUM | Fixed | Holds; extended to typed data (P7-04) |
| F-21 WalletConnect licence | INFORMATIONAL (legal) | Open | Unchanged; legal review item |
| F-22 GCM tag length | LOW | Fixed | Holds (`authTagLength: 16`) |
| F-23 Failed approval scan shown as empty | MEDIUM | Fixed | Holds |
