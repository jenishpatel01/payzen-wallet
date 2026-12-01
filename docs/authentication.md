# Authentication and user management

Authentication proves who is using the PAYZEN **account**. It is completely separate from transaction signing, which happens in the user's wallet with keys PAYZEN never sees. A compromised PAYZEN session cannot move funds on its own.

## Flows

| Flow | Behaviour |
| --- | --- |
| Register | Validates the password policy, stores an Argon2id hash, creates profile + settings, emails a 6-digit code. **Always 202 `{accepted:true}`**: an existing email gets a "someone tried to sign up" notice instead, so the response never reveals registration. |
| Verify email | Code (30 min, 5 attempts) → account ACTIVE, the device becomes trusted, a session starts. |
| Login | Unknown email and wrong password take the same time (a dummy Argon2 verify) and return the same `INVALID_CREDENTIALS` message. Account-state errors (`EMAIL_NOT_VERIFIED`, `ACCOUNT_SUSPENDED`) appear only after a correct password. |
| New-device check | If the device cookie is unknown or untrusted, login returns `OTP_REQUIRED` + `challengeId` and emails a code (10 min). The code is bound to the device that started the login; a different browser can't use it. Success trusts the device and creates a "New sign-in" security notification. |
| Lockout | 5 wrong passwords → sign-in paused 15 min (still the generic error, even with the right password), security event `ACCOUNT_LOCKED`, in-app + email notice. Per-IP throttles apply on top. |
| Logout | Revokes the session row (cookie replay stops working); `everywhere: true` revokes all. |
| Refresh | Rotates the token, keeps the original absolute expiry (rotation can't extend a session indefinitely). |
| Forgot / reset | Always 202. Reset link token (256-bit, 30 min, single use) → new password, all sessions revoked, notification. Resetting never affects wallets. |
| Change password | Needs the current password; other sessions are revoked. |
| Deactivate | Password + explicit confirm → status DEACTIVATED, sessions revoked, username released. |

## Sessions

- Token: 256-bit random, in an **HttpOnly, SameSite=Lax** cookie (`Secure` + `__Host-` prefix when `COOKIE_SECURE=true`). The DB stores only SHA-256(token).
- Lifetime: absolute `SESSION_TTL_HOURS` (default 7 days) + sliding idle `SESSION_IDLE_MINUTES` (default 12 h). `last_seen_at` is written at most once a minute.
- Every request re-checks the session row, so revocation (logout, password change, device removal, admin suspension) takes effect immediately.
- Device cookie: long-lived random id, stored hashed; drives "trusted device" and the device list. IPs are stored truncated (/24 IPv4, /48 IPv6).

## CSRF

Cookie auth needs CSRF protection. Layers:
1. `SameSite=Lax` session cookie.
2. JSON-only bodies: a cross-site form can't send `application/json` without a CORS preflight, and preflights are refused for unknown origins.
3. Unsafe methods carrying a browser `Origin` must match `CORS_ORIGINS`/`APP_BASE_URL`. This also blocks login CSRF on public routes.
4. Authenticated unsafe requests must send `X-CSRF-Token` = HMAC(`SESSION_SECRET`, `csrf:` + sessionId), exposed in the readable `pz_csrf` cookie and from `GET /auth/session`.

## Passwords

Argon2id, m = 64 MiB, t = 3, p = 1 (parameters live in the PHC string; `needsRehash` upgrades old hashes at login). Policy matches the signup screen: 10–128 chars with upper, lower, digit and symbol, and no part of the email's local part.

## Account status and roles

`PENDING_VERIFICATION → ACTIVE ⇄ SUSPENDED`, `→ DEACTIVATED`. Roles: `USER`, `SUPPORT` (read-only admin views, masked emails), `ADMIN` (status changes, audit log). Role checks use the `@Roles()` decorator plus the global `RolesGuard`; every admin action is audited.

## Evaluated, not implemented

| Option | Recommendation |
| --- | --- |
| **Passkeys (WebAuthn)** | Recommended next step: phishing-resistant, and it fits the "Continue with a passkey" button already in the UI. Use `@simplewebauthn/server`; add `webauthn_credentials(user_id, credential_id, public_key, counter, transports)`. Until then the button shows "not available yet" in backend mode. |
| **TOTP 2FA** | Worth adding as an opt-in second factor for users without passkeys (`otplib`, encrypted secret at rest, recovery codes). The emailed new-device code covers the main risk today. |
| **Social login** | Not recommended for a wallet app at this stage: it adds account-recovery and account-linking attack surface for little benefit. |
| **SMS OTP** | Not recommended (SIM-swap risk). |

## Suspicious-login signals implemented
New device (code required), repeated failures (lockout + notice), new sign-in notifications, full session/device visibility and remote sign-out. Not implemented: impossible-travel/geo-IP checks (needs a geo provider), breached-password checks (k-anonymity HIBP API recommended).
