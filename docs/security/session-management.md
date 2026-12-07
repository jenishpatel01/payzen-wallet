# Session and device security

How PAYZEN sessions are issued, kept, rotated, detected as stolen and ended. Flow summary:
[../authentication.md](../authentication.md#sessions). Findings: F-03, F-10 in
[security-findings.md](security-findings.md).

## Tokens

| Property | Browser | Mobile app |
| --- | --- | --- |
| Token | 256-bit random, opaque (no JWT) | same |
| Carried in | `pz_session` cookie: HttpOnly, SameSite=Lax, `Secure` + `__Host-` prefix when `COOKIE_SECURE=true` | `Authorization: Bearer`, kept in Keychain / Keystore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) |
| CSRF | HMAC token bound to the session, double-submitted; Origin allow-list | not needed (never sent ambiently) |
| Stored server-side | SHA-256 of the token only | same |

Every request re-reads the session row, so a revocation takes effect on the next request.

## Lifetime

| Limit | Default | Notes |
| --- | --- | --- |
| Absolute | `SESSION_TTL_HOURS` = 168 (7 days) | never extended, also not by rotation |
| Idle | `SESSION_IDLE_MINUTES` = 720 (12 h) | sliding; `last_seen_at` written at most once a minute |
| Recent sign-in | `REAUTH_WINDOW_MINUTES` = 10 | for sensitive actions ([authentication.md](authentication.md#reauthentication-for-sensitive-actions)) |
| Live sessions per account | `MAX_SESSIONS_PER_USER` = 20 | a new sign-in beyond it signs out the least recently used |

## Rotation and reuse detection

`POST /auth/refresh` (used by the mobile app for day-old tokens) issues a new token, copies the
absolute expiry and the last authentication time, and revokes the old session with reason
`rotated`.

Every session belongs to a **family**: a sign-in starts one, each rotation stays in it
(`user_sessions.family_id`, `rotated_from_id`).

When a rotated-out token is presented again:

| When | Interpretation | Action |
| --- | --- | --- |
| Within 30 s of its rotation | A race: the client sent a request with the old token while refreshing | `401 SESSION_EXPIRED`, nothing else |
| Later | The token was copied. Either the thief refreshed first (and holds the newest token) or the user did (and the thief replays the old one). PAYZEN can't tell which party is which | **Every live session of that family is revoked** (`token_reuse`), HIGH `SESSION_TOKEN_REUSED` event, forced security notification. Other sign-ins of the account (other devices) are not touched |

Repeated replays of the same token after the family is revoked don't raise further alarms.

Side effect, accepted: if the app fails to save a rotated token and keeps using the old one, it is
signed out (it fails safe).

Browser sessions are not rotated periodically: the cookie is HttpOnly, so in-page script can't read
it, and the idle and absolute limits apply.

## Revocation

| Trigger | Scope | Reason recorded |
| --- | --- | --- |
| Logout | that session (+ its phone's push tokens) | `logout` |
| Logout everywhere | all | `logout_all` |
| Sign out a session from the Security Center | that session | `user_revoked` |
| Sign out others (recent sign-in required) | all but the current one | `user_revoked_others` |
| Remove a device | its sessions, push tokens; device untrusted | `device_removed` |
| Password change | all others | `password_changed` |
| Password reset | all | `password_reset` |
| Admin suspends the account | all | `admin_suspended` |
| User deactivates the account | all | `account_deactivated` |
| Account found inactive while a session is used | that session | `account_inactive` |
| Token reuse detected | the family | `token_reuse` |
| Session cap | least recently used beyond the limit | `session_limit` |

## Devices

A device is identified by a long-lived random key: an HttpOnly cookie in browsers and
`X-Device-Key` from the app's secure storage. Only its hash is stored. A device starts untrusted:
signing in from it needs the emailed code, or the authenticator when two-step verification is on.
Marking a device as trusted from another session needs a recent sign-in. Removing a device ends its
sessions and stops its push notifications.

## Suspicious sign-in signals

| Signal | Basis | Action |
| --- | --- | --- |
| Unknown device | verified (device key not seen or untrusted) | code required; notification after sign-in |
| Five wrong passwords | verified | 15-minute lockout; notification and email |
| Five wrong second-factor codes | verified | 15-minute MFA lockout; notification |
| Network not used by the account in 90 days (IPv4 /24, IPv6 /48) | **heuristic**: VPNs, mobile networks and travel trigger it | LOW `LOGIN_NEW_NETWORK` event in the security history; never blocks |
| Rotated token reused | verified (token state) | family revoked, HIGH event, notification |

Not implemented: geo-IP and impossible-travel checks (need a geo provider PAYZEN doesn't have),
device fingerprinting beyond the device key.

## Tests

`backend/test/integration/session-security.test.ts` (15 tests):
- absolute and idle expiry
- logout, including a browser cookie captured before logout and replayed after it
- revocation from another device
- malformed and unknown tokens
- rotation lineage, and rotation not extending the expiry
- the race window
- a stolen token replayed after the thief refreshed, which revokes the thief's newest token too
- other sign-ins left alone
- one alarm per incident
- refreshing with a rotated token
- the session cap and its least-recently-used order; rotations not counted
- the new-network signal

Also relevant: `mobile-session.test.ts` (bearer flow, device key) and `mfa.test.ts` (recent sign-in
not renewed by rotation).
