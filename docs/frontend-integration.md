# Frontend ↔ backend integration

## How they connect

- **Opt-in backend mode.** `NEXT_PUBLIC_PAYZEN_BACKEND=1` switches the integrated screens to the API. Unset (the default), the app behaves exactly as before, in demo mode.
- **Same-origin proxy.** `PAYZEN_API_ORIGIN` (server-side) makes Next rewrite `/api/v1/*` to the API (`next.config.ts`). The browser only talks to the web origin, cookies stay first-party and HttpOnly, and no API host is exposed in the bundle. Set `TRUST_PROXY=1` on the API so rate limits see client IPs from `X-Forwarded-For`.
- **Client:** `src/lib/api/client.ts` (fetch wrapper: envelope unwrapping, `ApiError {status, code, message, details, requestId}`, CSRF header from the `pz_csrf` cookie, `newIdempotencyKey()`), `src/lib/api/auth.ts` (typed auth endpoints), `src/lib/api/types.ts` (response types).
- **Design untouched.** Integrated screens keep their layout; only data sources, error text and a few demo-only hints changed.

## What is connected (verified end-to-end in a browser)

| Screen | Backend calls | Notes |
| --- | --- | --- |
| `/signup` | `POST /auth/register` | `WEAK_PASSWORD` shown on the password field |
| `/verify-email` | `POST /auth/verify-email/resend` | Copy says "6-digit code" in backend mode; "Enter the code" → `/verify-otp?mode=email` |
| `/verify-otp` | `POST /auth/verify-email` (mode=email) · `POST /auth/login/verify` (challenge) | Backend error messages in the existing error slot; "Resend" for a sign-in code returns to `/login` (a new code needs the password) |
| `/login` | `POST /auth/login` | `AUTHENTICATED` → `/dashboard`; `OTP_REQUIRED` → `/verify-otp?challenge=…`; `EMAIL_NOT_VERIFIED` → email code screen; passkey button reports "not available yet" |
| `/forgot-password` | `POST /auth/forgot-password` | Unchanged "Check your inbox" copy (already enumeration-safe) |
| `/reset-password` (**new**) | `POST /auth/reset-password` | Built from existing components; reached from the emailed link |
| App header → Sign out | `POST /auth/logout` | Session revoked server-side, then `/login` |
| Auth footer | n/a | Backend mode says "Preview build: sign-in uses real accounts; wallet screens still show sample data." |

Browser QA (15/15 checks; Playwright against `next start` in backend mode + the API + Postgres): signup → code → onboarding; cookie flags (session HttpOnly + SameSite=Lax, CSRF cookie readable); `/users/me` via the proxy; sign-out revokes the session; generic wrong-password error; new-device code required; wrong code error; correct code → dashboard; reset via emailed link; reset signs out other sessions; reset link single-use; no console errors.

## What is deliberately NOT connected yet, and why

The rule is: replace mock data only where the backend feature is implemented and tested **and** the screen can show it honestly.

| Screen | Blocker | Backend ready? |
| --- | --- | --- |
| Dashboard, Portfolio, Asset detail | Testnet assets have no market value, so totals would read $0.00 next to designs built for priced assets; no wallet exists until the frontend can create/connect one | Yes: `/wallets`, `/wallets/:id/balances/refresh`, `/portfolio/*` |
| Send, Swap, approval revoke | **No client signer.** The frontend has no wallet library (no viem/wagmi/WalletConnect/Solana wallet adapter) and its recovery phrase is a demo list | Yes: prepare/submit, swaps, revoke |
| Onboarding create/import | Needs real client-side key generation (BIP-39/BIP-32 in a secure context) and secure storage | Partly: `POST /wallets` registers the resulting public addresses |
| Activity, Receive, Payments, Copilot, Security, Settings, Notifications | Mechanical once wallets exist; wiring them before then would mean empty screens or mixed demo/real data | Yes (see table below) |

## Contract by screen (for the next integration pass)

| Screen | Endpoint(s) | Frontend type mapping |
| --- | --- | --- |
| Dashboard / Portfolio | `GET /portfolio/summary`, `/portfolio/allocation`, `/portfolio/history` | `holdings[].value` may be `null` with `valueUnavailableReason`; `pnl.value` is `null` (`COST_BASIS_NOT_TRACKED`); `history.available` false until snapshots exist. Do not substitute generated curves. |
| Wallet switcher | `GET /wallets` | `Wallet.holdings` ← `accounts[].assets[]` (balance `{base, formatted}`); `backedUp` ← `backupConfirmed` (self-reported) |
| Activity | `GET /transactions` (cursor) | `TxStatus` ← `uiStatus`; `amount`/`fee` are strings; show `explorerUrl` |
| Send | `POST /transactions/prepare` → wallet sign → `POST /transactions/submit` (+ `Idempotency-Key`) → poll `GET /transactions/:id` | Fee speeds from `review.fee.options` (Solana has one option); show `analysis.riskIndicators` with their `basis`; success screen only on `status === "confirmed"` (already how the receipt printer is gated) |
| Receive | wallet addresses + `POST /payments/links` / request `qr.uri` | EIP-681 / Solana Pay URIs |
| Payments | `/payments/requests`, `/payments/links`, `/payments/recipients`, `/payments/recurring`, `/payments/resolve/:username` | `PaymentRequest.status` lowercase; recurring executions `awaiting_approval` need a "Review & sign" action |
| Swap | `POST /swaps/quote` → `POST /swaps/execute` → submit | `SwapRoute` ← single provider route; label all numbers as estimates; respect `expiresAt` (60 s) and `approvalRequired` |
| Copilot | `POST /copilot/analyze` | Map `riskIndicators` → `riskReasons`, keep the verified/heuristic badge; `TxAnalysis.counterpartyVerified` ← `destination.knownContact` |
| Security Center | `/security/overview`, `/sessions`, `/devices`, `/approvals`, `/apps`, `/events` | Replace the frontend "Wallet Health score" with the checklist (`basis` per item); the backend deliberately has no score |
| Settings | `GET/PATCH /users/me/settings`, `PATCH /users/me`, `PUT /users/me/username`, `POST /auth/change-password` | Currency list matches `FiatCurrency` |
| Notifications | `/notifications`, `/notifications/unread-count`, `/read`, `/read-all` | `kind` matches `Notification.kind` |

### Status mapping
`SUBMITTED`, `PENDING` → pending · `CONFIRMED` → confirmed · `FAILED`, `DROPPED` → failed (`failure.code` / `failure.reason` give the user-facing explanation).

### Loading, errors, validation
- Every call can throw `ApiError`; show `errorMessage(err)` (rate limits get a friendly message).
- 422 `VALIDATION_FAILED` carries `details: [{ path, message }]` for field-level errors.
- 401 `SESSION_EXPIRED` → send the user to `/login`.
- 503 `RPC_UNAVAILABLE` → "Network is busy, nothing was sent"; safe to retry prepare.
