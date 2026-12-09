# Phase 7 security assessment

Fresh internal review of the whole repository at `main` = `9d813d6` (2026-12-08), done 2026-12-09.
**This is not an independent audit or penetration test**, and nothing here certifies the product.
It was written by the same engineering process that built the code; an external firm should treat it
as input, not as a conclusion.

## Method

- Read the code paths listed under [scope](#scope) again, without relying on the Phase 5 report
  ([../security/security-findings.md](../security/security-findings.md)); each Phase 5 "fixed" claim
  that matters for this report was re-checked in the code.
- Wrote failing tests for every confirmed issue **before** fixing it
  (`backend/test/integration/phase7-findings.test.ts`, `mobile/src/__tests__/walletconnect.test.ts`),
  and recorded the before/after results in [test-evidence.md](test-evidence.md).
- Queried the live GitHub configuration (environments, secrets by name, branch protection, workflow
  runs) instead of trusting earlier documents.
- Tooling: `npm audit` (all three packages), OSV-Scanner on every lockfile, `npm audit signatures`,
  the repository's license policy, gitleaks over every branch's history, `promtool`/`amtool`,
  TypeScript, ESLint and the full backend, web and mobile test suites.

## Severity and type

Severity follows the Phase 5 scale (testnets only, `ALLOW_MAINNET=false`, the server holds no keys):

| Severity | Meaning |
| --- | --- |
| CRITICAL | Direct loss of user funds or keys, or full account takeover, with no precondition beyond network access |
| HIGH | Loss of funds or account takeover needing one realistic precondition |
| MEDIUM | Missing defence in depth, privacy exposure, or a weakness needing several preconditions |
| LOW | Hardening, hygiene |
| INFORMATIONAL | Reviewed with no issue, or a deliberate limitation worth recording |

**Type:** *Confirmed* (reproduced by a test or by observing the live configuration), *Control gap*
(an expected protection is missing; no exploit shown), *Theoretical* (needs an attacker capability
not shown to exist). Theoretical items are never described as vulnerabilities.

## Results at a glance

| ID | Severity | Type | Component | Title | Status |
| --- | --- | --- | --- | --- | --- |
| P7-04 | HIGH | Confirmed | Mobile WalletConnect | Typed data for mainnet (or no chain) could be signed | **Fixed**, verified by test |
| P7-01 | MEDIUM | Confirmed | API auth | Password checks other than sign-in bypassed the lockout | **Fixed**, verified by test |
| P7-05 | MEDIUM | Control gap | API swaps | Swap router and approval spender are not allow-listed | **Fixed**, verified by test |
| P7-06 | MEDIUM | Control gap | API admin | Admin actions need no second factor or recent sign-in | **Fixed**, verified by test |
| P7-07 | MEDIUM | Confirmed | GitHub | `main` is unprotected; production approval can't be configured on the current plan | Open, blocked by plan |
| P7-02 | LOW | Confirmed | API sessions | Two concurrent refreshes forked one session into two | **Fixed**, verified by test |
| P7-03 | LOW | Confirmed (register) / Theoretical (reset) | API auth | Response time could reveal registered emails | **Fixed**, verified by test |
| P7-08 | LOW | Control gap | Release | Deploys reference images by tag, not digest | Fix proposed on `phase-7/release-governance` |
| P7-09 | LOW | Control gap | Containers | Base images pinned by tag, not digest | Open |
| P7-10 | LOW | Confirmed | API auth | Anyone who knows an email can pause its sign-in for 15 minutes | **Fixed** for trusted devices, verified by test |
| P7-11 | INFO | Confirmed | Operations | Alerts reach nobody; backups and staging are off while workflows show green | Open, see infrastructure report |
| P7-12 | INFO | — | Whole system | Areas reviewed with no new issue | — |

No CRITICAL finding. Carried-forward Phase 5 items that remain open are listed at the end.

## Findings

### P7-04 · HIGH · Mobile could sign EIP-712 typed data for mainnet or for no chain

- **Component:** `mobile/src/lib/walletconnect/policy.ts` (`readTypedData`),
  `mobile/src/app/walletconnect/request.tsx`.
- **Description:** WalletConnect sessions are limited to testnets and the app's transaction signer
  pins testnet chain ids. Off-chain signatures were not covered: an `eth_signTypedData_v4` request
  whose EIP-712 `domain.chainId` was `1` (or absent) only produced a warning. If the request looked
  dangerous (permit, order…) the user had to tick an acknowledgement; after that the app signed it.
  A permit is valid off-chain: whoever holds the signature can submit it on mainnet.
- **Why it matters here:** users import standard BIP-39 recovery phrases. The same phrase controls the
  same addresses on mainnet in any other wallet, so a "testnet-only" app could still sign away
  mainnet tokens (for example a Permit2 `PermitSingle` for USDC on chain 1).
- **Precondition:** the user approves a malicious dApp's request despite the warning. That is the
  standard drainer pattern, hence HIGH.
- **Reproduction:** `walletconnect.test.ts` › "refuses typed data for a network outside the session
  or this build's testnets (P7-04)". On the original policy: `Received function did not throw` (1
  failed, 6 passed). With the fix: 7 passed.
