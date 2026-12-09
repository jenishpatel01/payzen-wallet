# System architecture (auditor overview)

Read against commit `9d813d6` on `main` (2026-12-08) plus the Phase 7 branches. Every statement
here names the file it was checked in. Older design notes: [../architecture.md](../architecture.md)
(backend modules, send pipeline, jobs), [../blockchain-architecture.md](../blockchain-architecture.md),
[../security/wallet-security.md](../security/wallet-security.md).

## 1. What PAYZEN is

A **non-custodial** multi-chain wallet with payments features (requests, links, recurring payments,
`@username` addressing), a portfolio view, a transaction-risk "Copilot", token-approval management
and an optional swap integration. Three deployable parts share one API:

| Part | Stack | Where keys live |
| --- | --- | --- |
| API (`backend/`) | Node 24, NestJS 12, Prisma 7, PostgreSQL 18, optional Redis | **Never.** The server stores public addresses only |
| Web app (`frontend/`) | Next.js 16, React 19, viem | Browser IndexedDB, recovery phrase encrypted with the wallet password (PBKDF2-SHA256 600k → AES-256-GCM) |
| Mobile app (`mobile/`) | Expo SDK 58, React Native 0.88, viem, @scure/bip32/39, @noble/curves | iOS Keychain / Android Keystore via `expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, optional biometric binding |

PAYZEN deploys **no smart contracts** (no Solidity or other contract source in the repository;
see [smart-contract-review.md](smart-contract-review.md)).

**Mainnet is off.** The API refuses to prepare or submit on a non-testnet network unless
`ALLOW_MAINNET=true` (`backend/src/modules/chains/chains.service.ts`, `transactableNetwork`), and
both clients pin the EVM chain ids they will sign for to testnets in code
(`frontend/src/lib/wallet/intent.ts` `SIGNABLE_EVM_CHAINS`,
`mobile/src/lib/wallet/chains/evm.ts` `SIGNABLE_EVM_CHAIN_IDS`). Enabling mainnet therefore needs a
server setting **and** reviewed client releases.

## 2. Components and trust boundaries

```mermaid
flowchart LR
  subgraph Device["User device (trusted for keys and intent)"]
    W["Web app\nIndexedDB vault"]
    M["Mobile app\nKeychain / Keystore"]
  end
  subgraph Platform["Hosting platform (not yet provisioned)"]
    API["API (NestJS)\nsessions, intents, verification"]
    DB[("PostgreSQL\naccounts, intents, history")]
    R[("Redis\nrate-limit counters only")]
  end
  subgraph Third["Third parties (untrusted data)"]
    RPC["RPC providers\nEVM / TRON / Solana"]
    MAIL["Email (Resend)"]
    PUSH["Expo push"]
    MKT["CoinGecko"]
    SWP["LI.FI (off by default)"]
  end
  subgraph Ops["Operations"]
    GH["GitHub Actions\nCI, release, backups"]
    OBJ[("Backup object storage\n(other provider)")]
    MON["Prometheus / Alertmanager\nSentry-protocol errors"]
  end
  W -- "TLS, cookie + CSRF" --> API
  M -- "TLS, Bearer + device key" --> API
  API --> DB
  API --> R
  API --> RPC
  API --> MAIL
  API --> PUSH
  API --> MKT
  API --> SWP
  GH -- "encrypted dump" --> OBJ
  GH -. "deploy hook (environment-gated)" .-> Platform
  MON -. "metrics token" .-> API
```

| # | Boundary | What is trusted | What is verified |
| --- | --- | --- | --- |
| B1 | Device ↔ API | The API for availability and data display | Every unsigned transaction is checked on the device against what the user typed before the key is unlocked (recipient, amount, token, chain id, fee ceiling) |
| B2 | API ↔ chain | Nothing in an RPC answer is taken as truth | Endpoint identity (`eth_chainId`, TRON block-0 id, Solana genesis hash) per endpoint; signed payloads decoded and compared with the stored intent; confirmations counted from receipts |
| B3 | API ↔ database | The database | Every query is scoped by the signed-in user id; foreign ids answer 404 (authorization matrix test) |
| B4 | API ↔ providers | Provider availability | Provider data is display-only, except LI.FI swap routes, whose router and spender must be pinned addresses (P7-05) |
| B5 | CI ↔ production | GitHub-hosted runners, pinned actions | Production deploy refuses to run without required reviewers on the `production` environment (currently not configured: see [production-infrastructure-verification.md](production-infrastructure-verification.md)) |

## 3. Wallet lifecycle

```mermaid
sequenceDiagram
  participant U as User
  participant C as Client (web or mobile)
  participant A as API
  U->>C: Create or import (BIP-39 phrase)
  C->>C: Derive accounts locally (mobile: EVM m/44'/60'/0'/0/0, TRON m/44'/195'/0'/0/0, Solana m/44'/501'/0'/0' SLIP-0010; web: EVM only)
  C->>C: Store phrase: web = encrypt(PBKDF2 600k, AES-GCM) → IndexedDB; mobile = SecureStore
  C->>A: POST /wallets {kind, public addresses only}
  A-->>C: wallet + account ids
  opt Ownership proof (optional, per account)
    C->>A: POST …/ownership-challenge
    A-->>C: single-use message, expires
    C->>C: Refuse any message not matching PAYZEN's template
    C->>A: POST …/ownership-proof {signature}
    A->>A: Recover signer, compare to account address, consume challenge
  end
  U->>C: Remove wallet
  C->>C: Delete local vault / SecureStore item
  C->>A: DELETE /wallets/:id (addresses and history only)
