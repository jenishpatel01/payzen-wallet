# API security review

Phase 7. API prefix `/api/v1`. Inventory generated on 2026-12-09 from the controller decorators in
`backend/src/modules/**` (108 routes), then checked by hand against the guards.

## Global request pipeline (`backend/src/bootstrap.ts`, `app.module.ts`, `auth/guards.ts`, `common/throttle.ts`)

Order for every request:

1. Metrics timing (if `METRICS_TOKEN` is set), Helmet (CSP `default-src 'self'`, `frame-ancestors 'none'`,
   HSTS 2 years with preload in production, `Referrer-Policy: no-referrer`, CORP `same-site`).
2. Cookie parser; JSON body parser, 64 KB limit; any unsafe request with a body that is not
   `application/json` → 415 (forces a CORS preflight for cross-site scripts).
3. CORS: exact origins (`CORS_ORIGINS` + `APP_BASE_URL`), credentials, explicit methods and headers.
4. Global guards, in registration order (`app.module.ts`): per-IP throttle (300/min default),
   **SessionGuard** (every route needs a session unless `@Public()`), per-account throttle
   (`RATE_LIMIT_USER_PER_MIN`, default 600/min), **CsrfGuard** (Origin allow-list on every unsafe
   request; session-bound `X-CSRF-Token` on cookie sessions), **RolesGuard** (`@Roles`).
   Route-level `@Throttle` tightens the per-IP limit.
5. Validation: zod schemas (`strictObject`, unknown keys refused) via `ZBody`/`ZQuery`; UUID pipes on ids.
6. Errors: uniform `{ error: { code, message, details?, requestId } }`; stack traces never returned.

Rate-limit counters are per instance unless `REDIS_URL` is set (required with more than one instance).

## Authorization model

- **Ownership scoping:** every user-owned row is read with `where: { …, userId }` (or through an
  owned parent); a foreign id answers 404, never 403, so ids can't be probed.
  `test/integration/authorization-matrix.test.ts` exercises every id-taking route with a second
  user's ids.
- **Roles:** `USER`, `SUPPORT`, `ADMIN`. Only `/admin/*` uses roles. No route changes a role. A
  role route also needs two-step verification on the account (`ADMIN_MFA_REQUIRED`, P7-06).
