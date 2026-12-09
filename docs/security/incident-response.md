# Security incident response

How security problems in PAYZEN are detected and what to do about them. The general incident
procedure (severity levels, containment, communication, review) is in
[../operations.md](../operations.md#incident-response); this document adds the security signals and
the security-specific runbooks.

## What is and isn't connected

- The API exports security metrics, and `ops/monitoring/alerts.yml` defines alert rules for them.
  The rules are unit-tested with `promtool` in CI.
- **No alert reaches a person yet.** `alertmanager.yml` has empty placeholder receivers, and no
  Grafana Cloud contact point has been verified. Until someone configures a receiver and sends a test
  alert through it, these alerts are visible only in the Prometheus or Alertmanager UI. See
  [../monitoring.md](../monitoring.md#alert-routing).
- No one is on call. Name an on-call person and a backup before production
  ([../operations.md](../operations.md#incident-response)).

## Security signals

| Metric | Labels | Meaning |
| --- | --- | --- |
| `payzen_security_events_total` | `type`, `severity` | Every event written to a user's security history (sign-ins, lockouts, MFA changes, token reuse, revocations, …). Counted even if storing the row fails. |
| `payzen_security_event_write_failures_total` | none | Events that could not be stored: the user's history has a gap |
| `payzen_security_rejections_total` | `code` | Requests refused with `UNAUTHENTICATED`, `SESSION_EXPIRED`, `FORBIDDEN`, `CSRF_FAILED`, `RATE_LIMITED`, `INVALID_CREDENTIALS`, `ACCOUNT_LOCKED`, `ACCOUNT_SUSPENDED`, `INVALID_CODE`, `MFA_LOCKED`, `REAUTHENTICATION_REQUIRED` or `SIGNED_TX_MISMATCH`. This includes attempts that create no stored event, such as a sign-in with an unknown email. |
| `payzen_rpc_disagreements` | `network` | Quorum reads (receipts, block hashes) where two RPC providers gave different answers, since process start |
| `payzen_rpc_endpoint_state{state="misconfigured"}` | `network`, `endpoint` | An endpoint reported the wrong chain id and was taken out of rotation |

No label holds a user id, email, IP address, wallet address or token. Per-user detail is in the
`security_events` table (shown to the user in the Security Center) and in the admin audit log.

## Security alerts

Thresholds are starting points for a small testnet deployment. Tune them once there is real traffic.
No alert blocks anything: per-user controls (rate limits, lockouts, session-family revocation,
intent matching) have already acted when these fire.

| Alert | Condition | Severity | Runbook |
| --- | --- | --- | --- |
| PayzenLoginFailureSurge | > 100 failed sign-ins in 15 min | ticket | [login failure surge](#login-failure-surge) |
| PayzenAccountLockoutSurge | ≥ 5 account or two-factor lockouts in 15 min | ticket | [login failure surge](#login-failure-surge) |
| PayzenSessionTokenReuse | any new refresh-token reuse in 15 min | ticket | [account or session compromise](#account-or-session-compromise) |
| PayzenMfaDisabledSurge | ≥ 5 accounts turn off two-factor in 1 h | ticket | [account or session compromise](#account-or-session-compromise) |
| PayzenCsrfRejectionSurge | > 20 CSRF/Origin refusals in 15 min | ticket | [CSRF rejection surge](#csrf-rejection-surge) |
| PayzenSignedTxMismatch | ≥ 3 signed transactions refused as not matching their intent in 1 h | ticket | [signed transaction mismatch](#signed-transaction-mismatch) |
| PayzenSecurityEventWriteFailing | any event not stored in 15 min | ticket | [security event write failures](#security-event-write-failures) |
| PayzenRpcDisagreement | any new provider disagreement in 15 min | **page** | [RPC or provider compromise](#rpc-or-provider-compromise) |
| PayzenRpcEndpointWrongChain | an endpoint on the wrong chain for 5 min | ticket | [RPC or provider compromise](#rpc-or-provider-compromise) |

Backup alerts (`PayzenBackupFailed`, `PayzenBackupStale`, `PayzenBackupNeverReported`) are
described in [../backup-and-recovery.md](../backup-and-recovery.md#when-a-backup-fails). A
suspected *compromise* of a backup is covered [below](#backup-compromise).

## Runbooks

In every case: open an incident note first (time, signal, who is on it). Keep `ALLOW_MAINNET=false`.
PAYZEN holds no private keys or recovery phrases, so no server-side incident can by itself move user
funds. A compromised session or server can still mislead users about what to sign, which is why the
clients check each transaction against what the user asked for
([wallet-security.md](wallet-security.md)).

**Pausing transactions.** When PAYZEN might be helping users sign something wrong (a compromised
provider, a bad deploy, a suspected API compromise), set `TRANSACTIONS_PAUSED=true` and restart the
API. New transfers, payments, contract calls and swaps are refused with `503 TRANSACTIONS_PAUSED`,
including ones prepared before the switch; revoking token approvals still works. Balances, history
and sign-in are unaffected. The admin system status and the startup log show the switch. Set it back
to `false` and restart once the cause is fixed.

### Login failure surge

Credential stuffing, a password-spraying run, or a broken client retrying.

1. Look at `payzen_security_rejections_total` by code and `payzen_http_request_duration_seconds_count`
   for `/api/v1/auth/login`, then at the API logs for the same window. Logs carry IP prefixes,
   never passwords.
2. Is it concentrated on a few accounts (lockouts rising) or spread thin (many unknown emails)?
3. Rate limits and lockouts already apply per IP and per account. If they are not containing it,
   block or challenge the source networks at the edge (CDN/WAF). Don't relax the lockout.
4. For accounts that signed in successfully during the window from a new network
   (`LOGIN_NEW_NETWORK`, `LOGIN_NEW_DEVICE` events), follow the next runbook.

### Account or session compromise

Signals: `SESSION_TOKEN_REUSED` (a rotated refresh token was used again), a burst of `MFA_DISABLED`,
or a user report.

1. **Contain for the user.** Token reuse already revokes the whole session family, and the user sees
   the event. If takeover is suspected, an admin suspends the account
   (`PATCH /api/v1/admin/users/:id/status`, `SUSPENDED`). That revokes all of its sessions, notifies
   the user and is audit-logged.
2. **Ask the user to move funds if their device may be compromised.** The server cannot freeze
   on-chain funds and never holds keys. If the recovery phrase may be exposed (malware, phishing),
   the only remedy is a new wallet and moving the funds there.
3. Look at the user's `security_events` and the audit log for the window: new devices or networks,
   password or MFA changes, revocations, prepared approvals.
4. Have the user reset their password, re-enroll two-factor and regenerate backup codes, then
   reactivate the account.
5. **Many accounts at once:** suspect a server-side leak (database, logs, `SESSION_SECRET`).
   - Rotate `SESSION_SECRET`. CSRF tokens are derived from it; clients fetch new ones.
   - Sign everyone out: there is no admin endpoint for all users, so set `revoked_at = now()`
     on every open row of `user_sessions`, recording the reason in the incident note. Session
     tokens are stored only as SHA-256 hashes, but revoking costs users a sign-in and removes
     any doubt.
   - Treat it as a data incident ([../secrets.md](../secrets.md#when-a-secret-leaks)).

### CSRF rejection surge

A site is trying cross-site requests against signed-in users, or a legitimate origin is missing from
`CORS_ORIGINS` / `APP_BASE_URL` after a deploy.

1. Check whether the refusals began at a deploy. If so, fix the origin configuration.
2. Otherwise the requests were refused, which is the control working. Find the referring origin in
   the logs. If it impersonates PAYZEN, report the phishing domain to its registrar and host.

### Signed transaction mismatch

A client submitted a signed transaction that differs from the intent the user reviewed. The API
refused it, so nothing was broadcast.

1. Group the events by user and client (logs, `security_events`). One user: suspect malware on that
   device or a modified app; contact them. Many users on one client version: suspect a client bug
   or a compromised release. Stop distribution of that build.
2. Check the release history for changes to `/transactions/prepare` or the client signing code.

### Security event write failures

The database refused security-history inserts. Sign-ins and other actions continue, but the user's
history and the audit trail have a gap.

1. Check `PayzenDatabaseDown` and the database's health, disk and connection limits.
2. Note the gap's time window in the incident record. The events are lost; the metric shows how many.

### RPC or provider compromise

`PayzenRpcDisagreement`: two providers returned different receipts or block hashes. PAYZEN refused to
pick one, so no confirmation was recorded from the disputed answer. `PayzenRpcEndpointWrongChain`: an
endpoint answered for another chain and was taken out of rotation.

1. Find the endpoint from the `RpcPool` warning in the logs ("providers disagree", "wrong-chain").
   Compare it with a block explorer for the same block or transaction.
2. **Lagging after a reorg** (the answer catches up within minutes): no action beyond watching.
   **Wrong or inconsistent data:** remove the endpoint from `RPC_URLS_<NETWORK>` and redeploy.
   Rotate its API key if the provider might be compromised.
3. Check transactions confirmed during the window against the explorer. A status confirmed from
   wrong data must be corrected and the users told. That is a SEV1 under
   [../operations.md](../operations.md#incident-response).
4. With fewer than two providers left, `PayzenRpcNoQuorum` follows: add another provider.
   Confirmations aren't cross-checked until then.

The same applies to the other providers: LI.FI (before signing, the web client checks a swap
against the quoted router, the amount and the chain) and TronGrid. A provider that returns wrong data is removed
from configuration, never silently replaced by an unverified one.

### Backup compromise

A backup archive, the bucket's access keys, or `BACKUP_PASSPHRASE` may have been exposed.

**What a stored dump contains:**
- account data: emails, display names, wallet addresses, transaction history
- Argon2id password hashes
- session and backup-code hashes
- TOTP secrets, encrypted under `MFA_ENCRYPTION_KEY`, which is not in the backup

**It holds no private keys or recovery phrases.**

1. **Archive and access keys, passphrase safe:** the archives are AES-256-GCM encrypted, so the
   data is not readable. Rotate the bucket keys, review the bucket's access logs, and check that
   nothing was deleted or replaced. Restores verify each archive's authentication tag and checksum.
2. **Passphrase exposed as well:** treat it as a personal-data breach.
   - Rotate `BACKUP_PASSPHRASE`; new backups use it. Old archives stay readable with the old one,
     so decide whether to delete them.
   - Rotate `MFA_ENCRYPTION_KEY` only if it was exposed too.
   - Force a password reset for affected users. The hashes are Argon2id, but offline cracking is
     possible for weak passwords.
   - Revoke all sessions.
   - Notify users and, where the law requires it, the authorities.
3. **Restore integrity:** a restore checks the archive's SHA-256, its AES-GCM authentication and
   its row counts against the manifest ([../backup-and-recovery.md](../backup-and-recovery.md#restore)).
   - Without the passphrase, nobody can produce an archive that passes those checks.
   - With bucket write access **and** the passphrase, an attacker could. In that case, prefer
     the database provider's point-in-time recovery, or archives made before the exposure whose
     checksums were recorded elsewhere.

### Leaked secret

See [../secrets.md](../secrets.md#when-a-secret-leaks).

## After an incident

Write the review within a week: timeline, root cause, and actions with owners. Add a test or an alert
so the same thing can't recur silently, and record any finding in
[security-findings.md](security-findings.md).
