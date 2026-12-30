# API

Base path `/api/v1`. Interactive docs at `/api/docs` (non-production); machine-readable spec in [openapi.json](openapi.json) (regenerate with `npm run docs:openapi` in `backend/`). **107 operations.**

## Conventions

| Topic | Rule |
| --- | --- |
| Auth | Opaque session cookie (`pz_session`, `__Host-` prefixed when Secure). Every route is private unless marked public. |
| CSRF | Unsafe methods on authenticated routes need `X-CSRF-Token` = value of the `pz_csrf` cookie. Unsafe methods from a browser must come from an allowed `Origin`. |
| Bodies | `application/json` only, ≤ 64 KB. Unknown fields → 422. |
| Success | `{ "data": … }`; lists `{ "data": [...], "meta": { "nextCursor": "…" | null } }` |
| Errors | `{ "error": { "code", "message", "details"?, "requestId" } }`. Switch on `code`, never on `message`. |
| Pagination | Keyset: `?limit=1..100&cursor=…` (stable under inserts) |
| Amounts | Decimal strings in, `{ base, formatted }` out. Never JS numbers. |
| Idempotency | `Idempotency-Key` header (8–128 chars) on `POST /transactions/submit` and `POST /payments/requests`. Same key + same body → same response; same key + different body → 422 `IDEMPOTENCY_KEY_REUSED`; concurrent duplicate → 409. |
| Rate limits | 300 req/min/IP overall; auth 10/min, code entry 5/min, prepare 30/min, submit 20/min, approval scans 6/min. 429 `RATE_LIMITED` with `Retry-After`. |
| Request ids | `X-Request-Id` accepted (8–64 chars) or generated; returned on every response and in error bodies. |
| Estimates | Every fee, quote, rate and duration from a provider is labelled as an estimate (`estimate: true`, `disclaimer`). |

## Error codes

