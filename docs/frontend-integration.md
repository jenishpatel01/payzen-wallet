# Frontend ↔ backend integration

## How they connect

- **Opt-in backend mode.** `NEXT_PUBLIC_PAYZEN_BACKEND=1` switches the integrated screens to the API. Unset (the default), the app behaves exactly as before, in demo mode.
- **Same-origin proxy.** `PAYZEN_API_ORIGIN` (server-side) makes Next rewrite `/api/v1/*` to the API (`next.config.ts`). The browser only talks to the web origin, cookies stay first-party and HttpOnly, and no API host is exposed in the bundle. Set `TRUST_PROXY=1` on the API so rate limits see client IPs from `X-Forwarded-For`.
- **Client:** `src/lib/api/client.ts` (fetch wrapper: envelope unwrapping, `ApiError {status, code, message, details, requestId}`, CSRF header from the `pz_csrf` cookie, `newIdempotencyKey()`), `src/lib/api/auth.ts` (typed auth endpoints), `src/lib/api/types.ts` (response types).
- **Design untouched.** Integrated screens keep their layout; only data sources, error text and a few demo-only hints changed.

## What is connected (Phase 1, 2026-12-02)

Backend mode (`NEXT_PUBLIC_PAYZEN_BACKEND=1`, `PAYZEN_API_ORIGIN`) now runs the wallet for real on testnets. Demo mode is unchanged.

| Area | Backend calls | Notes |
| --- | --- | --- |
| Session | `GET /auth/session`, central 401 handling | `LiveGate` sends signed-out users to `/login?next=…`; an expired session shows a notice on sign-in. App screens never render demo data in backend mode (the wallet store starts empty). |
| Auth | register, verify-email, login (+ OTP), forgot/reset, logout | As before; the sign-in page honours `next` (same-site paths only). |
| Onboarding | `POST /wallets` (public address only) | Real BIP-39 phrase (create or import), backup quiz, wallet password, encrypted vault in IndexedDB. See [wallet-connection.md](wallet-connection.md). |
| Dashboard | `/wallets`, `/portfolio/summary`, `/portfolio/history`, `/security/overview`, `/wallets/:id/balances/refresh` | Testnet holdings show "No market value"; P&L "not available"; history shows the backend's reason when there's none; the security card is the checklist (no score). Quick Send (a simulator) is hidden. |
| Portfolio + asset page | same | Holdings with exact balances; no demo sparklines, prices or spending insights. |
| Activity | `GET /transactions`, `GET /transactions/:id` | Real statuses, native-asset fees, confirmations (n of required), explorer links. |
| Send | `POST /transactions/prepare` → sign on device → `POST /transactions/submit` (Idempotency-Key) → poll | Address or @username, exact-decimal amount checks, fee speeds (re-prepares), Copilot analysis, Safe Mode, expiry countdown. Paying a request uses `paymentRequestId`. |
| Receive | wallet addresses, `POST /payments/requests` | Chain-specific EIP-681 QR; real payment requests. |
| Payments | requests (create, decline, cancel, pay), links (create, toggle), recipients (add, favourite), recurring (create, pause, cancel) | Store actions call the API; failures revert via re-sync with a toast. |
| Swap | `POST /swaps/quote`, `POST /swaps/execute` → sign → submit | Real provider quotes only. Providers rarely route on testnets; the reason is shown, never an invented rate. |
| Security Center | overview, sessions (end, end others), devices, apps, events, approvals (scan, signed revoke), ownership proof | Approval disappears only after the on-chain revoke confirms. "Set a limit" is hidden (no backend support). |
| Settings / profile | `PATCH /users/me/settings`, `PATCH /users/me`, `PUT /users/me/username` | Preference changes are saved (debounced) and never echo server values back. Network pickers list only transactable networks; a live status card shows every backend network. |
| Notifications | list, read, read-all | Via the store. |

## Still not connected, and why

| Area | Reason |
| --- | --- |
| Solana signing on the web | The vault registers EVM accounts only; Solana receive works, signing is next. |
| WalletConnect / injected wallets | Needs a Reown project ID and a security review; see [wallet-connection.md](wallet-connection.md). |
| Copilot chat screen | Still the local rules engine (labelled). Live transactions get the backend's Copilot analysis before signing. |
| Markets Buy/Sell | Simulated on-ramp (labelled): needs a licensed provider. Market prices themselves are live. |
| Avatar upload | Stays on the device: the API accepts only an https avatar URL. |
| Email change | Not offered: the account email is the sign-in identity. |

## Contract by screen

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
