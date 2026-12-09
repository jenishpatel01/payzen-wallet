# Authentication security

How PAYZEN accounts are protected. Account authentication is separate from wallet signing: a
signed-in session can't move funds, because keys never leave the user's device. Flows and API
shapes: [../authentication.md](../authentication.md), [../api.md](../api.md). Findings referenced
as F-nn: [security-findings.md](security-findings.md).

## Factors

| Factor | Where | Protection |
| --- | --- | --- |
| Password | Every sign-in, reauthentication | Argon2id (64 MiB, t=3); same response and timing for unknown emails; 5 wrong → 15-minute lockout, except for a device the owner already trusted (it has its own 5-in-15-minutes limit); per-IP (10/min) and per-account throttles |
| Emailed code | Email verification; sign-in from an untrusted device when two-step verification is off | 6 digits, HMAC'd at rest, 5 attempts counted atomically, 10–30 min, bound to the device that started the sign-in, previous codes invalidated |
| Authenticator app (TOTP) | Every sign-in, reauthentication and password reset when on | RFC 6238 (SHA-1, 30 s, 6 digits, ±1 step); secret encrypted at rest; each code accepted once |
| Backup codes | Instead of the authenticator | 10 single-use codes, 50 bits each, keyed hashes only |

## Two-step verification (TOTP)

**Status: implemented and tested; available only where `MFA_ENCRYPTION_KEY` is set.** No environment
has it configured yet. Without the key, `GET /auth/mfa` reports `available: false` and setup answers
`503 MFA_UNAVAILABLE`; nothing falls back to storing secrets unencrypted.

### Enrollment

1. `POST /auth/mfa/totp/setup` (recent sign-in required) creates a 160-bit secret, stores it
   encrypted, and returns it once with an `otpauth://` URI. The web app shows the setup key and an
   "open in authenticator app" link. It does not draw a QR code (no QR library is bundled), so the
   key is typed or pasted into the app.
2. `POST /auth/mfa/totp/enable {code}` checks the first code. Only then is two-step verification on.
   The response carries 10 backup codes, the only time they're shown.
3. An in-app and email notice and a MEDIUM `MFA_ENABLED` security event follow.

### Storage

| Data | Stored as |
| --- | --- |
| TOTP secret | AES-256-GCM under `MFA_ENCRYPTION_KEY`, random 96-bit IV, the user id as associated data (a ciphertext copied to another user's row doesn't decrypt) |
| Last used time step | Integer; a code is accepted only if its step is newer, enforced by a conditional `UPDATE` (no double use, even concurrently) |
| Backup codes | HMAC-SHA256 under `MFA_ENCRYPTION_KEY` of the normalised code; marked used with a conditional `UPDATE` |
| Failed attempts | Counter + lock time on the user's MFA row |

Codes, secrets and backup codes are never logged: request bodies are never logged at all, and the
field-name redaction covers `secret` and `token` as a second line ([../logging.md](../logging.md)).
They are not put into security-event or audit metadata; the integration tests check the stored
`MFA_ENABLED` event and the status response for the secret.

### Brute force

- A sign-in challenge (`MFA_LOGIN`) allows 5 attempts and lasts 5 minutes.
- **Five wrong codes in a row, in any flow** (sign-in, reauthentication, reset, disable) lock second-
  factor checks for 15 minutes: the correct code is refused too (`429 MFA_LOCKED`). The user gets a
  security notification; the event is HIGH.
- Per-IP throttles (5/min) on every code endpoint, per-account throttles on authenticated ones.
- A password is still needed for every sign-in, so guessing codes requires the password first.

### Sign-in

With two-step verification on, a correct password returns `MFA_REQUIRED` and a challenge id instead
of a session, on every device. `POST /auth/login/mfa {challengeId, code}` accepts a TOTP code or a
backup code. The challenge is bound to the device that entered the password (device cookie or
`X-Device-Key`); another browser can't complete it. Success trusts the device. The emailed
new-device code is not sent when the authenticator is required, since the authenticator is the
stronger factor.

Backup-code use always creates a MEDIUM security event and a notification stating how many are left.

### Turning it off, replacing backup codes

Both need a recent sign-in **and** a current code (TOTP or backup). Turning it off is a HIGH event
with an email. Replacing backup codes invalidates every previous code.

