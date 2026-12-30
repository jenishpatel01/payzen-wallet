# Authentication and user management

Authentication proves who is using the PAYZEN **account**. It is completely separate from transaction signing, which happens in the user's wallet with keys PAYZEN never sees. A compromised PAYZEN session cannot move funds on its own.

## Flows

| Flow | Behaviour |
| --- | --- |
| Register | Validates the password policy, stores an Argon2id hash, creates profile + settings, emails a 6-digit code. **Always 202 `{accepted:true}`**: an existing email gets a "someone tried to sign up" notice instead, so the response never reveals registration. |
| Verify email | Code (30 min, 5 attempts) → account ACTIVE, the device becomes trusted, a session starts. |
| Login | Unknown email and wrong password take the same time (a dummy Argon2 verify) and return the same `INVALID_CREDENTIALS` message. Account-state errors (`EMAIL_NOT_VERIFIED`, `ACCOUNT_SUSPENDED`) appear only after a correct password. |
| New-device check | If the device cookie is unknown or untrusted, login returns `OTP_REQUIRED` + `challengeId` and emails a code (10 min). The code is bound to the device that started the login; a different browser can't use it. Success trusts the device and creates a "New sign-in" security notification. |
| Two-step verification (Phase 5) | Optional authenticator app (TOTP) with 10 single-use backup codes. When on, login returns `MFA_REQUIRED` + `challengeId` on **every** sign-in (instead of the emailed new-device code) and `POST /auth/login/mfa` completes it. Details: [security/authentication.md](security/authentication.md). |
| Reauthentication (Phase 5) | `POST /auth/reauthenticate {password, code?}` refreshes "recent sign-in" for `REAUTH_WINDOW_MINUTES` (default 10). Trusting a device, signing out other sessions and every two-step verification change answer `403 REAUTHENTICATION_REQUIRED` without it. |
| Lockout | 5 wrong passwords → sign-in paused 15 min (still the generic error, even with the right password), security event `ACCOUNT_LOCKED`, in-app + email notice. Per-IP throttles apply on top. |
| Logout | Revokes the session row (cookie replay stops working); `everywhere: true` revokes all. |
| Refresh | Rotates the token, keeps the original absolute expiry (rotation can't extend a session indefinitely). A rotated-out token used again after 30 s signs out every session of that sign-in and raises a HIGH `SESSION_TOKEN_REUSED` event ([security/session-management.md](security/session-management.md)). |
| Forgot / reset | Always 202, answered before the email is sent (so timing doesn't reveal the account). Reset link token (256-bit, 30 min, single use) → new password, all sessions revoked, notification. With two-step verification on, the reset also needs an authenticator or backup code (`MFA_REQUIRED` otherwise; the link stays valid). At most 6 reset and 6 verification emails per account per hour, whichever IP asks (same 202 beyond that). Resetting never affects wallets. |
| Change password | Needs the current password; other sessions are revoked. |
| Change email | Needs a recent sign-in. A 6-digit code (30 min, 5 attempts, 5 per hour) goes to the **new** address, and a notice naming the masked new address goes to the current one. Confirming swaps the email (verified), revokes every other session, raises a HIGH `EMAIL_CHANGED` event and emails the old address. If the new address already has an account, the answer is the same but that inbox gets a notice instead of a code, so the change can't complete and nothing is revealed. |
| Phone number | Optional, not used to sign in. Needs a recent sign-in; the number is validated per country (libphonenumber) and stored as E.164 only after the SMS code (10 min, 5 attempts) is confirmed. With `SMS_PROVIDER=none` (default) the API answers `503 SMS_UNAVAILABLE` and stores nothing. |
| Deactivate | Password + explicit confirm → status DEACTIVATED, sessions revoked, username released. |

**Code entry (GlassOTP).** Every place a 6-digit code is typed uses one component: `components/ui/glass-otp.tsx` on the web and `components/ui/GlassOTP.tsx` in the app. That covers email verification, the new-device sign-in code, two-step sign-in, reauthentication, two-step setup and changes, and password reset. It is one real input (`autocomplete="one-time-code"`, so SMS and email autofill and paste work) drawn as glass slots. It only collects the code: checking, expiry, the 5-attempt limit and resend limits stay on the server, and the server's answer comes back as the field's `verifying`, `error`, `expired` or `success` state. Wrong and expired codes get the same `INVALID_CODE` answer, so the field can't tell them apart either. Places that also accept a backup code have a switch to a plain text field. The offline web demo build (no backend) accepts any code except `000000` and says so on screen. That path is never reached when `NEXT_PUBLIC_PAYZEN_BACKEND=1`: every code goes to the server.

## Sessions

- Token: 256-bit random, in an **HttpOnly, SameSite=Lax** cookie (`Secure` + `__Host-` prefix when `COOKIE_SECURE=true`). The DB stores only SHA-256(token).
- Lifetime: absolute `SESSION_TTL_HOURS` (default 7 days) + sliding idle `SESSION_IDLE_MINUTES` (default 12 h). `last_seen_at` is written at most once a minute.
- Every request re-checks the session row, so revocation (logout, password change, device removal, admin suspension) takes effect immediately.
- Device cookie: long-lived random id, stored hashed; drives "trusted device" and the device list. IPs are stored truncated (/24 IPv4, /48 IPv6).

### Native app sessions (Phase 3)

The iOS/Android app identifies itself with `X-PAYZEN-Client: mobile`. For such requests:

- Sign-in, email verification, new-device verification and `/auth/refresh` return the session token in the body (`session: { token, expiresAt }`) and set **no cookies**. The app keeps the token only in iOS Keychain / Android Keystore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) and sends it as `Authorization: Bearer <token>`. OS cookie jars are plain files the app can't reliably wipe, so they're not used.
- The device is identified by `X-Device-Key`: 24 random bytes (32 base64url characters) generated by the app and kept in secure storage. It replaces the device cookie for new-device checks and the device list. A missing or malformed key is rejected (422).
- The device name comes from the app's User-Agent (`PAYZEN/<version> (<OS>; <model>)` → "PAYZEN app on iOS").
- A bearer token takes precedence over any cookie. A malformed or empty bearer header is rejected rather than falling back to a cookie.
- Bearer-authenticated requests don't need `X-CSRF-Token`: a browser never attaches an `Authorization` header by itself, so cross-site requests can't carry it. Cookie sessions keep every CSRF layer below.
- Same server-side rules as browsers: only the token's SHA-256 is stored, absolute and idle expiry, immediate revocation, rotation via `/auth/refresh` (the app rotates day-old tokens on launch). Logout revokes the session and deletes the phone's push tokens; the app deletes its stored token even when the logout request can't reach the server.

## CSRF

Cookie auth needs CSRF protection. Layers:
1. `SameSite=Lax` session cookie.
2. JSON-only bodies: a cross-site form can't send `application/json` without a CORS preflight, and preflights are refused for unknown origins.
3. Unsafe methods carrying a browser `Origin` must match `CORS_ORIGINS`/`APP_BASE_URL`. This also blocks login CSRF on public routes.
4. Authenticated unsafe requests must send `X-CSRF-Token` = HMAC(`SESSION_SECRET`, `csrf:` + sessionId), exposed in the readable `pz_csrf` cookie and from `GET /auth/session`.

## Passwords

Argon2id, m = 64 MiB, t = 3, p = 1 (parameters live in the PHC string; `needsRehash` upgrades old hashes at login). Policy matches the signup screen: 10–128 chars with upper, lower, digit and symbol, and no part of the email's local part.

## Account status and roles

`PENDING_VERIFICATION → ACTIVE ⇄ SUSPENDED`, `→ DEACTIVATED`. Roles: `USER`, `SUPPORT` (read-only admin views, masked emails), `ADMIN` (status changes, audit log). Role checks use the `@Roles()` decorator plus the global `RolesGuard`, which also requires two-step verification on the staff account (`403 ADMIN_MFA_REQUIRED` otherwise); changing an account's status needs a recent sign-in. Every admin action is audited.

## Evaluated, not implemented

| Option | Recommendation |
| --- | --- |
| **Passkeys (WebAuthn)** | Recommended next step: phishing-resistant, and it fits the "Continue with a passkey" button already in the UI. Not built in Phase 5: see [security/authentication.md](security/authentication.md#passkeys-not-implemented). Until then the button shows "not available yet" in backend mode. |
| **TOTP 2FA** | **Implemented in Phase 5** ([security/authentication.md](security/authentication.md)). |
| **Social login** | Not recommended for a wallet app at this stage: it adds account-recovery and account-linking attack surface for little benefit. |
| **SMS OTP** | Not recommended (SIM-swap risk). |

## Suspicious-login signals implemented
New device (code required), repeated failures (lockout + notice), new sign-in notifications, full session/device visibility and remote sign-out. Not implemented: impossible-travel/geo-IP checks (needs a geo provider), breached-password checks (k-anonymity HIBP API recommended).
