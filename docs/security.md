# Security and threat model

## Controls in place

| Area | Control |
| --- | --- |
| Custody | No key material accepted or stored; strict request schemas; signing only on the client |
| Passwords | Argon2id (64 MiB, t=3); policy; timing-equalised unknown-email path |
| Sessions | Opaque 256-bit tokens, hashed at rest, HttpOnly/SameSite=Lax/Secure/`__Host-`; absolute + idle expiry; immediate server-side revocation |
| CSRF | SameSite, JSON-only bodies, Origin allow-list, session-bound HMAC token |
| Brute force | Per-IP throttles (auth 10/min, codes 5/min), per-account lockout, 5-attempt codes counted atomically |
| Enumeration | Identical responses for register/forgot/login regardless of registration |
| Authorization | Private-by-default guard; every query scoped by `user_id`; foreign rows → 404; roles for admin |
| Validation | zod everywhere, unknown keys rejected, decimal-string amounts, 64 KB body cap, JSON-only |
| Injection | Prisma parameterised queries; the one raw query (monitor claim) uses tagged-template parameters |
| Transport/headers | Helmet (CSP, frame-ancestors none, no-referrer, HSTS in production), CORS allow-list with credentials |
| Transactions | Intent binding (signer + fields), single-use intents in a DB transaction, idempotency keys, mainnet gate, fee-cap limit, chain-only confirmation |
| Logging | pino with redaction; no bodies, cookies or auth headers logged; truncated IPs; audit metadata redacted (`password`, `code`, `token`, `signature`, `mnemonic`…) |
| Secrets | Validated env, names-only error messages, `.env` gitignored, production refuses insecure settings |
| Availability | Health/readiness endpoints, RPC failover lists, deferred rebroadcast, graceful shutdown |

## Threat model

| Threat | Attack | Mitigations | Residual risk / next step |
| --- | --- | --- | --- |
| **Account takeover** | Credential stuffing, phishing | Argon2id, lockout, throttles, new-device emailed code, sign-in notifications, session list + remote sign-out | Email compromise defeats the code. Add passkeys/TOTP and breached-password checks |
| **Session theft** | XSS cookie theft, network sniffing | HttpOnly + Secure cookies, CSP on the API, HSTS, hashed tokens, idle expiry, revocation | Frontend XSS could still act as the user in-page; tighten the frontend CSP (currently not set by Next config) |
| **Unauthorized wallet access** | Using PAYZEN to move funds | Server holds no keys; every transaction needs the user's wallet signature | A malicious frontend build could request signatures. Use subresource integrity, a locked-down deploy pipeline, wallet-side display |
| **Transaction manipulation** | Swapping recipient/amount between review and signing | Intent binding: EVM signer recovery + field comparison; Solana exact message-byte match; wallet-broadcast hashes compared on-chain; mismatch → reject + HIGH security event | A wallet that re-writes transactions it signs (rather than broadcasts) would be rejected; document supported wallets |
| **Replay** | Re-submitting a signed tx or intent | Intents are single-use (conditional update in a DB transaction); chain nonces / blockhash expiry; idempotency keys | None material |
| **Duplicate payments** | Retries, double clicks | Idempotency-Key (request hash bound), `UNIQUE(intent_id)`, `UNIQUE(requester, idempotency_key)`, request PAID via conditional update | Clients must reuse the key on retry (the frontend client exposes `newIdempotencyKey`) |
| **Malicious contracts** | Unlimited approvals, `setApprovalForAll`, permit phishing, address poisoning | Copilot decoding + indicators, approval discovery + revoke flow | No threat-intelligence feed configured; heuristics can miss novel attacks (stated in every analysis) |
| **RPC provider compromise** | Lying about balances, receipts or chain id | Provider abstraction + failover; `chainId` asserted in the live check; confirmations required | A single lying provider could fake receipts. For mainnet: quorum reads across ≥2 independent providers for confirmations and balances |
| **API abuse** | Scraping identities, flooding prepare/quote | Throttles per route, auth required for identity resolution, discoverability opt-out | In-memory throttle storage is per instance; move to Redis storage when horizontally scaled |
| **Data exposure** | DB leak, logs, notifications | Hashes for tokens/codes, truncated IPs, redacted logs/audit, notification bodies without addresses/balances, masked emails for SUPPORT | Encrypt the DB at rest (managed Postgres), restrict DB network access, rotate `SESSION_SECRET` with a dual-key window |
| **Insider / admin misuse** | Suspending or viewing users | Role checks, every admin action audited with reason | Add four-eyes approval for status changes and an admin MFA requirement |

## Known findings

| Finding | Severity | Status |
| --- | --- | --- |
| `npm audit`: `effect` ReDoS (GHSA-7589-6fvf-x4pw) via `prisma` CLI → `@prisma/config` | High (advisory) | **Not reachable at runtime**: only the Prisma CLI's config loader uses it, on our own config file. The runtime client doesn't include it. The suggested fix downgrades to Prisma 6, so it's accepted until Prisma ships a patched `@prisma/config`. Re-check on every Prisma upgrade. |
| Frontend has no Content-Security-Policy header | Medium | Open: add a CSP to `next.config.ts` before production |
| Rate-limit counters are per process | Low (single instance) | Open: Redis throttler storage when scaling out |
| Retention cleanup jobs not implemented | Medium (privacy) | Open: see [database.md](database.md#retention-policy-to-implement-as-scheduled-jobs-before-production) |
| No real testnet broadcast performed | Process | Open: needs a funded testnet wallet |

## Web wallet (Phase 1)

| Threat | Control | Status |
| --- | --- | --- |
| Recovery phrase or key reaching the server | Keys generated and encrypted in the browser; only public addresses and signed transactions are sent; E2E inspects every API request body | Built and tested |
| Copied vault record (disk image, sync, malware reading browser storage) | PBKDF2-SHA256 600k + AES-256-GCM, wallet password of 10+ mixed characters, never stored | Built |
| Malicious script in the page (XSS) waiting for the wallet password | Production CSP (no third-party scripts, `connect-src 'self'`, no framing); no analytics SDK. Residual risk: `script-src 'unsafe-inline'` | Partly mitigated; hardware-backed keys (WebAuthn PRF) planned |
| Signed transaction swapped or altered between review and broadcast | Backend verifies signer and every reviewed field before broadcasting; mismatch recorded as a high-risk event | Built; contract-tested against the web signer |
| Double submission | Idempotency-Key reused across retries of the same submission | Built |
| Wrong network | Only backend-transactable testnets offered; chain id pinned in the prepared transaction and verified | Built |

Details: [wallet-connection.md](wallet-connection.md).

## Mandatory before real funds or mainnet
Independent security review of the backend and frontend, a penetration test, a review of the signing UX against wallet phishing, multi-provider RPC verification, legal and compliance review (KYC/AML obligations depend on features and jurisdictions), incident response runbook, bug bounty. See [production-readiness.md](production-readiness.md).
