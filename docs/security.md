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
| **API abuse** | Scraping identities, flooding prepare/quote | Throttles per route and per account, auth required for identity resolution, discoverability opt-out; counters shared through Redis across instances when `REDIS_URL` is set | Without Redis (or while it is down) counters are per instance; set `REDIS_URL` whenever 2+ instances run |
| **Data exposure** | DB leak, logs, notifications | Hashes for tokens/codes, truncated IPs, redacted logs/audit, notification bodies without addresses/balances, masked emails for SUPPORT | Encrypt the DB at rest (managed Postgres), restrict DB network access, rotate `SESSION_SECRET` with a dual-key window |
| **Insider / admin misuse** | Suspending or viewing users | Role checks, every admin action audited with reason | Add four-eyes approval for status changes and an admin MFA requirement |

## Known findings

| Finding | Severity | Status |
| --- | --- | --- |
| `npm audit`: `effect` ReDoS (GHSA-7589-6fvf-x4pw) via `prisma` CLI → `@prisma/config` | High (advisory) | **Fixed 2026-12-08** with an npm `override` (`effect` 3.22.6). History: **not reachable at runtime**: only the Prisma CLI's config loader uses it, on our own config file. The runtime client doesn't include it. The suggested fix downgrades to Prisma 6, so it's accepted until Prisma ships a patched `@prisma/config`. Re-check on every Prisma upgrade. |
| Frontend CSP kept `script-src 'unsafe-inline'` | Medium | **Fixed 2026-12-08**: a per-request nonce with `strict-dynamic` (`frontend/src/proxy.ts`), so pages are rendered per request ([security-findings.md](security/security-findings.md) F-08) |
| Rate-limit counters were per process | Low (single instance) | **Resolved 2026-12-07** in code: shared Redis storage (atomic Lua sliding window, per IP and per account, fail-safe local fallback, alert), tested with two instances ([infrastructure.md](infrastructure.md#redis)). Effective only once `REDIS_URL` is set in each multi-instance environment. Correct `TRUST_PROXY` is still required, or users behind a proxy share one bucket |
| `src/lib/market/coingecko.server.ts` (web) has no `server-only` guard | Low | The key is read only by route handlers and was absent from every client bundle (checked 2026-12-05). Add `import "server-only"` so a future client import fails the build |
| Retention cleanup jobs not implemented | Medium (privacy) | **Partly resolved 2026-12-07**: expired operational data is deleted by the `retention-cleanup` job; transactions, payments, audit logs and security events are never deleted by it. Deactivated accounts' personal data is scrubbed after the 30-day grace period (`account-erasure` job, Phase 7). Still open: archiving old audit logs ([database.md](database.md#retention)) |
| RPC provider URLs (and their API keys) could reach logs through error causes and viem's "Request body" text | Medium | **Fixed 2026-12-07**: errors are serialized through `serializeError` (URLs reduced to host, bearer credentials and JSON-RPC bodies removed, causes included and scrubbed); credential-named fields are redacted in every log line; covered by tests ([logging.md](logging.md)) |
| No secret scanning in CI | Medium | **Resolved in code 2026-12-07**: gitleaks over the full history on every PR and push; history scan clean. GitHub push protection is unavailable for this private repository on its plan ([secrets.md](secrets.md#scanning)) |
| No real testnet broadcast performed | Process | Open: needs a funded testnet wallet |
| `npm audit`: `ws` memory exhaustion via unbounded pong responses (GHSA-37g9-w4hg-h9qr), through viem, `@solana/kit` and TronWeb's ethers | High (advisory) | **Fixed 2026-12-05**: `ws` 8.23.1 everywhere (backend: viem updated in range and a scoped npm `overrides` for TronWeb's ethers; web: viem updated in range, 0 production advisories left). It was not reachable anyway: the backend adapters use HTTP transports only and the browser uses its native WebSocket |
| `npm audit`: `cross-spawn` command injection on Windows (GHSA-ghv9-86vm-4v8m and related) | Critical (advisory) | **Fixed** in the backend 2026-12-05 and in the web app 2026-12-07 (the web lockfile had kept 7.0.6; found in the Phase 5 review, F-12): `cross-spawn` 7.1.2 via `npm audit fix` (install/CLI tooling only) |
| Mobile `npm audit --omit=dev`: 20 moderate, 2 high (`ws` via viem; `glob`/`minimatch` via Expo tooling) | Review | **Fixed 2026-12-08** with npm `overrides` (0 advisories; [security-findings.md](security/security-findings.md) F-12). History: not changed in Phase 4: lockfile changes can't be device-tested here. React Native uses its native WebSocket, and glob/minimatch run at build time. Upgrade with the next Expo SDK update and re-audit before the first store release |
| TronWeb pulls in `ethers` 6 and `axios` | Low (supply chain) | Only TronWeb's codec, protobuf and crypto helpers are used; its HTTP client is not. Pinned to an exact version (6.5.2) |

## Web wallet (Phase 1)

| Threat | Control | Status |
| --- | --- | --- |
| Recovery phrase or key reaching the server | Keys generated and encrypted in the browser; only public addresses and signed transactions are sent; E2E inspects every API request body | Built and tested |
| Copied vault record (disk image, sync, malware reading browser storage) | PBKDF2-SHA256 600k + AES-256-GCM, wallet password of 10+ mixed characters, never stored | Built |
| Malicious script in the page (XSS) waiting for the wallet password | Production CSP (nonce-based scripts, no third-party scripts, `connect-src 'self'`, no framing); no analytics SDK. Residual risk: a compromised dependency runs with the page's rights | Partly mitigated; hardware-backed keys (WebAuthn PRF) planned |
| Signed transaction swapped or altered between review and broadcast | Backend verifies signer and every reviewed field before broadcasting; mismatch recorded as a high-risk event | Built; contract-tested against the web signer |
| Double submission | Idempotency-Key reused across retries of the same submission | Built |
| Wrong network | Only backend-transactable testnets offered; chain id pinned in the prepared transaction and verified | Built |

Details: [wallet-connection.md](wallet-connection.md).

## Phase 2: new networks, provider pool, tokens, indexer

### Per-adapter threat model

| Adapter / network | Threat | Control | Residual risk |
| --- | --- | --- | --- |
| **EVM (all, incl. BNB testnet, OP Sepolia, Avalanche Fuji)** | Signed tx differs from the reviewed one (recipient, value, data, chain) | Signer recovery plus field comparison | — |
| | Different nonce replaces another pending transaction | Nonce must equal the prepared one | Wallet-broadcast mode lets the wallet pick the nonce (then only fields are compared) |
| | Raised gas limit / fee cap drains the fee balance | Gas ≤ 1.5×, cap ≤ 2×, worst-case fee ≤ 2× the reviewed one | — |
| | **EIP-7702 authorization delegates the account to a contract** (full takeover) | Only legacy, EIP-2930, EIP-1559 accepted; type 4 and blob txs refused on both paths; access lists refused | Wallets that sign 7702 authorizations off-transaction are outside PAYZEN's view |
| | RPC endpoint for the wrong chain (misconfiguration, DNS hijack) | `eth_chainId` pinned per endpoint before use; mismatch disables it | A compromised endpoint that reports the right chain id |
| | Lying provider fakes a receipt/confirmation | With 2+ providers, receipts must agree (block hash + status) before final; otherwise held below final | Single-provider deployments; colluding providers |
| | BNB Smart Chain: validator-set chain with fast finality; reorgs rare but possible | 5 confirmations + canonical hash re-check in the indexer | Testnet only; mainnet depth to be reviewed |
| | Avalanche: one confirmation is final (Snowman) | `requiredConfirmations: 1` + quorum receipt check | Relies on correct node acceptance |
| | OP Stack: L1 data fee in the cost | Receipt `l1Fee` added to the recorded fee | Pre-signing estimate shows L2 fee only (L1 fee shown after inclusion) |
| **TRON (Nile)** | Node builds a different transaction than requested | Transactions built locally from a reference block; decoded and compared before returning | — |
| | Signed bytes differ from the reviewed ones | `raw_data_hex` must match exactly; id recomputed; one signature recovering to the account | — |
| | JSON re-encoding by the node changes what is broadcast | Exact signed bytes via `broadcasthex` | — |
| | Replay (TRON has no nonces) | Expiration = intent lifetime (10 min), TaPoS reference block, network rejects duplicate ids, single-use intents | — |
| | Wrong-network endpoint (mainnet vs Nile) | Endpoint pinned to the genesis block id | — |
| | Unbounded energy burn | `fee_limit` = simulated energy × price × 1.3, capped at the chain maximum | Dynamic-energy contracts may cost more than simulated; the tx then fails with the fee limit spent (shown as the max fee) |
| | EVM address pasted for TRON (or vice versa) | Base58check-only validation per family; hex forms rejected | — |
| | TronGrid API key leakage | Key sent only to `*.trongrid.io`; URLs logged as host only | — |
| **Solana** | Wrong-cluster endpoint | Genesis hash pinned per endpoint | — |
| **Provider pool** | Provider outage or slowness | Per-attempt timeout, exponential backoff with jitter, circuit breaker, failover | All providers down: `503 RPC_UNAVAILABLE`, nothing sent |
| | Quota exhaustion | Per-network concurrency limit | Shared limits across instances need Redis |
| | Duplicate broadcast | Broadcasts fail over at most once per endpoint; the hash is stored before broadcasting; "already known" maps to the same hash | — |
| | API keys in RPC URLs reaching logs/API | Only hosts are logged, exposed in `/networks/:id/status` or stored in indexer errors | — |
| **Token registry** | Impersonation: custom "USDC" | Custom tokens never `verified`, kept out of `/networks/:id/assets`, `symbolCollision` flag; contract address is the identity | UI must show the custom/collision warning |
| | Malicious token names (RTL override, zero-width, control chars) | Stripped and length-capped before storage | — |
| | User-supplied metadata | Schema rejects it; metadata read from the chain | — |
| | Registry entry wrong or contract changed | `validate()` and `check:live` compare code, decimals and symbol; mismatch disables the token | Proxy contracts can change logic without changing metadata |
| **Indexer** | Invented or premature deposits | Only chain data; `PENDING` until depth and a canonical-hash re-check; failed txs never shown as received | — |
| | Reorg after detection | Block-hash mismatch → `REORGED`, user tx `DROPPED` with reason, range rescanned; re-included transfers return to pending | Reorgs deeper than the confirmation depth |
| | Duplicate processing / multiple instances | Unique (network, tx, event, recipient); leased cursors | — |
| | Spam tokens in history | Only registry tokens (verified, or custom ones a user added) are recorded | A user-added custom token can still be spam: it's the user's choice and marked custom |

## Phase 3: mobile app

| Area | Threat | Control | Residual risk / to verify on devices |
| --- | --- | --- | --- |
| Session | Session token read from the OS cookie file or not wiped at logout | Bearer token in Keychain/Keystore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`), no cookies; deleted locally on logout even offline and on `SESSION_EXPIRED`; rotated daily | Jailbroken/rooted phones can read the Keychain/Keystore |
| Session | CSRF against bearer sessions | Bearer tokens are never sent ambiently, so CSRF doesn't apply; cookie sessions keep every CSRF layer; malformed bearer headers are rejected, not ignored | — |
| Devices | Device id lost or spoofed | Random 192-bit device key in secure storage, only its hash stored; OTP for new devices bound to that key | A copied key + password + inbox access passes the new-device check |
| Keys | Phrase or keys leave the phone | Derived per signature and wiped; only public addresses and signed payloads are sent; no analytics; `no-console` lint rule | JS runtimes can't guarantee memory wiping |
| Signing | Server (compromised or buggy) prepares a different transaction than reviewed | The phone decodes the prepared bytes (EVM fields, TRON protobuf, Solana message) and checks recipient, amount, token, chain, fee limit and the user's own input before asking for Face ID; unknown Solana programs, lookup tables, extra TRON actions, EIP-7702 and access lists are refused | Token metadata (contract, decimals) comes from PAYZEN's registry, which the backend validates on-chain |
| Signing | Biometric prompt bypass | Keychain items bound to biometrics in dev/store builds (`requireAuthentication`), plus an app-level LocalAuthentication check | Biometric changes invalidate bound items: the wallet must be restored from its phrase (the app says so) |
| App switcher | Balances or a phrase visible in the recents snapshot | Cover view whenever the app isn't active; FLAG_SECURE on phrase screens | Android may snapshot before the cover renders on some versions: verify on devices |
| Push | Sensitive data on the lock screen or in Apple/Google/Expo logs | Fixed per-kind titles and "Open PAYZEN for details."; payload carries opaque ids only; Android channels use private lock-screen visibility; tokens removed on logout, device removal and "sign out everywhere" | Expo, APNs and FCM see delivery metadata (token, time) |
| Push | Tapped notification routes to an attacker-chosen screen | Only UUIDs are read from the payload; routes are built in the app | — |
| WalletConnect | Malicious dApp or phishing domain | Reown Verify result shown; INVALID or scam-flagged domains can't be connected; only enabled EVM testnets and three methods are shared; apps that require mainnet are refused | Verify "UNKNOWN" domains can still be connected after a warning |
| WalletConnect | Permit/order signatures that drain tokens without a transaction | Typed data is shown in full; permit/order/delegation types and spender fields are flagged as dangerous and need an extra acknowledgement; domain chain must match the session | Novel signature schemes may not match the heuristics |
| WalletConnect | dApp transaction differs from what's signed, or skips review | `eth_sendTransaction` goes through `/transactions/prepare-call` (pricing, simulation, Copilot), the phone checks target/calldata/value/chain before signing, the backend verifies again; gas and fees always come from PAYZEN | Calldata of arbitrary contracts is shown as a selector, not decoded |
| WalletConnect | Session keys stolen from storage | Relay keys are in AsyncStorage (SDK default); they let an app send requests, never sign | A stolen relay key lets an attacker send requests that still need the user's approval |
| Dependencies | Supply chain of the WalletConnect SDK | Exact versions pinned (`@reown/walletkit` 1.7.0, `@walletconnect/*` 2.26.1) | Large dependency tree; re-audit on updates |

## Mandatory before real funds or mainnet
Independent security review of the backend and frontend, a penetration test, a review of the signing UX against wallet phishing, multi-provider RPC verification, legal and compliance review (KYC/AML obligations depend on features and jurisdictions), incident response runbook, bug bounty. See [production-readiness.md](production-readiness.md).
