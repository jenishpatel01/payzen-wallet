# Threat model

Scope: the API (`backend/`), the web app (`frontend/`), the mobile app (`mobile/`), their CI/CD
and operations tooling. Reviewed 2026-12-07 for Phase 5. Findings referenced as F-nn are in
[security-findings.md](security-findings.md).

## Assets

| Asset | Where it lives | Worst outcome |
| --- | --- | --- |
| Recovery phrase / private keys | Web: IndexedDB, encrypted with the wallet password. Mobile: Keychain/Keystore via `expo-secure-store` | Theft of all funds on every chain |
| User's intent at signing time | Client memory | Signing something other than what was reviewed |
| Session tokens | Web: HttpOnly `__Host-` cookie. Mobile: SecureStore, sent as Bearer | Account takeover until expiry or revocation |
| Account data | PostgreSQL: email, addresses, contacts, payment history, security events | Privacy loss, targeted phishing |
| Authentication secrets | PostgreSQL: Argon2id password hashes, HMAC'd challenge codes, encrypted TOTP secrets, hashed backup codes | Offline cracking, MFA bypass |
| Server secrets | Platform secret store: `SESSION_SECRET`, `MFA_ENCRYPTION_KEY`, provider keys, DB URLs | Session forgery, MFA secret disclosure, provider abuse |
| Backups | Encrypted (AES-256-GCM, key from `BACKUP_PASSPHRASE` via scrypt) in object storage | Same as account data if the passphrase leaks |

## Actors

| Actor | Capabilities assumed |
| --- | --- |
| Anonymous internet attacker | Any HTTP request, many IPs, credential lists, phishing pages |
| Attacker with a stolen session token | Acts as the user via the API until the session ends |
| Attacker with the user's mailbox | Receives codes and reset links |
| Malicious dApp (WalletConnect) | Sends arbitrary transaction and signature requests |
| Compromised API / server component | Returns arbitrary data to clients, including crafted unsigned transactions |
| Dishonest RPC provider | Returns false balances, receipts or chain ids |
| Malicious or compromised dependency | Code execution in build, server or client |
| Insider with database or admin access | Reads data, changes user status |

## Trust boundaries

```
 user ── device (keys, signing, intent check) ──TLS── API (sessions, intents, verification) ── PostgreSQL
                                                         │
                                                         ├── RPC providers (untrusted data)
                                                         ├── email / push / swap / market providers
                                                         └── metrics, logs (no secrets)
```

1. **Device ↔ API.** The API is trusted for availability and convenience, **not** for what gets signed:
   clients verify every prepared transaction against the user's own input (mobile since Phase 3;
   web from Phase 5, F-01).
2. **API ↔ chain.** RPC responses are data, not truth: chain id is asserted, confirmations are
   counted, signed transactions are decoded and compared locally. One provider can still lie (F-09).
3. **API ↔ database.** Every query is scoped by the signed-in user; foreign ids return 404.
4. **CI ↔ production.** Workflows hold no production secrets outside protected environments; the
   production deploy refuses to run without required reviewers.

## Threats and controls

| Component | Threat | Control | Gap |
| --- | --- | --- | --- |
| Signing (web) | Server-crafted transaction differs from the user's request | Intent verification before signing: chain, from, to, value, token calldata, fee ceiling, no access list, no EIP-7702 | F-01 (fixed by `wallet-signing-protection`) |
| Signing (mobile) | Same | Same checks, plus biometric confirmation; chain ids pinned in the app | F-20 (fixed by `wallet-signing-protection`) |
| Signing (server) | Signed transaction altered after review | Signer recovery + field comparison against the single-use intent; mismatch → HIGH security event | — |
| Key storage (web) | Copied browser profile, in-page script | PBKDF2 600k + AES-GCM, CSP, no third-party scripts | F-07, F-08 |
| Key storage (mobile) | Stolen or rooted device | Keychain/Keystore, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, optional biometric gate | Rooted devices can read app memory while unlocked |
| Sign-in | Credential stuffing | Argon2id, per-IP and per-account throttles, lockout, new-device code | — |
| Sign-in | Mailbox compromise | Optional TOTP + backup codes; reset requires the second factor when enabled | F-02 |
| Sessions | Token theft and replay | Hashed tokens, idle + absolute expiry, rotation with reuse detection, revocation, session cap | F-03, F-10 |
| Sensitive actions | Stolen session escalates | Recent authentication for device trust, signing out others, MFA changes | F-04 |
| Approvals | Forgotten unlimited / operator / Permit2 approvals | Discovery (ERC-20, NFT operators, Permit2 allowances), on-chain re-check, user-signed revoke rebuilt on the device | F-05 (fixed by `blockchain-approval-security`) |
| Transaction risk | Scam recipients, drainer contracts | Modular rules, explained warnings, critical level for verified drainer patterns, pluggable threat-intel provider (none configured), no auto-blocking | F-15 (addressed by `transaction-risk-engine`) |
| API | IDOR, CSRF, injection, error leakage | Ownership scoping, CSRF token + Origin, zod, Prisma, uniform error bodies | F-13 fixed: authorization matrix (see security-testing.md) |
| API | SSRF | No user-supplied URL is fetched | F-16 |
| Chain data | Dishonest provider | Endpoint identity pinning, failover, two-provider agreement on confirmations when 2+ endpoints are configured | F-09 (partial) |
| Supply chain | Malicious or vulnerable package, license obligations | Lockfiles, `npm ci`, pinned actions and images, npm audit, OSV-Scanner on all lockfiles, Semgrep, license policy, gitleaks | F-12 (accepted advisories, expiring), F-14 fixed, F-21 open |
| Operations | Undetected attack | Security-event metrics and alerts, runbooks | F-06 fixed in code; no receiver connected |
| Backups | Leaked dump | Encrypted before upload, separate key, restore drill | — |

## Out of scope

- Compromise of the user's device operating system or browser.
- A malicious build of the web app served from PAYZEN's own origin. Client-side checks can't defend
  against a client that is itself malicious; the controls are the release pipeline, pinned
  dependencies, and the mobile app as an independently distributed client.
- Social engineering that convinces a user to reveal their recovery phrase.