- **Existing mitigation before the fix:** danger warning and acknowledgement; biometric confirmation.
- **Remediation (done, `fb75b0a`):** typed data is refused unless `domain.chainId` is present, an
  integer, one of the session's chains and in the build's `SIGNABLE_EVM_CHAIN_IDS`. Refused requests
  are answered with an error to the dApp and shown as "Refused: …".
- **Residual:** `personal_sign` messages carry no chain id and stay allowed with review (needed for
  sign-in-with-Ethereum style logins). An auditor should confirm that no protocol in scope accepts
  `personal_sign` as a spending authorisation.
- **Verification status:** fixed and verified by unit test; not yet exercised on a device against a
  live dApp.

### P7-01 · MEDIUM · Password checks other than sign-in bypassed the lockout

- **Component:** `backend/src/modules/auth/auth.service.ts` (`changePassword`),
  `backend/src/modules/users/users.module.ts` (`deactivate`).
- **Description:** sign-in and reauthentication count wrong passwords (5 → 15-minute lock) and refuse
  a locked account. `POST /auth/change-password` and `DELETE /users/me` compared the password without
  either: wrong guesses were never counted, and the right password was accepted while sign-in was
  locked.
- **Precondition:** a stolen session (cookie or mobile token). With it, an attacker could keep
  guessing the account password at the per-IP rate (10/min per address on change-password, the
  global limit on deactivation) indefinitely, then use it to pass `RecentAuthGuard`, sign out the
  owner's other sessions or deactivate the account. Wallet keys are never at risk (non-custodial).
- **Reproduction:** `phase7-findings.test.ts`, three P7-01 tests failed on `9d813d6`: five wrong
  current passwords left `lockedUntil` null; a locked account changed its password; a locked account
  was deactivated.