```

Recovery: a wallet is restored only from its recovery phrase on the device. Account recovery on the
server (password reset) never touches wallets: the reset email says so
(`backend/src/modules/auth/auth.service.ts`, `forgotPassword`).

## 4. Signing architecture (send pipeline)

```mermaid
sequenceDiagram
  participant U as User
  participant C as Client
  participant A as API
  participant N as RPC
  U->>C: to, amount, asset, network
  C->>A: POST /transactions/prepare
  A->>N: balances, nonce, fees, simulation (estimateGas / triggerconstantcontract / getFeeForMessage)
  A->>A: Copilot risk analysis; store intent (single use, 1–10 min TTL)
  A-->>C: review + unsignedTransaction + analysis
  C->>C: Intent check BEFORE unlocking the key (chain id pinned in the build, to, value, token calldata, fee ceiling, no access list, no EIP-7702 auth)
  U->>C: Password (web) or biometrics (mobile)
  C->>C: Sign locally
  C->>A: POST /transactions/submit {intentId, signedTransaction}
  A->>A: Decode, recover signer, compare every field with the intent; mismatch → 422 + HIGH security event
  A->>A: Consume intent and create transaction atomically
  A->>N: broadcast
  loop monitor
    A->>N: receipt / confirmations
  end
```

Replay protection comes from the chains (EVM nonce + EIP-155 chain id, TRON `ref_block` +
expiration, Solana recent blockhash) and from the API (an intent is consumed once, inside a database
transaction, in `TransactionsService.submit`).

## 5. Authentication architecture

| Element | Implementation (file) |
| --- | --- |
| Password | Argon2id 64 MiB, t=3, p=1, bounded concurrency gate (`auth/password.service.ts`) |
| Lockout | 5 wrong passwords → 15 min (`auth/auth.service.ts`); Phase 7 extends it to every password check (P7-01) |
| New-device check | Emailed 6-digit code bound to the device key (`LOGIN_OTP_NEW_DEVICE`, default on) |
| Second factor | Optional TOTP (secret AES-256-GCM encrypted, user id as AAD, 16-byte tag) + 10 backup codes (HMAC-SHA256) (`auth/mfa.service.ts`, `auth/totp.ts`); 5 wrong → 15 min MFA lock |
| Passkeys | **Not implemented** (finding F-19, informational) |
| Sessions | Opaque 256-bit token, SHA-256 stored, absolute + idle expiry, `__Host-` HttpOnly SameSite=Lax cookie (web) or Bearer + `X-Device-Key` (mobile) (`auth/session.service.ts`) |
| CSRF | Session-bound HMAC token in `X-CSRF-Token` for cookie sessions, Origin allowlist on every unsafe request, JSON-only bodies (`auth/guards.ts`, `bootstrap.ts`) |
| Rotation | `POST /auth/refresh`; rotated tokens reused after 30 s revoke the whole session family (`detectReuse`) |
| Recent authentication | `RecentAuthGuard` (10 min) on MFA changes, device trust, signing out other sessions |
| Roles | `USER`, `SUPPORT`, `ADMIN` via `@Roles` + global `RolesGuard`; no route in the API escalates a role |

## 6. Data model overview

PostgreSQL schema: `backend/prisma/schema.prisma`, 35 models, 13 forward-only migrations
(`backend/prisma/migrations`, checked by `scripts/check-migrations.mjs`).

| Area | Models | Sensitive fields and how they are stored |
| --- | --- | --- |
| Identity | User, UserProfile, UserSettings, Device, PushToken | Email (plain, unique), Argon2id hash, device key **hash**, push token |
| Sessions and auth | UserSession, AuthChallenge, UserMfa, MfaBackupCode | Session token **SHA-256**; codes **HMAC**; TOTP secret **AES-GCM**; backup codes **HMAC** |
| Chains | BlockchainNetwork, SupportedAsset, AssetPrice | Reference data (seeded) |
| Wallets | Wallet, WalletAccount, OwnershipChallenge, WalletAsset | Public addresses only |
| Transactions | TransactionIntent, Transaction, TransactionEvent, ChainTransfer, IndexerCursor | Unsigned/signed transactions (public once broadcast) |
| Payments | PaymentRecipient, PaymentRequest, PaymentLink, RecurringPaymentRule, RecurringPaymentExecution | Contacts' addresses and names |
| Swaps | SwapQuote, SwapOrder | Provider routes |
| Security | TokenApproval, ConnectedApplication, SecurityEvent, AuditLog, Notification | Truncated IP prefix (/24, /48) and user agent |
| Operations | IdempotencyKey, PortfolioSnapshot | — |

No column stores a private key, recovery phrase or full card/bank detail.

## 7. Supported networks

Testnets (transactable): Ethereum Sepolia, Base Sepolia, Arbitrum Sepolia, OP Sepolia, Polygon Amoy,
BNB Smart Chain Testnet, Avalanche Fuji, TRON Nile, Solana Devnet. Mainnets are registered for
display and refused for transactions. Full inventory with chain ids, explorers, tokens and
mechanisms: [smart-contract-review.md](smart-contract-review.md#network-inventory).

## 8. Deployment shape (designed, not provisioned)

Container images (API, one-off migrate task, web) are built in CI, published to GHCR tagged with the
commit SHA, deployed through a platform deploy hook from GitHub Actions environments `staging`
(automatic) and `production` (manual, approval required). Managed PostgreSQL with PITR, separate
object storage for encrypted logical backups, Prometheus-compatible monitoring. **None of the hosted
services exist yet**; see [production-infrastructure-verification.md](production-infrastructure-verification.md).
