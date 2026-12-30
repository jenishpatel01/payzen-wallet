# Security findings (Phase 5 gap report)

Internal engineering review of the repository at `phase-4-completion` (6d82137), 2026-12-07.
This is **not** an independent audit or penetration test. Method: reading the authentication,
session, signing, approval, Copilot and authorization code paths; `npm audit` in each package;
GitHub Dependabot alerts on `main`; grep-based review for outbound requests, raw SQL and
webhooks. Everything listed was checked against the code; nothing is inferred from documentation
alone.

## How to read this

**Severity** is the impact if exploited, adjusted for how PAYZEN is deployed today (testnets
only, `ALLOW_MAINNET=false`, server holds no keys).

| Severity | Meaning here |
| --- | --- |
| CRITICAL | Direct loss of user funds or keys, or full account takeover, with no precondition beyond network access |
| HIGH | Loss of funds or account takeover that needs one realistic precondition (a compromised server component, a stolen token) |
| MEDIUM | Missing defense-in-depth, privacy exposure, or a weakness that needs several preconditions |
| LOW | Hardening, hygiene, or a dev-only advisory |
| INFORMATIONAL | Reviewed, no issue found, or a deliberate limitation worth recording |

**Type** separates what is real from what could be:

- **Confirmed vulnerability**: demonstrably exploitable in the current code under the stated precondition.
- **Control gap**: a protection that a wallet of this kind is expected to have is absent; no exploit shown.
- **Theoretical risk**: depends on an attacker capability not shown to exist (e.g. a compromised provider).
- **Advisory**: a published dependency advisory; reachability assessed.

No CRITICAL finding was identified.

## Findings

Status is updated by the branch that addresses the finding. "Open" means unchanged in Phase 5.

### HIGH

#### F-01 Web signer does not check the prepared transaction against what the user asked for

- **Type:** Confirmed vulnerability (precondition: a compromised or malicious API response)
- **Where:** `frontend/src/lib/wallet/keys.ts` `signEvmWithPhrase`; `frontend/src/components/app/live-tx.tsx` `SignAndSubmit`
- **What:** the web wallet signs whatever unsigned EVM transaction the backend prepared. It checks only
  that `from` is the user's account and that `chainId` is a positive integer. It does not check the
  recipient, value, token, calldata, chain id against the selected network, fee ceiling, transaction
  type, access lists or EIP-7702 authorization lists. The mobile app does all of these
  (`mobile/src/lib/wallet/chains/evm.ts` `checkEvmIntent`/`checkEvmCall`/`checkEvmSwap`).
- **Why the backend check doesn't cover it:** the backend compares the signed transaction with
  the intent *it* prepared (`compareEvmTx`). If the backend, a deployment, or an API response is
  compromised, that comparison is made by the attacker.
- **Impact:** a compromised API could make a web user sign a transfer to an attacker address, an
  unlimited approval, or a transaction for a different chain, while the screen shows the user's
  own input.
- **Remediation:** port the mobile intent checks to the web signer and pass the user's typed
  intent from send, swap and revoke into `SignAndSubmit`. Branch `phase-5/wallet-signing-protection`.