`VALIDATION_FAILED` 422 · `UNAUTHENTICATED` 401 · `SESSION_EXPIRED` 401 · `FORBIDDEN` 403 · `ADMIN_MFA_REQUIRED` 403 (staff route, two-step verification off) · `REAUTHENTICATION_REQUIRED` 403 · `CSRF_FAILED` 403 · `NOT_FOUND` 404 · `CONFLICT` 409 · `RATE_LIMITED` 429 · `INVALID_CREDENTIALS` 401 · `ACCOUNT_SUSPENDED` 403 · `EMAIL_NOT_VERIFIED` 403 · `INVALID_CODE` 422 · `WEAK_PASSWORD` 422 · `IDEMPOTENCY_KEY_REUSED` 422 · `IDEMPOTENCY_IN_PROGRESS` 409 · `UNSUPPORTED_NETWORK` 422 · `MAINNET_DISABLED` 422 · `INVALID_ADDRESS` 422 · `UNSUPPORTED_ASSET` 422 · `INVALID_AMOUNT` 422 · `INSUFFICIENT_BALANCE` 422 · `INSUFFICIENT_FEE_BALANCE` 422 · `INTENT_EXPIRED` 422 · `INTENT_CONSUMED` 422 · `SIGNED_TX_INVALID` 400/422 · `SIGNED_TX_MISMATCH` 422 · `BROADCAST_REJECTED` 422 · `QUOTE_EXPIRED` 422 · `PROVIDER_NOT_CONFIGURED` 503 · `PROVIDER_UNAVAILABLE` 503/422 · `SWAP_ROUTE_REFUSED` 422 (quote names a swap contract that isn't pinned) · `RPC_UNAVAILABLE` 503 · `PAYMENT_REQUEST_CLOSED` 422 · `SERVER_BUSY` 503 with `Retry-After` (password checks queued; nothing was attempted) · `DATABASE_UNAVAILABLE` 503 · `INTERNAL` 500.

## Endpoints

Public routes are marked 🌐; everything else needs a session.

**Health & reference**
- 🌐 `GET /health/live` · 🌐 `GET /health/ready`
- 🌐 `GET /networks?testnets=` (integration status, `readable`, `transactable`, and since Phase 2 `capabilities` {txTypes, tokenStandards, feeModel, feeEstimation}, `verification` {liveRead, liveTransaction}, `supportLevel`, `explorerAddressUrl`) · 🌐 `GET /networks/:id/status` (live RPC, plus per-endpoint `providers` health and `quorumCapable`) · 🌐 `GET /networks/:id/assets` (verified registry only; each asset has `standard` and `custom`)
- `POST /networks/:id/tokens/inspect {contractAddress}`: what the contract reports on-chain, whether the registry knows it, and `symbolCollision` when a verified token with the same symbol has another contract. Stores nothing. Throttled 20/min.
- `POST /wallets/:id/assets/custom {accountId, networkId, contractAddress}`: tracks a custom token; metadata is read from the chain (extra fields such as `symbol` are rejected). Returns `{ wallet, asset, symbolCollision }`. Throttled 10/min.
- Account `family` accepts `TRON` (base58 addresses). TRON ownership proofs use TIP-191 (`signWith` says so). TRON signed transactions are the JSON transaction object.
- 🌐 `GET /assets?networkId=` · 🌐 `GET /assets/:id/price?currency=` (with source/asOf/stale, or a reason when unavailable)
- 🌐 `GET /market/coins?currency=` (live market list for display: price, 24 h change, market cap, 7-day sparkline, logo URL; cached in memory for 60 s; `available: false` with a reason when no provider is configured or it has no data) · 🌐 `GET /market/coins/:id?currency=` (description, website, supply, all-time high/low) · 🌐 `GET /market/coins/:id/chart?currency=&range=1H|1D|1W|1M|1Y` (price history, at most 121 points). Only listed coins; anything else is 404. Portfolio holdings carry `marketId` for verified, non-custom assets that are listed coins
- 🌐 `GET /fx/currencies` (the fiat catalogue: code, name, ISO 4217 minor units) · 🌐 `GET /fx/rates?base=` (provider exchange rates with `source`, `asOf`, `stale`; currencies without a rate are listed in `unavailable` with a `reason`, never estimated). `currency=` on market, price and portfolio routes accepts every catalogue currency

**Auth** ([authentication.md](authentication.md))
- 🌐 `POST /auth/register` (always 202) · 🌐 `POST /auth/verify-email` · 🌐 `POST /auth/verify-email/resend`
- 🌐 `POST /auth/login` → `AUTHENTICATED` | `OTP_REQUIRED {challengeId}` | `MFA_REQUIRED {challengeId, methods}` · 🌐 `POST /auth/login/verify` · 🌐 `POST /auth/login/mfa {challengeId, code}`
- `POST /auth/reauthenticate {password, code?}` → `{validUntil}` · `GET /auth/mfa` · `POST /auth/mfa/totp/setup` · `POST /auth/mfa/totp/enable {code}` · `POST /auth/mfa/disable {code}` · `POST /auth/mfa/backup-codes {code}` (changes need a recent sign-in: `403 REAUTHENTICATION_REQUIRED`)
- `POST /auth/logout {everywhere?}` · `POST /auth/refresh` · 🌐 `GET /auth/session`
- Native app (`X-PAYZEN-Client: mobile` + `X-Device-Key`): sign-in responses include `session {token, expiresAt}` and no cookies; send `Authorization: Bearer`. See [authentication.md](authentication.md#native-app-sessions-phase-3).
- 🌐 `POST /auth/forgot-password` (always 202) · 🌐 `POST /auth/reset-password {token, password, code?}` · `POST /auth/change-password`

**Users**
- `GET /users/me` (includes `pendingEmail` and `phone {number, verified, pending}`) · `PATCH /users/me` (`displayName`, `firstName`, `lastName`, `nickname`, `bio`, `location`, `country`, `avatarUrl`; plain single-line text) · `DELETE /users/me` (password + `confirm: "DEACTIVATE"`)
- `PUT /users/me/username` · `GET /users/me/username-availability?username=` → `{username, available, reason}` with `reason` `invalid` | `reserved` | `taken` | `current` | `null` (30 per minute) · `GET /users/me/settings` · `PATCH /users/me/settings`
- Email change: `POST /users/me/email {newEmail}` (recent sign-in, 5 per hour) sends a code to the new address and a notice to the current one → `POST /users/me/email/verify {code}` swaps the email, marks it verified and signs out other sessions · `DELETE /users/me/email/pending`. An address that belongs to another account gets the same `200` answer, and that address receives a notice instead of a code.
- Profile picture: `PUT /users/me/avatar {image, contentType}` (base64 JPEG, PNG or WebP, at most 1 MB; this route alone accepts a JSON body up to 1.5 MB; 10 per hour) · `PUT /users/me/avatar/preset {preset}` (built-in: `emerald`, `mint`, `obsidian`, `silver`, `aurora`, `ocean`, `sunrise`, `dusk`, `forest`, `prism`, `orbit`, `paper`) · `DELETE /users/me/avatar` · 🌐 `GET /avatars/:id` (`image/webp`, cached for a year: the URL changes with the picture). The declared type must match the file's signature; animated, tiny (< 64 px) and over-25-megapixel images are refused; the stored copy is re-encoded to 512 × 512 WebP without metadata. `profile.avatarUrl` is that served path and can't be set to an outside URL.
- Phone: `GET /users/me/phone/countries` · `POST /users/me/phone {country, number}` (ISO country + national or international number; validated and stored as E.164; recent sign-in, 5 per hour; `503 SMS_UNAVAILABLE` when `SMS_PROVIDER=none`) → `POST /users/me/phone/verify {code}` · `DELETE /users/me/phone` (recent sign-in). A number is saved only after its code is confirmed.
- `GET /users/me/export` → everything stored about the account as a JSON download (no hashes or secrets; recent sign-in required, 5 per hour). Personal data of a deactivated account is scrubbed after `ACCOUNT_ERASURE_GRACE_DAYS` (30)

**Wallets** ([blockchain.md](blockchain.md))
- `GET /wallets` · `POST /wallets` (public addresses only) · `GET|PATCH|DELETE /wallets/:id`
- `POST /wallets/:id/accounts` · `POST /wallets/:id/accounts/:accountId/ownership-challenge` · `POST …/ownership-proof`
- `GET /wallets/:id/assets` · `POST /wallets/:id/assets` · `POST /wallets/:id/balances/refresh`

**Transactions**
- `POST /transactions/prepare` · `POST /transactions/submit` (Idempotency-Key)
- `POST /transactions/prepare-call {accountId, networkId, to, data, valueBase, feeSpeed?, origin?}`: a connected app's EVM contract call (WalletConnect `eth_sendTransaction`). Same pipeline as transfers: live pricing, gas simulation, Copilot analysis, a short-lived `CONTRACT_CALL` intent, field-for-field verification on submit, mainnet blocked. Returns `review {to, value, data {selector, bytes}, fee, origin}`.
- `GET /transactions?walletId&accountId&networkId&status&direction&limit&cursor` · `GET /transactions/:id` · `POST /transactions/:id/refresh`

**Copilot**
- `POST /copilot/analyze`

**Payments**
- `GET /payments/resolve/:username`
- `GET /payments` · `GET|POST /payments/requests` (Idempotency-Key) · `GET /payments/requests/:id` · `POST …/decline` · `POST …/cancel`
- `GET|POST /payments/links` · `PATCH /payments/links/:id` · 🌐 `GET /pay/:slug`
- `GET|POST /payments/recipients` · `PATCH|DELETE /payments/recipients/:id`
- `GET|POST /payments/recurring` · `GET|PATCH|DELETE /payments/recurring/:id`

**Swaps & cross-chain**
- `POST /swaps/quote` · `POST /swaps/execute` · `GET /swaps/orders` · `GET /swaps/orders/:id`

**Portfolio**
- `GET /portfolio/summary?currency=` · `GET /portfolio/allocation` · `GET /portfolio/history?range=`
- **My Portfolio** (manual holdings next to connected wallets). `GET /portfolio/catalogue` (coins that can be tracked by `marketId`) · `GET /portfolio/overview?currency=` (manual and on-chain holdings together; each carries `source: manual | on_chain` and `verified`; totals for value, invested, unrealized and realized P&L and 24 h change, each with `complete`/`partial` and a `basis`; allocation, top and bottom performers, latest activity) · `GET /portfolio/value-history?range=24H|7D|1M|3M|6M|1Y|ALL&currency=` (recorded hourly points only; `available: false`, `INSUFFICIENT_HISTORY` and `trackingSince` before there are two)
- `GET /portfolio/holdings?archived=` · `POST /portfolio/holdings` (`kind: CRYPTO` with a catalogue `marketId` or a custom `symbol` + `name`, or `kind: FIAT` with a `currency`; `quantity`, optional `averagePrice`, `costCurrency`, `acquiredAt`, `network`, `notes`; amounts are decimal strings) · `GET|PATCH|DELETE /portfolio/holdings/:id` (PATCH changes name, network and notes only; DELETE archives and keeps the ledger)
- `POST /portfolio/holdings/:id/entries` (`BUY`, `SELL`, `DEPOSIT`, `WITHDRAWAL`, `TRANSFER_IN`, `TRANSFER_OUT`, `ADJUSTMENT`; a sale needs `unitPrice`; overselling is 422 `INSUFFICIENT_BALANCE`) · `POST /portfolio/entries/:id/correct` (adds the corrected entry and marks the old one `corrected`) · `POST /portfolio/entries/:id/void` (`reason` required) · `GET /portfolio/activity` (every entry, corrected and voided ones included). Cost basis is average cost: buys add price × quantity + fee; sales and withdrawals remove the average cost of what left. Without prices the basis is reported as incomplete rather than guessed. Writes are limited to 60 a minute.

**PAYZEN AI assistant**
- `GET /assistant/status` (`available`, provider and model, today's usage and limit, history days) · `POST /assistant/messages {conversationId?, content, shareAccountData}` (6/min and `AI_DAILY_MESSAGE_LIMIT`/24 h per user; recovery phrases, private keys, one-time codes and passwords are removed before the text is sent or stored, and the answer lists what was removed; `503 AI_UNAVAILABLE` when no provider is configured, `502`/`429` when the provider fails; nothing is generated locally) · `GET /assistant/conversations` · `GET|DELETE /assistant/conversations/:id` · `DELETE /assistant/conversations`

**Security**
- `GET /security/overview` · `GET /security/events` · `POST /security/events/:id/resolve`
- `GET /security/sessions` · `DELETE /security/sessions/:id` · `POST /security/sessions/revoke-others` (recent sign-in)
- `GET /security/devices` · `POST /security/devices/:id/trust` (recent sign-in) · `DELETE /security/devices/:id`
- `GET /security/approvals` · `POST /security/approvals/scan` · `POST /security/approvals/:id/refresh` · `POST /security/approvals/:id/revoke` (prepares a tx)
- `GET|POST /security/apps` · `DELETE /security/apps/:id`

**Notifications**
- `GET /notifications?unread=` · `GET /notifications/unread-count` · `POST /notifications/:id/read` · `POST /notifications/read-all`
- `POST /notifications/push-tokens {token, platform}`: registers this signed-in install's Expo push token (tied to the session's device; 10/min) → `{registered, delivery: "expo" | "disabled"}` · `DELETE /notifications/push-tokens {token}`. Push text is lock-screen safe: a fixed title per kind ("Transaction update", "Security alert" …) and "Open PAYZEN for details."; the payload holds only opaque ids. Delivery needs `PUSH_PROVIDER=expo`.

**Admin** (roles)
- `GET /admin/users` (ADMIN, SUPPORT with masked emails) · `PATCH /admin/users/:id/status` (ADMIN) · `GET /admin/audit-logs` (ADMIN) · `GET /admin/system` (ADMIN, SUPPORT)

### Differences from the original proposal
- `POST /auth/refresh` rotates the opaque session (there is no JWT).
- `GET /assets/:id/price` returns `available: false` with a reason instead of a number when no trustworthy price exists.
- `POST /payments/links` plus public `GET /pay/:slug`; `GET /payments` lists payment requests.
- Added: `/auth/login/verify`, `/auth/session`, ownership proof, `/transactions/:id/refresh`, `/copilot/analyze`, `/swaps/*`, approvals scan/revoke, `/security/sessions`, `/admin/*`, `/networks/*`.
