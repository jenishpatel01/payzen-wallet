# Data protection assessment

Phase 7, 2026-12-09. Based on the database schema, the API and the clients as they are in the
repository. **Not legal advice**; legal points are marked for counsel. The main frameworks are
India's DPDP Act 2023 with the DPDP Rules 2025 (most obligations reported to start 13 May 2027),
and the GDPR if PAYZEN is offered in the EU ([regulatory-assessment.md](regulatory-assessment.md)).

## Personal data PAYZEN processes

| Category | Fields (table) | Purpose | Source | Retention today |
| --- | --- | --- | --- | --- |
| Account | `email`, Argon2id password hash, verification and login timestamps, failed-login count (`users`) | sign-in, security email | user | life of account; **not scrubbed after deactivation** (not built) |
| Profile (optional) | `username`, `displayName`, `bio`, `location`, `country`, `avatarUrl` (`user_profiles`) | payment identity | user | life of account |
| Preferences | currency, privacy and notification switches, `discoverable` (`user_settings`) | app behaviour | user | life of account |
| Two-step verification | TOTP secret encrypted with `MFA_ENCRYPTION_KEY`; backup codes as keyed hashes (`user_mfa`, `mfa_backup_codes`) | security | generated | until turned off |
| Devices and sessions | device name, platform, user agent, **IP truncated to /24 (IPv4) or /48 (IPv6)**, hashed session tokens (`devices`, `user_sessions`) | session security, new-device alerts | request | sessions: expiry + 30 days (job) |
| Push tokens | Expo push token (`push_tokens`) | notifications | device | disabled + 30 days (job) |
| Wallet addresses | public addresses, wallet names, labels (`wallets`, `wallet_accounts`) | balances, history | user | life of account. Addresses are pseudonymous, but linked to an email they are personal data |
| Financial activity | transactions, events, payment requests (with free-text notes), payment links, swap orders | history, status tracking | user and public chains | life of account + legal retention; anonymisation on erasure **not built** |
| Address book (third parties) | contact names and addresses (`payment_recipients`) | convenience | user, about **other people** | until the user deletes them |
| Notifications | in-app messages | information | system | 180 days (job) |
| Security events and audit log | event type, truncated IP, user agent, metadata | security, accountability | system | never deleted today; periods to be set with counsel |
| Application logs | request id, route pattern, status, timing; **no bodies, headers, cookies or query strings** | operations | system | target 30 days; not shipped anywhere yet |

**Not collected:** private keys, recovery phrases, PINs, government ID, phone number, date of birth,
precise location, contacts from the device, analytics. The "Share anonymous usage data" switch in
web settings is stored locally only and sends nothing. The web CSP allows connections to PAYZEN only,
and loads no third-party scripts.

## Processors and recipients (once configured)

| Recipient | Receives | Configured? |
| --- | --- | --- |
| Hosting, database and backup storage providers | everything above (backups encrypted with PAYZEN's key before upload) | No |
| Email provider (Resend) | email address, message content (codes, alerts) | No |
| Expo push service | push token, notification text | No |
| RPC providers | public addresses and transactions, the server's IP (not the user's) | Public endpoints only |
| LI.FI (swaps) | addresses, amounts | Implemented, not live |
| Sentry (optional) | scrubbed error reports: no request data, users or breadcrumbs | No |
| Monitoring and log services | metrics (no personal data); logs as above | No |

Each needs a data processing agreement and a check on where it stores data before production.
Cross-border transfer rules depend on the hosting region (counsel: L-7).

## Rights and how the product supports them

| Right (DPDP / GDPR) | Support today | Gap |
| --- | --- | --- |
| Notice | `/legal/privacy` | **Placeholder text**, marked as not binding. Needs counsel-reviewed notice before launch |
| Access | profile, sessions, devices, history visible in the app; activity and portfolio CSV export (client-side) | No complete account data export |
| Correction | profile and settings editable | Email change: check flow before launch |
| Erasure | `DELETE /users/me` deactivates the account (password required, sessions revoked) | **Scrubbing after the 30-day grace period is not implemented.** Personal data stays until it is built or done by hand |
| Withdraw consent | notification switches; account deletion | Depends on the lawful basis chosen (L-8) |
| Grievance redress | — | **No contact or process.** DPDP requires a published contact for questions about processing |
| Nominate (DPDP) | — | Not built; counsel to confirm the expected mechanism |

## Children

There is **no age check**. DPDP requires verifiable parental consent to process a child's (under 18)
personal data. **Legal requirement:** decide the approach before launch (L-9). Recommendation:
restrict to adults in the terms and add an age confirmation at sign-up. Do not collect a date of
birth unless counsel says it is necessary.

## Security safeguards (DPDP "reasonable security safeguards")

In place: Argon2id passwords; hashed session tokens with rotation and reuse detection; CSRF
protection; two-step verification; encrypted TOTP secrets; IP truncation at write time; log
redaction; least-privilege database roles; encrypted backups; TLS and HSTS enforced in production
code. Details: [../audit/phase-7-security-assessment.md](../audit/phase-7-security-assessment.md).

Not yet in place: hosted encryption at rest (provider), access logging for production data,
breach-detection alerts that reach a person, an independent penetration test.

## Breach handling

Incident procedure: [../operations/incident-escalation.md](../operations/incident-escalation.md).
Notification duties to plan for (verify with counsel):

- DPDP: notify the Data Protection Board and each affected person. The Rules are reported to set a
  detailed report within 72 hours.
- CERT-In: report specified cyber incidents within 6 hours, if the entity is in scope.
- GDPR (if applicable): supervisory authority within 72 hours; affected people without undue delay
  when the risk is high.

## Findings and actions

| # | Type | Item |
| --- | --- | --- |
| DP-1 | Legal requirement | Replace the placeholder privacy notice with counsel-reviewed text |
| DP-2 | Legal requirement | Build personal-data scrubbing after deactivation (email, profile, address-book names, notes, device data), keeping pseudonymous financial records only as long as counsel requires |
| DP-3 | Legal requirement | Publish a grievance contact and process |
| DP-4 | Legal requirement | Age / parental-consent approach (L-9) |
| DP-5 | Legal requirement | Data processing agreements with each processor; record where data is stored |
| DP-6 | Recommendation | Make `discoverable` default to off (it defaults to on), so a username is not findable until the user chooses |
| DP-7 | Recommendation | Full account data export (JSON) to serve access requests without manual work |
| DP-8 | Recommendation | Set retention periods for `audit_logs` and `security_events` with counsel and implement them |
| DP-9 | Recommendation | Explain in the app that address-book entries describe other people and are visible only to the user |

Do not collect additional data to look compliant. The current minimal design (no KYC, no phone,
truncated IPs) is an advantage under every framework above.