## Reauthentication for sensitive actions

`POST /auth/reauthenticate {password, code?}` marks the session as recently authenticated for
`REAUTH_WINDOW_MINUTES` (default 10). When two-step verification is on, a code is required too. A
wrong password counts toward the sign-in lockout.

The session row's `authenticated_at` is set at sign-in and by reauthentication. Rotating the
session (`/auth/refresh`) copies it rather than resetting it, so rotation never makes a session
"recent".

Routes that require a recent sign-in (`RecentAuthGuard`, answer `403 REAUTHENTICATION_REQUIRED`):

| Route | Why |
| --- | --- |
| `POST /security/devices/:id/trust` | A trusted device skips the emailed new-device code |
| `POST /security/sessions/revoke-others` | A stolen session could sign the owner out everywhere |
| `POST /auth/mfa/totp/setup`, `/totp/enable`, `/disable`, `/backup-codes` | Changes the account's second factor |
| `PATCH /admin/users/:id/status` | Suspends or reactivates another account (staff route; also needs two-step verification) |

Already protected by the password itself: change password, deactivate account.

The web app handles the 403 centrally: a dialog asks for the password (and code, if needed), then
the API client retries the action once. Cancelling fails the action with its original message.

## Account recovery

| Situation | Path |
| --- | --- |
| Forgot password, two-step verification off | Emailed link (256-bit token, 30 min, single use) |
| Forgot password, two-step verification on | Emailed link **plus** an authenticator or backup code. Without the code the server answers `MFA_REQUIRED` and the link remains usable |
| Lost authenticator, has backup codes | Sign in with a backup code, then turn two-step verification off and on again |
| Lost authenticator and backup codes | **No self-service path.** Support would need an identity-verification procedure before removing the second factor; none is defined yet, deliberately, because a weak one would bypass the factor |

Every reset signs out all sessions. Wallet keys are unaffected by any account recovery.

## Emailed-code abuse

At most 6 verification and 6 password-reset emails per account per hour, 10 new-device codes and
20 two-step sign-in challenges, whichever IP asks (F-11). For the public endpoints (resend, forgot
password) the answer is unchanged beyond the cap, so the cap can't reveal registration; a
`CHALLENGE_LIMIT_REACHED` security event is recorded.

## Configuration

| Variable | Effect |
| --- | --- |
| `MFA_ENCRYPTION_KEY` | 32 random bytes, base64url. Must differ from `SESSION_SECRET` (enforced). **Never remove it once anyone has enrolled**: their sign-ins would fail with `MFA_UNAVAILABLE`. Rotate it with `MFA_ENCRYPTION_KEY_PREVIOUS` and `npm run mfa:rotate-key` ([environment.md](../environment.md#rotation)) |
| `REAUTH_WINDOW_MINUTES` | 1–60, default 10 |

Key rotation: not supported in place yet. A dual-key period (decrypt with old or new, re-encrypt on
use) is the intended design; until it exists, a leaked key means rotating it and asking enrolled
users to set two-step verification up again.

## Passkeys: not implemented

Passkeys (WebAuthn) are the strongest option against phishing, and the brief asked for them. They
were **not built in Phase 5**, for reasons that matter for security rather than effort:

- A passkey is bound to a relying-party ID (the production domain). No domain is deployed, so the
  RP ID, allowed origins and Android asset links / iOS associated domains can't be fixed or tested
  against the real configuration.
- The mobile app would need a native passkey module and the associated-domain entitlements, which
  can only be verified on signed builds on devices.
- Shipping a WebAuthn flow that hasn't been tested against its real origin risks either a broken
  login or a misconfigured origin check, which is worse than no passkeys.

Planned design, once a domain exists: `@simplewebauthn/server`, a `webauthn_credentials` table
(credential id, public key, sign counter, transports, created/last used), registration behind
reauthentication, user verification required, counter regression → HIGH event.

## Not implemented

- Breached-password check (k-anonymity range queries to a breach corpus).
- Geo/impossible-travel signals (needs a geo-IP provider).
- Support-assisted recovery for users who lost every second factor.
- Two-step verification setup in the mobile app (sign-in with a code works there; setup is web-only).