- **Remediation (done, `878167e`):** one `AuthService.confirmPassword` used by reauthentication,
  password change and deactivation: refuses while locked (with the same dummy-hash work), counts every
  wrong password toward the shared lock, resets the count on success. Each endpoint keeps its own
  status code (422 for signed-in actions, so clients don't treat it as a lost session).
- **Verification status:** fixed; 4 tests pass, plus the existing auth, MFA and session suites.

### P7-05 · MEDIUM · Swap router and approval spender are not allow-listed

- **Component:** `backend/src/modules/swaps/swaps.module.ts`, `swap-provider.ts`; clients' swap intent
  checks.
- **Description:** the swap transaction's `to` (router) and the ERC-20 approval spender come from the
  LI.FI quote. The device pins the router, value, chain and fee the API returns, but cannot rebuild
  the calldata, and nothing compares the router with a known list. A compromised provider response
  or a compromised API could direct a swap or an approval to an attacker's contract.
- **Type:** control gap, theoretical (needs provider or API compromise).
- **Exposure today:** none in practice. `SWAP_PROVIDER=none` by default; LI.FI routes only on
  mainnet, which is disabled; the app does not offer swap approvals.
- **Remediation:** before enabling swaps on mainnet, pin per-chain allow-lists of router and
  approval addresses (published by the provider) in **both** clients and the API, refuse anything
  else, and prefer exact-amount approvals.
- **Fix (branch `phase-7/security-remediation`):** the API refuses a quote, and the execution of a
  stored quote, whose router or approval spender is not the LI.FI Diamond pinned for the chain
  (`swap-allowlist.ts`, `fe1eb49`; error `SWAP_ROUTE_REFUSED`). The mobile and web signers pin the
  same list and refuse a swap whose `to` is not both the quoted router and on the list (`331c4d0`,
  `6a2f77e`). The list covers chains 1, 10, 56, 137, 8453, 42161 and 43114, from LI.FI's published
  deployments; testnets have no entry, so swaps there are refused. A unit test checks that the
  three lists match. The app still offers no swap approvals.
- **Verification status:** fixed; API tests (`53ef346`) and client tests pass. Calldata is still not
  decoded on the device; the router pin limits what a bad quote can reach.

### P7-06 · MEDIUM · Admin actions need no second factor or recent sign-in

- **Component:** `backend/src/modules/admin/admin.module.ts`.
- **Description:** `ADMIN` and `SUPPORT` accounts sign in like any user. Nothing requires them to use
  two-step verification, and `PATCH /admin/users/:id/status` (suspend/reactivate) has no
  `RecentAuthGuard`. A phished admin password plus the emailed new-device code is enough to suspend
  accounts and read the audit log (which holds truncated IPs and user agents).
- **Type:** control gap. No route moves funds (non-custodial) and none changes roles.
- **Remediation:** require enabled TOTP for any non-`USER` role at sign-in, add `RecentAuthGuard` to
  admin writes, and alert on every admin action (the audit event already exists).
- **Fix (branch `phase-7/security-remediation`, `e6936f5`):** every `@Roles` route answers 403
  `ADMIN_MFA_REQUIRED` unless the account has two-step verification on; since sign-in then always
  asks for the authenticator code, a password and mailbox are no longer enough. `PATCH
  /admin/users/:id/status` also needs a recent sign-in (`RecentAuthGuard`).
- **Verification status:** fixed; tests `ebfa9fb`. An alert on admin actions is not added yet.

### P7-07 · MEDIUM · `main` is unprotected and the production gate can't be configured on the plan

- **Component:** GitHub repository settings.
- **Evidence (2026-12-09):** `GET /repos/…/branches/main/protection` and `/rulesets` → HTTP 403
  "Upgrade to GitHub Pro or make this repository public". Environments: `staging` only; `production`
  and `backups` do not exist.
- **Impact:** anyone with write access can push to `main` without review. CI still runs on every push
  and Release only publishes images after CI passes, but there is no enforced review.
- **Existing mitigation:** `deploy-production.yml` refuses to run unless `production` has required
  reviewers, so production deploys are blocked rather than ungated.
- **Remediation:** owner decision ([../deployment-setup.md](../deployment-setup.md#plan-constraint-on-the-production-approval-gate)):
  GitHub Enterprise Cloud, a public repository after a secrets review, or a platform-side approval.
- **Verification status:** open, blocked by an external requirement.

### P7-02 · LOW · Two concurrent refreshes forked one session into two

- **Component:** `AuthService.refresh`, `SessionService.revoke`.
- **Description:** refresh created the new session first and revoked the old one afterwards, without
  checking that it was the one doing the revoking. Two requests with the same token could both
  succeed and leave two live sessions in one family.
- **Reproduction:** P7-02 test: both concurrent refreshes answered 200 on `9d813d6`.
- **Impact:** small: a token thief racing the owner's refresh ends with a second live session instead
  of losing the race; reuse detection still applies to later replays.
- **Remediation (done, `9f3e0de`):** the old session is revoked first with a conditional update; only
  the request that revoked it issues a new session; the other gets `SESSION_EXPIRED`. The mobile
  client ignores 401s on `/auth/*` for its session state, so the losing request doesn't sign it out.
- **Verification status:** fixed; test passes with the session-security suite.

### P7-03 · LOW · Response time could reveal registered emails

- **Component:** `AuthService.register`, `forgotPassword`, `resendVerification`.
- **Description:** answers are identical for known and unknown emails, but the work was not:
  registering a new email ran an Argon2id hash (64 MiB, t=3) while a taken email did not. For
  password reset and verification resend, a known email triggers a database write and an email API
  call, an unknown one returns at once.
- **Reproduction:** registration: P7-03 test (no hash on the taken-email path on `9d813d6`).
  Reset/resend: **not measured** (no email provider is configured), so that part is theoretical.
- **Remediation:** registration fixed (`ba25dc6`, same hash on both paths). For reset and resend,
  send the email after responding (queue or background task) so both paths return in constant
  time.
- **Fix (branch `phase-7/security-remediation`, `a4d3fae`):** reset and resend now look up the account
  and answer; issuing the code, sending the email and recording events run afterwards in a tracked
  background task (`BackgroundTasks`, `d977f31`), serialised per account so the per-account email
  cap still holds. Shutdown waits up to 10 seconds for pending tasks.
- **Verification status:** fixed; a test with a mail provider that hangs shows both endpoints answer
  before the send finishes (`86f07a4`). The remaining difference is one indexed user lookup on both
  paths.

### P7-08 · LOW · Deploys reference images by tag, not digest

- **Component:** `.github/scripts/verify-release.sh`, `deploy.sh`.
- **Description:** the approved release is `ghcr.io/…/payzen-api:<sha>`. GHCR tags are mutable, so the
  image deployed could differ from the one verified if the tag were re-pushed in between.
- **Existing mitigation:** after deploying, `deploy.sh` checks that `payzen_build_info` reports the
  approved SHA (the SHA is baked into the image by CI).
- **Remediation:** resolve the digest when the release is verified and refuse to deploy if it changed
  before the hook is called. Proposed on branch `phase-7/release-governance`.

### P7-09 · LOW · Base images pinned by tag, not digest

- **Component:** `backend/Dockerfile`, `frontend/Dockerfile` (`node:24-bookworm-slim`),
  `docker-compose.yml` (`postgres:18-bookworm`, `redis:8-alpine`). Monitoring images are pinned to
  exact versions.
- **Impact:** a rebuild can pull a different base than the one scanned. CI scans the API and web
  images with Trivy (failing on CRITICAL only); the migrate image is not scanned.
- **Remediation:** pin `FROM` lines by digest and let Dependabot (or a scheduled job) propose updates.

### P7-10 · LOW · Targeted sign-in pause

- **Component:** sign-in lockout.
- **Description:** five wrong passwords lock an account for 15 minutes, whoever sends them. Repeating
  that keeps a known user out of password sign-in (existing sessions keep working).
- **Remediation options (owner decision):** keep it (the Phase 5 runbook says not to relax the
  lockout), or lock per (account, network prefix) and add a CAPTCHA step instead of a hard lock.
- **Fix (branch `phase-7/security-remediation`, `69a83a4`):** the lockout is kept for everyone else,
  but a device the owner has already trusted can still sign in while the account is paused. That
  device has its own limit: after five wrong passwords from it within 15 minutes it is paused too.
  Signing in that way leaves the account pause in place.
- **Verification status:** fixed for trusted devices; tests `86f07a4`. A new device can still be kept
  out; a CAPTCHA step remains an owner decision.

### P7-11 · INFORMATIONAL · Operations not connected

Alertmanager receivers are empty, so the 29 alert rules notify nobody; scheduled backups are off
(`BACKUPS_ENABLED` unset) and the staging deploy is skipped as unconfigured, yet both workflows
finish green. The run summaries say so, but a green badge is easy to misread. Details and owner
actions: [production-infrastructure-verification.md](production-infrastructure-verification.md).

### P7-12 · INFORMATIONAL · Reviewed with no new issue

| Area | What was checked | Result |
| --- | --- | --- |
| Key handling | Server stores addresses only (schema has no key/phrase column); web vault PBKDF2 600k + AES-GCM, non-extractable key; mobile SecureStore `WHEN_UNLOCKED_THIS_DEVICE_ONLY` | No issue |
| Signing | Intent checks before unlocking (web, mobile EVM/TRON/Solana); server re-verifies signer and fields; intents single-use in a DB transaction | No issue |
| Network switching / chain id | Client-side pins; endpoint identity checks; `transactableNetwork` refuses mainnet | No issue |
| Ownership proofs | Single-use, expiring, account-bound challenges; web signs only PAYZEN's template | No issue |
| Authorization / IDOR | 108 routes inventoried ([api-security-review.md](api-security-review.md)); authorization matrix test passes | No issue |
| CSRF / CORS | Session-bound token, Origin allow-list, JSON-only bodies, exact-origin CORS | No issue |
| Injection | Prisma parameterised queries; the only `$executeRawUnsafe` interpolates code constants (`retention.service.ts`), values are parameters | No issue |
| SSRF | Outbound hosts fixed (RPC from env, Resend, Expo, CoinGecko with an id allow-list, LI.FI) | No issue |
| Webhooks | None inbound | N/A |
| Metrics | Bearer token compared as SHA-256 digests in constant time; 404 when unset | No issue |
| Secrets in git | gitleaks v8.30.1, 550 commits on all branches | None found |
| Dependencies | `npm audit` and OSV-Scanner: 0 advisories in 2,650 packages; registry signatures verified | No issue |
| Mainnet gate | `ALLOW_MAINNET=false` default; Compose and test env force it off | No issue |

## Phase 5 items still open

| ID | Status in Phase 7 |
| --- | --- |
| F-07 Web vault is password-protected, not hardware-backed | Open, accepted and documented |
| F-09 One RPC provider can lie | Partly mitigated; needs 2+ contracted providers per network |
| F-15 No threat-intelligence source configured | Open (no provider contracted) |
| F-19 Passkeys not implemented | Open, informational |
| F-21 WalletConnect licence | Open, needs an owner/legal decision ([../compliance/external-legal-review.md](../compliance/external-legal-review.md)) |
| F-06 Security alerts not connected to a person | Open, now P7-11 |

## Scope

Backend `src/` (all modules), Prisma schema and migrations, web wallet libraries and proxy/CSP,
mobile wallet, session, WalletConnect and API client code, Dockerfiles, Compose, all workflows and
scripts under `.github/`, `ops/`. Not in scope: third-party services' own security, device
operating systems, and the content of npm packages beyond advisory and signature checks.