- **Status:** Fixed in `phase-5/wallet-signing-protection`. `frontend/src/lib/wallet/intent.ts`
  checks every prepared transaction against the user's input before the vault is decrypted; the
  chain id is pinned per network in the build. Limits that remain: swap calldata comes from the
  provider and can't be rebuilt on the device (the router, value, chain and fee are pinned), and a
  `@username` or payment-request recipient is resolved by the server (the full address is shown on
  the review screen). Details: [wallet-security.md](wallet-security.md#signing-intent-verification).
  The same branch pins the web wallet's only message signature (ownership proof) to PAYZEN's
  challenge template; before, it signed any text the API returned.

### MEDIUM

#### F-02 Email is the only second factor

- **Type:** Control gap
- **Where:** `backend/src/modules/auth/auth.service.ts` (`login`, `verifyLoginOtp`, `forgotPassword`)
- **What:** sign-in from a new device needs an emailed code; there is no TOTP, passkey or backup code.
  Password reset is by email alone. Whoever controls the mailbox controls the account.
- **Impact:** account takeover exposes balances, addresses, contacts, payment requests and security
  settings. It does **not** expose funds (keys are on the user's devices behind the wallet password
  or the device keystore).
- **Remediation:** optional TOTP with hashed backup codes, required at sign-in and at password reset
  when enabled; reauthentication for sensitive actions. Branch `phase-5/authentication-hardening`.
- **Status:** Fixed on `phase-5/authentication-hardening`: optional TOTP with encrypted secret,
  single-use hashed backup codes, required at every sign-in and at password reset when on; MFA
  lockout; web and mobile sign-in support it, setup is in the web Security Center. Effective only
  where `MFA_ENCRYPTION_KEY` is configured (no environment yet) and for users who turn it on.
  Passkeys remain open (F-19).

#### F-03 Refresh-token reuse is not detected

- **Type:** Control gap
- **Where:** `auth.service.ts` `refresh`, `session.service.ts` `authenticate`
- **What:** `POST /auth/refresh` rotates the session and revokes the old one, but presenting a rotated
  (revoked) token only returns `SESSION_EXPIRED`. Nothing links sessions of one rotation chain, so
  a thief who refreshes first keeps a valid session until the absolute expiry while the real user
  is signed out, and no one is told.
- **Remediation:** record rotation lineage; when a rotated token is presented after a short grace
  period, revoke the whole chain, record a HIGH security event and notify the user. Branch
  `phase-5/session-device-security`.
- **Status:** Fixed on `phase-5/session-device-security`: rotation families, 30-second race
  window, family revocation + HIGH event + notification on reuse; covered by 15 integration tests
  (expired, revoked, stolen, replayed).

#### F-04 Sensitive account actions don't require recent authentication

- **Type:** Control gap
- **Where:** `backend/src/modules/security/security.module.ts` (`devices/:id/trust`, `sessions/revoke-others`)
- **What:** any valid session can mark a device as trusted (which skips the new-device email code
  for that device) or sign out all other sessions, including the owner's. Password change and
  account deactivation already require the password.
- **Impact:** a stolen session can make itself persistent and lock the owner out.
- **Remediation:** `POST /auth/reauthenticate` and a recent-authentication requirement on these
  routes and on MFA changes. Branch `phase-5/authentication-hardening`.
- **Status:** Fixed on `phase-5/authentication-hardening`: `POST /auth/reauthenticate` and
  `RecentAuthGuard` on device trust, sign-out-others and every MFA change; rotation does not renew it.

#### F-05 NFT operator approvals and Permit2 allowances are not discovered

- **Type:** Control gap
- **Where:** `backend/src/modules/security/approvals.service.ts`, `backend/src/modules/chains/evm.adapter.ts` `scanApprovalLogs`
- **What:** the approval scanner reads ERC-20 `Approval` logs only. `setApprovalForAll` grants
  (ERC-721/ERC-1155), the most common NFT-drain vector, are flagged by Copilot at signing time
  but never listed or revocable afterwards. Approvals to Permit2 are listed as ordinary ERC-20
  approvals without saying that Permit2 then needs its own signature-based allowance.
- **Remediation:** discover `ApprovalForAll` logs, verify with `isApprovedForAll`, offer a
  user-signed `setApprovalForAll(operator, false)`; label Permit2 and decode Permit2 calls.
  Branch `phase-5/blockchain-approval-security`.
- **Status:** Fixed in `phase-5/blockchain-approval-security`.
  - Discovery covers NFT operator approvals and Permit2's internal allowances (with expiry).
  - Revokes are user-signed: `setApprovalForAll(operator, false)` and Permit2 `lockdown`, each
    rebuilt and checked on the device.
  - The canonical Permit2 address is labeled, and Copilot decodes Permit2 calls.
  - Also fixed: ERC-721 single-token `Approval` logs were read as ERC-20 allowances, and an
    allowance of max uint160 wasn't counted as unlimited.
  - Remaining: signed but unused permits can't be discovered, and Solana delegates and TRC-20
    approvals aren't listed ([blockchain-integrations.md](blockchain-integrations.md)).

#### F-06 Security events are not measured or alerted on

- **Type:** Control gap
- **Where:** `backend/src/modules/security/security-events.service.ts`, `ops/monitoring/alerts.yml`
- **What:** security events (account lockouts, intent mismatches, revoked sessions) are stored and
  shown to the user, but there is no metric and no alert. A credential-stuffing wave or a burst of
  signing mismatches (a sign of server-side tampering) would go unnoticed by operators.
- **Remediation:** `payzen_security_events_total{type,severity}`, alert rules with tests, and an
  incident-response runbook. Branch `phase-5/security-monitoring`.
- **Status:** Fixed in code on `phase-5/security-monitoring`; **not connected to anyone**.
  - Metrics:
    - `payzen_security_events_total{type,severity}`
    - `payzen_security_event_write_failures_total`
    - `payzen_security_rejections_total{code}`, which also covers sign-in attempts with unknown
      emails
    - `payzen_rpc_disagreements{network}`
  - Alert rules: 9, in the `payzen-security` group, each tested firing and not firing with
    `promtool`.
  - Runbooks: [incident-response.md](incident-response.md).
  - **Still open:** no alert receiver is configured or verified, and there is no on-call rota.
    Both are manual, external steps.

#### F-07 The web vault is protected by a password, not by hardware

- **Type:** Theoretical risk (inherent to browser wallets)
- **Where:** `frontend/src/lib/wallet/vault-crypto.ts`, `vault-store.ts`
- **What:** the recovery phrase is encrypted with AES-256-GCM under a PBKDF2-SHA256 (600,000
  iterations) key derived from the wallet password and stored in IndexedDB. A copy of browser
  storage can be attacked offline at the speed of PBKDF2; script running in the page while the vault
  is unlocked can read the phrase. This is not equivalent to the mobile app's Keychain/Keystore.
- **Remediation:** documented honestly in [wallet-security.md](wallet-security.md); a hardware-backed
  option (WebAuthn PRF) is future work. No code change in Phase 5.
- **Status:** Open (accepted, documented).

#### F-08 Frontend CSP allows inline scripts

- **Type:** Control gap (known since Phase 1)
- **Where:** `frontend/next.config.ts`
- **What:** `script-src 'self' 'unsafe-inline'`. An HTML injection would execute; that matters more
  for a page that handles the wallet password.
- **Remediation:** nonce-based CSP (requires dynamic rendering).
- **Status:** Fixed on `phase-5/web-hardening`: `frontend/src/proxy.ts` sends
  `script-src 'self' 'nonce-…' 'strict-dynamic'` with a new nonce per request, in production builds.
  Every page is now rendered per request instead of prerendered. Checked in a browser against the
  production build: all scripts carry the nonce, the flows raise no violations, and an injected
  event handler is blocked. `style-src` still allows inline styles.

#### F-23 An approval scan that failed was shown as finding nothing

- **Type:** Confirmed vulnerability (precondition: a provider that refuses the log query)
- **Where:** `frontend/src/components/app/security/live-security.tsx`, `evm.adapter.ts`,
  `exception.filter.ts`
- **What:** the web screen ignored per-network errors and reported "No token approvals found" for
  networks it never read. Two of the default testnet providers in `.env.example` refuse the query:
  the API answered 500 for one and 413 "Malformed request body" for the other.
- **Impact:** a user could believe a wallet had no open approvals when nothing had been checked.
- **Found by:** the browser test, on `phase-5/web-hardening`.
- **Status:** Fixed on `phase-5/web-hardening`: a refused log query is 503 `RPC_UNAVAILABLE`; only
  body-parser errors are reported as a malformed body; the screen says "Scan incomplete" or "Scan
  failed" and names the unchecked networks. The providers' limits remain, see
  [blockchain-integrations.md](blockchain-integrations.md#provider-requirements-for-scanning).

#### F-09 One RPC provider can lie about chain state

- **Type:** Theoretical risk (known since Phase 2)
- **Where:** `backend/src/modules/chains/*`
- **What:** balances, allowances, approval logs and fee estimates are read from one provider at a
  time (failover, not quorum). *Correction to the first version of this report:* confirmations and
  reorg checks already require two providers to agree, when two or more endpoints are configured
  (`receiptAgreed`, `canonicalBlockHash`). With a single endpoint per network, nothing is compared.
- **Impact today:** testnets only. A dishonest provider could show a wrong balance or allowance. It
  could fake a confirmation only where a single endpoint is configured.
- **Remediation:** at least two independent endpoints per network before mainnet; quorum reads for
  allowances and limit-relevant balances. Tracked in [blockchain-integrations.md](blockchain-integrations.md#fallback-and-data-correctness-f-09).
- **Status:** Partially mitigated (configuration-dependent). Code unchanged in Phase 5.

#### F-20 Mobile signer took the chain id from the API's network list

- **Type:** Control gap (found while fixing F-01; precondition: a compromised API response)
- **Where:** `mobile/src/lib/wallet/chains/evm.ts` (`checkEvmIntent`, `checkEvmCall`, `checkEvmSwap`)
- **What:** the expected chain id came from `GET /networks`, and the check was skipped when it was
  null. An API that reported mainnet's chain id for a testnet would get a mainnet signature for the
  recipient and amount the user typed.
- **Impact:** the recipient and amount stay the user's own (still checked), so the loss is limited
  to sending real funds where the user meant to send test funds.
- **Remediation:** a fixed allow-list of the supported testnet chain ids in the app; anything else
  is refused, whatever the API says.
- **Status:** Fixed in `phase-5/wallet-signing-protection`. Substituting one supported testnet for
  another is still caught only by the API-provided chain id (testnet funds only).

### LOW

#### F-10 No cap on concurrent sessions

- **Type:** Control gap
- **Where:** `session.service.ts` `create`
- **What:** each sign-in adds a session; there's no upper bound per user. Old stolen sessions are
  never displaced, and the session list can grow without limit.
- **Remediation:** cap active sessions per user, revoking the least recently used. Branch
  `phase-5/session-device-security`.
- **Status:** Fixed on `phase-5/session-device-security`: `MAX_SESSIONS_PER_USER` (default 20),
  least recently used signed out; rotations not counted.

#### F-11 Verification emails can be triggered from many IPs for one victim

- **Type:** Control gap
- **Where:** `backend/src/modules/auth/challenge.service.ts` `issue`; throttles in `auth.controller.ts`
- **What:** resend, forgot-password and new-device codes are throttled per IP (5/min) and per
  account only for signed-in routes. An attacker with many IPs can send a stream of emails to one
  address.
- **Remediation:** per-account issuance cap per purpose and hour. Branch `phase-5/authentication-hardening`.
- **Status:** Fixed on `phase-5/authentication-hardening`: per-account hourly cap per purpose
  (6 verification, 6 reset, 10 new-device, 20 MFA sign-in); unchanged public response beyond it.

#### F-12 Dependency advisories

- **Type:** Advisory
- **Where / reachability:**

  | Package | Lockfile | Advisory | Reachable? |
  | --- | --- | --- | --- |
  | `cross-spawn` 7.0.6 | frontend (dev) | GHSA-ghv9-86vm-4v8m (critical), GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f | Build tooling on Windows only. **`docs/security.md` says this was fixed on 2026-12-05; that is true for the backend, not for the frontend lockfile** |
  | `minimatch` | frontend, mobile (dev) | GHSA-3924-r96c-gp9w (low) | Build tooling |
  | `effect` | backend (dev, via `prisma` CLI) | GHSA-7589-6fvf-x4pw (high) | Prisma CLI config loader only; accepted in Phase 4 |
  | `ws` | mobile (via `viem`) | GHSA-37g9-w4hg-h9qr (high) | React Native uses its native WebSocket; not loaded |
  | `glob`, `minimatch` | mobile (via Expo, Jest) | 5 moderate | Build/test tooling |

- **Remediation:** update the frontend lockfile now (dev-only, testable); mobile waits for the next
  Expo SDK upgrade, as decided in Phase 4. Add an SCA scan that runs on this private repository
  (branch `phase-5/audit-readiness`).
- **Status:** Partly fixed on `phase-5/security-foundation`: frontend `cross-spawn` 7.1.2 and
  `minimatch` 11.0.10 (`npm audit`: 0 vulnerabilities; web typecheck, lint and tests pass).
  Backend `effect` and the mobile advisories remain as described.
  **SCA added on `phase-5/audit-readiness`:** OSV-Scanner checks all three lockfiles in CI and
  weekly. The remaining advisories are listed as exceptions with these reasons and expire
  2027-03-31. The scan reports nothing else.
  **Fixed on `phase-5/web-hardening`:** the exceptions above are gone. npm `overrides` bring `effect`
  to 3.22.6 (backend), and `ws` 8.23.1, `glob` 14.0.8, `minimatch` 11.0.11 and `test-exclude` 7
  (mobile). `npm audit` and OSV-Scanner report 0 advisories. Verified with the backend suite, the
  Prisma CLI, mobile tests with coverage, Expo fingerprint and an Android bundle export. Not run on a
  physical device. See [security-testing.md](security-testing.md#dependency-advisories).
  **Reopened 2026-12-10:** three new moderate advisories on `css-what` 6.2.2 (GHSA-2xp8-p559-r942,
  GHSA-4x64-245j-54h4, GHSA-9j36-46c5-8qff; fixed only in 8.1.0), mobile only, via `react-native-svg`
  -> `css-select`. Accepted until 2027-01-09 in `mobile/osv-scanner.toml`: the code is in
  react-native-svg's `css/` module, which only `SvgCss`, `SvgCssUri` and `SvgWithCss` load, and the app
  draws with the plain `Svg` primitives and never parses SVG or CSS from a string or URL. An npm
  override to `css-what` 8 would put a major version under a library that asks for 6 and couldn't be
  tested on a device here. Re-check when `react-native-svg` or `css-select` moves to `css-what` 8.
  **Fixed 2026-12-30:** the `css-what` exceptions are gone, and newer advisories are fixed too.
  `overrides` in `backend/package.json` move `mysql2` and the `axios` and `semver` under `tronweb`;
  in `mobile/package.json` they move `css-what`, `domutils`, `es-toolkit`, `parse5` and `minimatch`.
  `css-what` 8, `domutils` 4 and `parse5` 8 are major versions above what their parents ask for.
  `domutils` 4 breaks the default adapter of `css-select` 5; `react-native-svg`, its only user here,
  supplies its own adapter, and its CSS selector matching was checked in Jest. Not run on a device.

#### F-13 No IDOR regression tests

- **Type:** Control gap (no vulnerability found)
- **What:** every service method reviewed scopes queries by the signed-in user, and foreign rows
  return 404. Nothing tests that across all 30 id-bearing routes, so a future change could
  regress silently.
- **Remediation:** a negative-authorization test matrix. Branch `phase-5/api-security-hardening`.
- **Status:** Fixed on `phase-5/api-security-hardening`: `test/integration/authorization-matrix.test.ts`
  sends another user's ids to 29 id routes and 12 id-bearing body fields (48 tests). Each must give
  the same answer as a random id and leave the owner's data unchanged. The matrix catches a
  deliberately unscoped query. No vulnerability was found. See [security-testing.md](security-testing.md).

#### F-14 Security CI gaps on this plan

- **Type:** Control gap
- **What:** GitHub's dependency review API answers 403 for this private repository (the job is now
  skipped there and says why); CodeQL and secret push protection are unavailable on the plan.
  There is no SAST and no license check.
- **Remediation:** Semgrep, OSV-Scanner and a license allow-list in CI. Branch `phase-5/audit-readiness`.
- **Status:** Fixed on `phase-5/audit-readiness`: `.github/workflows/security-scan.yml` runs on
  pull requests, `main` and weekly:
  - **Semgrep:** blocks on ERROR. The first run found one real issue (F-22) and two false
    positives marked inline; WARNING/INFO results are triaged.
  - **OSV-Scanner:** all lockfiles.
  - **License policy:** found F-21.
  
  CodeQL, dependency review and push protection remain unavailable on this plan.

#### F-22 TOTP-secret decryption accepted truncated GCM tags

- **Type:** Confirmed vulnerability (precondition: write access to the database)
- **Where:** `backend/src/modules/auth/totp.ts` `decryptSecret`
- **What:** the decipher was created without `authTagLength`, and the tag comes from the stored
  string. Node accepts GCM tags from 4 to 16 bytes, and a prefix of the real tag verifies. Someone
  able to write `user_mfa.totp_secret_enc` could therefore aim for a 32-bit tag instead of a 128-bit
  one. With that much access they could already delete the row, so the practical impact is low.
- **Found by:** Semgrep (`gcm-no-tag-length`) on `phase-5/audit-readiness`.
- **Status:** Fixed on `phase-5/audit-readiness`: `authTagLength: 16`. A new test shows a 4-byte
  tag prefix was accepted before the fix and is refused after it. Backup archives were not
  affected: their tag is always read as 16 bytes.

### INFORMATIONAL

#### F-15 Copilot has no threat-intelligence source and no CRITICAL level

Copilot decodes calldata and applies heuristics (unlimited approval, operator approval, look-alike
address, approval to an EOA, …), states that no threat feed is configured, and rates low/medium/high.
That is accurate; it's the right foundation for a pluggable engine. Branch
`phase-5/transaction-risk-engine`.

**Addressed in `phase-5/transaction-risk-engine`:**
- The checks are named rules over collected facts; each indicator carries its rule and a
  recommendation.
- `critical` is reserved for an unlimited or collection-wide permission to a non-contract address,
  and for a provider's confirmed listing.
- A provider interface is in place, with a "not configured" default and unavailable-never-clean
  handling.
- Analyses are always non-blocking.
- **Still no provider is configured:** choosing one is an external, contractual step.

See [transaction-risk.md](transaction-risk.md).

#### F-16 No server-side request forgery surface found

Outbound requests from the backend go to fixed or operator-configured URLs only: RPC URLs
(`RPC_URLS_*`), TronGrid, LI.FI (fixed base URL and paths; user input only in the encoded query
string), Resend, the Expo push service, Sentry. No route accepts a URL that the
server then fetches. Re-check whenever a feature adds one (dApp metadata, token icons, webhooks).

#### F-17 No inbound webhooks

The API exposes no webhook receivers, so there is no signature verification to review. Any future
receiver must verify an HMAC over the raw body with a timestamp tolerance and be idempotent.

#### F-18 SQL injection review

Queries go through Prisma. Raw queries in application code (the transaction monitor's claim, health
and migration checks, the monitor-lag metric) use tagged-template parameters.

*Corrected on `phase-5/api-security-hardening`:* the retention job also uses `$executeRawUnsafe`,
an earlier version of this entry missed it. It interpolates only table names and conditions from
the constant `RETENTION_RULES`; the cutoff and batch size are bound parameters. No user input
reaches it. The test helper's `$executeRawUnsafe` reads table names from `pg_tables`.

#### F-19 Passkeys are not implemented

Passkeys need a stable relying-party domain (none is deployed) and native platform integration in
the mobile app. Deferred with reasons in [authentication.md](authentication.md); not counted as a
vulnerability.

#### F-21 The mobile app depends on WalletConnect packages under a commercial license

Not a security vulnerability, but a licensing obligation found by the license check.
- **Packages:** `@walletconnect/core`, `sign-client`, `utils`, `types`, `pay`,
  `react-native-compat` (2.26.1) and `@reown/walletkit` (1.7.0), all in `mobile/package-lock.json`.
- **License:** the "WalletConnect Community License Agreement" (release date 20 August 2025). It is
  source-available, not open source.
  - Use is royalty-free for development and non-commercial research.
  - Above **500 monthly active users or 2,500,000 RPC calls a month**, a paid commercial license
    with Reown is required. Reown determines this and can change the thresholds.
  - Rights in modifications or derivative works are assigned to Reown.

PAYZEN doesn't modify these packages.

- **Status:** Open. Needs a decision by the project owner, with legal advice, before any public
  launch:
  - accept the terms and track usage against the thresholds,
  - obtain a commercial license, or
  - replace WalletConnect in the mobile app.
  
  The license check allows these packages only through a documented exception that names this
  finding. This is not legal advice.

## Not findings

Reviewed and found sound: password hashing (Argon2id), session token generation and hashing,
cookie flags, CSRF token binding and Origin checks, challenge attempt counting (atomic), login
lockout, ownership scoping in wallets, transactions, payments, notifications, security, swaps; the
mobile app's intent verification (apart from F-20); the backend's signed-transaction verification and single-use intents;
log redaction.