- **Recent sign-in** (`RecentAuthGuard`, 10 minutes): MFA setup/enable/disable/backup codes, trusting
  a device, signing out other sessions, and changing an account's status (`PATCH
  /admin/users/:id/status`, P7-06).
- **Public routes:** auth entry points, health, network and asset reference data, market data
  (allow-listed coin ids), public payment links (`/pay/:slug`), metrics (bearer token, 404 when unset).

## Endpoint inventory

"Limit" is the route's per-IP limit per minute where it overrides the default (300/min per IP;
600/min per account on authenticated routes). Health and metrics skip throttling.

| Method | Path | Access | Limit | Source |
| --- | --- | --- | --- | --- |
| GET | `/admin/users` | session + role ADMIN, SUPPORT | default | admin.module.ts |
| PATCH | `/admin/users/:id/status` | session + role ADMIN | default | admin.module.ts |
| GET | `/admin/audit-logs` | session + role ADMIN | default | admin.module.ts |
| GET | `/admin/system` | session + role ADMIN, SUPPORT | default | admin.module.ts |
| POST | `/auth/register` | public | 10/min | auth.controller.ts |
| POST | `/auth/verify-email` | public | 5/min | auth.controller.ts |
| POST | `/auth/verify-email/resend` | public | 5/min | auth.controller.ts |
| POST | `/auth/login` | public | 10/min | auth.controller.ts |
| POST | `/auth/login/verify` | public | 5/min | auth.controller.ts |
| POST | `/auth/login/mfa` | public | 5/min | auth.controller.ts |
| POST | `/auth/reauthenticate` | session | 10/min | auth.controller.ts |
| POST | `/auth/logout` | session | default | auth.controller.ts |
| POST | `/auth/refresh` | session | default | auth.controller.ts |
| GET | `/auth/session` | public | default | auth.controller.ts |
| POST | `/auth/forgot-password` | public | 5/min | auth.controller.ts |
| POST | `/auth/reset-password` | public | 5/min | auth.controller.ts |
| POST | `/auth/change-password` | session | 10/min | auth.controller.ts |
| GET | `/auth/mfa` | session | default | mfa.controller.ts |
| POST | `/auth/mfa/totp/setup` | session + recent sign-in | default | mfa.controller.ts |
| POST | `/auth/mfa/totp/enable` | session + recent sign-in | 5/min | mfa.controller.ts |
| POST | `/auth/mfa/disable` | session + recent sign-in | 5/min | mfa.controller.ts |
| POST | `/auth/mfa/backup-codes` | session + recent sign-in | 5/min | mfa.controller.ts |
| GET | `/networks` | public | default | chains.module.ts |
| GET | `/networks/:id/status` | public | default | chains.module.ts |
| GET | `/networks/:id/assets` | public | default | chains.module.ts |
| POST | `/networks/:id/tokens/inspect` | session | 20/min | chains.module.ts |
| POST | `/copilot/analyze` | session | default | copilot.module.ts |
| GET | `/health/live` | public | default | health.module.ts |
| GET | `/health/ready` | public | default | health.module.ts |
| GET | `/assets` | public | default | market.module.ts |
| GET | `/assets/:id/price` | public | default | market.module.ts |
| GET | `/market/coins` | public | default | market.module.ts |
| GET | `/market/coins/:id` | public | default | market.module.ts |
| GET | `/market/coins/:id/chart` | public | default | market.module.ts |
| POST | `/notifications/push-tokens` | session | 10/min | notifications.module.ts |
| DELETE | `/notifications/push-tokens` | session | default | notifications.module.ts |
| GET | `/notifications` | session | default | notifications.module.ts |
| GET | `/notifications/unread-count` | session | default | notifications.module.ts |
| POST | `/notifications/:id/read` | session | default | notifications.module.ts |
| POST | `/notifications/read-all` | session | default | notifications.module.ts |
| GET | `/metrics` | public | default | observability.module.ts |
| GET | `/payments/resolve/:username` | session | 30/min | payments.module.ts |
| GET | `/payments` | session | default | payments.module.ts |
| GET | `/payments/requests` | session | default | payments.module.ts |
| POST | `/payments/requests` | session | default | payments.module.ts |
| GET | `/payments/requests/:id` | session | default | payments.module.ts |
| POST | `/payments/requests/:id/decline` | session | default | payments.module.ts |
| POST | `/payments/requests/:id/cancel` | session | default | payments.module.ts |
| GET | `/payments/links` | session | default | payments.module.ts |
| POST | `/payments/links` | session | default | payments.module.ts |
| PATCH | `/payments/links/:id` | session | default | payments.module.ts |
| GET | `/payments/recipients` | session | default | payments.module.ts |
| POST | `/payments/recipients` | session | default | payments.module.ts |
| PATCH | `/payments/recipients/:id` | session | default | payments.module.ts |
| DELETE | `/payments/recipients/:id` | session | default | payments.module.ts |
| GET | `/payments/recurring` | session | default | payments.module.ts |
| POST | `/payments/recurring` | session | default | payments.module.ts |
| GET | `/payments/recurring/:id` | session | default | payments.module.ts |
| PATCH | `/payments/recurring/:id` | session | default | payments.module.ts |
| DELETE | `/payments/recurring/:id` | session | default | payments.module.ts |
| GET | `/pay/:slug` | public | 60/min | payments.module.ts |
| GET | `/portfolio/summary` | session | default | portfolio.module.ts |
| GET | `/portfolio/allocation` | session | default | portfolio.module.ts |
| GET | `/portfolio/history` | session | default | portfolio.module.ts |
| GET | `/security/overview` | session | default | security.module.ts |
| GET | `/security/events` | session | default | security.module.ts |
| POST | `/security/events/:id/resolve` | session | default | security.module.ts |
| GET | `/security/sessions` | session | default | security.module.ts |
| DELETE | `/security/sessions/:id` | session | default | security.module.ts |
| POST | `/security/sessions/revoke-others` | session + recent sign-in | default | security.module.ts |
| GET | `/security/devices` | session | default | security.module.ts |
| POST | `/security/devices/:id/trust` | session + recent sign-in | default | security.module.ts |
| DELETE | `/security/devices/:id` | session | default | security.module.ts |
| GET | `/security/approvals` | session | default | security.module.ts |
| POST | `/security/approvals/scan` | session | 6/min | security.module.ts |
| POST | `/security/approvals/:id/refresh` | session | default | security.module.ts |
| POST | `/security/approvals/:id/revoke` | session | default | security.module.ts |
| GET | `/security/apps` | session | default | security.module.ts |
| POST | `/security/apps` | session | default | security.module.ts |
| DELETE | `/security/apps/:id` | session | default | security.module.ts |
| POST | `/swaps/quote` | session | 20/min | swaps.module.ts |
| POST | `/swaps/execute` | session | default | swaps.module.ts |
| GET | `/swaps/orders` | session | default | swaps.module.ts |
| GET | `/swaps/orders/:id` | session | default | swaps.module.ts |
| GET | `/transactions` | session | default | transactions.module.ts |
| GET | `/transactions/:id` | session | default | transactions.module.ts |
| POST | `/transactions/:id/refresh` | session | 20/min | transactions.module.ts |
| POST | `/transactions/prepare-call` | session | 30/min | transactions.module.ts |
| POST | `/transactions/prepare` | session | 30/min | transactions.module.ts |
| POST | `/transactions/submit` | session | 20/min | transactions.module.ts |
| GET | `/users/me` | session | default | users.module.ts |
| PATCH | `/users/me` | session | default | users.module.ts |
| PUT | `/users/me/username` | session | default | users.module.ts |
| GET | `/users/me/settings` | session | default | users.module.ts |
| PATCH | `/users/me/settings` | session | default | users.module.ts |
| DELETE | `/users/me` | session | default | users.module.ts |
| GET | `/wallets` | session | default | wallets.module.ts |
| POST | `/wallets` | session | default | wallets.module.ts |
| GET | `/wallets/:id` | session | default | wallets.module.ts |
| PATCH | `/wallets/:id` | session | default | wallets.module.ts |
| DELETE | `/wallets/:id` | session | default | wallets.module.ts |
| POST | `/wallets/:id/accounts` | session | default | wallets.module.ts |
| POST | `/wallets/:id/accounts/:accountId/ownership-challenge` | session | default | wallets.module.ts |
| POST | `/wallets/:id/accounts/:accountId/ownership-proof` | session | default | wallets.module.ts |
| GET | `/wallets/:id/assets` | session | default | wallets.module.ts |
| POST | `/wallets/:id/assets` | session | default | wallets.module.ts |
| POST | `/wallets/:id/assets/custom` | session | 10/min | wallets.module.ts |
| POST | `/wallets/:id/balances/refresh` | session | default | wallets.module.ts |

## Findings from this review

See [phase-7-security-assessment.md](phase-7-security-assessment.md): P7-01 (password checks and
lockout, fixed), P7-02 (refresh race, fixed), P7-03 (timing, fixed), P7-06 (admin
authentication, fixed), P7-10 (targeted lockout, fixed for trusted devices). The P7-03, P7-06 and
P7-10 fixes are on branch `phase-7/security-remediation`. IDOR, CSRF, CORS, injection, SSRF, error leakage and webhooks: no new issue
(P7-12).

## Suggested focus for the external review

1. Session and CSRF handling for the two client types (cookie vs. bearer + device key) in `guards.ts`
   and `session.service.ts`, including the public-route Origin rule.
2. Intent verification on submit (`transactions.service.ts` → adapters' `verifySigned`).
3. Payment requests and recurring executions resolving recipients server-side
   (`TransactionsService.resolveLink`).
4. Rate limiting with and without Redis, and `TRUST_PROXY` behind the chosen hosting stack.
5. Admin routes and the staff MFA requirement in `RolesGuard` (P7-06).
