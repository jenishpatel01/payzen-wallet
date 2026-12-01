# Frontend audit and feature inventory

Audited 2026-11-28 by reading the code in `src/` (not by assuming buttons work).

## Stack found

| Item | Finding |
| --- | --- |
| Framework | Next.js 16.4.5 (App Router, Turbopack), React 19.3 |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS v4, framer-motion 13, Lenis smooth scroll |
| State | zustand 5: `prefs` (persisted to localStorage), `wallet` (in-memory seed data), `onboarding` (memory only), `copilot` (local), `profile` (localStorage), `toast` |
| Data | `src/lib/data/*` seeded demo data; `src/lib/services/*` simulated services (`SIMULATED_NETWORK = true`) |
| API integrations | **None.** No `fetch` to any backend, no env vars, no API client before this work |
| Auth | **Simulated.** Any email + 8-char password "logs in"; any 6 digits except `000000` pass the code screen |
| Database | None |
| Wallet libraries | **None.** No viem, wagmi, WalletConnect or Solana SDK. The recovery phrase is a demo word list, not BIP-39 |
| Forms/validation | Hand-written client checks (email regex, password strength meter) |
| Domain contract | `src/lib/types.ts` (Network, Asset, Holding, Wallet, Transaction, TokenApproval, PaymentRequest, RecurringPayment, PaymentLink, SwapRoute, TxAnalysis…) |

Routes: website `/`; auth `/login /signup /forgot-password /verify-email /verify-otp`; onboarding `/onboarding/{create,backup,verify,pin,biometrics,done,import}`; app `/dashboard /portfolio /portfolio/[symbol] /activity /send /receive /swap /payments /copilot /security /settings /notifications`; `/support /legal/*`, 404, error boundary. This work added `/reset-password`.

## Inventory

### 1. Fully implemented frontend features (no backend needed)
Marketing website and all sections, theming (light/dark, no-flash boot script), motion and reduced-motion handling, privacy mode (client-side masking), receipts and printers (render-only), QR rendering and camera scanner UI, CSV export of on-screen data, profile photo crop/resize (client-side), legal/support pages.

### 2. Features running on temporary or mock data
| Area | Mock source |
| --- | --- |
| Balances, holdings, wallets | `data/account.ts` `WALLETS` |
| Prices, 24h change, sparklines, market caps | `data/catalog.ts` (illustrative values) |
| Portfolio history and P&L | `portfolio.ts historySeries()` (generated curve), `costBasisUsd` in seed data |
| Transactions / activity | `TRANSACTIONS` seed + `services/transactions.ts` (random hash, timed fake confirmation) |
| Fees | `BASE_FEE_USD` constants |
| Swap quotes and routes | `services/swap.ts` (derived from demo prices; provider names are labels only) |
| Copilot | `services/copilot.ts` local rules engine |
| Contacts, approvals, apps, devices, alerts, notifications, payment requests, links, recurring | seeded arrays in `data/account.ts`, mutated in memory |
| Wallet Health score | `security.ts` computed from seed data |
| Auth, OTP, onboarding phrase | simulated |

### 3. Requires backend APIs (now implemented: see [api.md](api.md))
Accounts, sessions, email verification, password reset/change, devices, settings, profile and `@username`, wallet metadata, address book, payment requests/links, recurring schedules, notifications, security events, sessions/devices management, admin.

### 4. Requires blockchain integration (backend side implemented for testnets)
Balances, fee estimation, transaction preparation/verification/broadcast, confirmation tracking, approval discovery and allowance reads, revocation transactions, address ownership proof, address validation.

**Still missing on the frontend:** a real wallet/signer. Sending requires keys on the user's device (embedded wallet with BIP-39/BIP-32, hardware wallet, or WalletConnect/injected via wagmi). The backend is ready to receive either a signed payload or a wallet-broadcast hash.

### 5. Requires external providers
| Capability | Provider (implemented adapter) | Status |
| --- | --- | --- |
| RPC | Any JSON-RPC (EVM) / Solana RPC; failover lists | Live read-verified on all 7 testnets with public endpoints |
| Market data | CoinGecko (Demo/Pro) | Adapter tested with mocked HTTP; needs `MARKET_DATA_API_KEY` |
| Swaps / bridges | LI.FI | Adapter tested with mocked HTTP; LI.FI has no testnet liquidity, so not live-verified |
| Email | Resend | Adapter written; needs `EMAIL_PROVIDER_KEY`; not live-verified |
| Threat intelligence (scam lists) | none | Copilot states that lists were not checked |
| Geo-IP for device location | none | Devices show `location: null` |
| Fiat on/off-ramp | none | Not implemented; needs a licensed provider |

### 6. Planned only (no implementation in either layer)
Passkeys, TOTP 2FA, push notifications, email notification fan-out, Bitcoin, mainnets, fiat payments, smart-contract automation for recurring payments, hosted Copilot model, NFT support, full transaction-history indexing of external transfers.
