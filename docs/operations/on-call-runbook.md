# On-call runbook

What the person on call does when something goes wrong in PAYZEN. **Status 2026-12-09: no one is on
call, no alert reaches a person, and this runbook has never been exercised.** It becomes usable once
[production-readiness.md](production-readiness.md) gates O-5, O-13 and O-14 are closed.

## Before a shift

- [ ] You can sign in to: GitHub (Actions), the hosting provider, the database provider, the
      monitoring service, the log service, DNS/Cloudflare. Check each one, don't assume.
- [ ] You can reach the backup person and the incident lead ([incident-escalation.md](incident-escalation.md)).
- [ ] You know the release currently serving (last **Deploy production** summary) and the one before it.
- [ ] This runbook and the escalation contacts are available **outside** the production systems.

## First 15 minutes of any page

1. **Acknowledge** the page so it stops escalating.
2. **Open an incident note**: time, alert, what you see. Keep writing in it as you go.
3. **Classify** with the severity table in [incident-escalation.md](incident-escalation.md#severity).
   If money could be shown or prepared wrongly, it is SEV1.
4. **SEV1:** stop transactions first ([../release/rollback-plan.md](../release/rollback-plan.md#2-stop-transactions)),
   then call the incident lead. Don't debug while wrong answers are being served.
5. **Recent deploy?** If the problem started within an hour of a deploy, roll back
   ([below](#roll-back)) before investigating.
6. Follow the alert's runbook (table below).

## Alerts

`page` alerts need action now; `ticket` alerts need action in working hours. Rules are in
`ops/monitoring/alerts.yml`.

| Alert | Severity | First action | Runbook |
| --- | --- | --- | --- |
| PayzenApiDown, PayzenApiMetricsAbsent | page | Check `/health/live` and `/health/ready` from outside; check the platform's instance status and recent deploys | [monitoring.md](../monitoring.md#payzenapidown) |
| PayzenHigh5xxRate | page | Group 5xx by `code` in metrics and logs; roll back if it follows a deploy | [monitoring.md](../monitoring.md#payzenhigh5xxrate) |
| PayzenHighLatency | ticket | Check DB latency, RPC latency, event-loop lag | [monitoring.md](../monitoring.md#payzenhighlatency) |
| PayzenDatabaseDown | page | Provider status page; connection limits; recent credential rotation | [monitoring.md](../monitoring.md#payzendatabasedown) |
| PayzenMigrationsPending | page | A release expects a migration that isn't applied: readiness stays 503 | [backup-and-recovery.md](../backup-and-recovery.md#bad-migration) |
| PayzenTxMonitorFailing, PayzenTxMonitorStale, PayzenTxMonitorLag | page | Users' transaction statuses are not updating. Check RPC health first. Never mark transactions by hand | [monitoring.md](../monitoring.md#payzenjobfailing), [#payzentxmonitorlag](../monitoring.md#payzentxmonitorlag) |
| PayzenJobFailing | ticket | Which job (`job` label); logs for that job | [monitoring.md](../monitoring.md#payzenjobfailing) |
| PayzenRpcEndpointOpen, PayzenRpcFailures, PayzenRpcNoQuorum | ticket | Provider status; add or swap a provider in `RPC_URLS_*` | [monitoring.md](../monitoring.md#payzenrpc) |
| **PayzenRpcDisagreement** | page | Providers disagree about chain data: possible provider compromise. Treat as SEV1 until explained | [incident-response.md](../security/incident-response.md#rpc-or-provider-compromise) |
| PayzenRpcEndpointWrongChain | ticket | Remove the endpoint from config | [incident-response.md](../security/incident-response.md#rpc-or-provider-compromise) |
| PayzenIndexerDelayed, PayzenIndexerCursorFailing | ticket | Incoming transfers appear late; check RPC for that network | [monitoring.md](../monitoring.md#payzenindexerdelayed) |
| PayzenRateLimitFallback | ticket | Redis unreachable; limits are per instance meanwhile | [monitoring.md](../monitoring.md#payzenratelimitfallback) |
| PayzenSignInsRefusedBusy | ticket | Password hashing saturated: attack or under-provisioned | [monitoring.md](../monitoring.md#payzensigninsrefusedbusy) |
| PayzenBackupFailed, PayzenBackupStale | page | Read the failed stage in the Backup run summary | [backup-and-recovery.md](../backup-and-recovery.md#when-a-backup-fails) |
| PayzenBackupNeverReported | ticket | Pushgateway or the job's metrics push is misconfigured | [backup-and-recovery.md](../backup-and-recovery.md#when-a-backup-fails) |
| PayzenLoginFailureSurge, PayzenAccountLockoutSurge | ticket | Credential stuffing or targeted lockout (P7-10) | [incident-response.md](../security/incident-response.md#login-failure-surge) |
| PayzenSessionTokenReuse, PayzenMfaDisabledSurge | ticket | Possible account takeover | [incident-response.md](../security/incident-response.md#account-or-session-compromise) |
| PayzenCsrfRejectionSurge | ticket | Broken client release or attack | [incident-response.md](../security/incident-response.md#csrf-rejection-surge) |
| **PayzenSignedTxMismatch** | ticket | A signed transaction didn't match its intent. Escalate as a possible client compromise | [incident-response.md](../security/incident-response.md#signed-transaction-mismatch) |
| PayzenSecurityEventWriteFailing | ticket | Users' security history has gaps | [incident-response.md](../security/incident-response.md#security-event-write-failures) |

## Common actions

### Roll back

Run **Deploy production** with the previous release SHA and `run_migrations=false`. The workflow
waits until `payzen_build_info` reports that SHA and smoke checks pass. Web: promote or redeploy the
previous web build. Details: [../release/rollback-plan.md](../release/rollback-plan.md#3-roll-back-the-api-or-the-web-app).

### Stop transactions

There is no built-in switch. Block `POST /api/v1/transactions/*` at the edge if the API is proxied,
or scale the API to zero ([../release/rollback-plan.md](../release/rollback-plan.md#2-stop-transactions)).

### Never

- Edit or delete transactions, audit logs or security events.
- Mark a transaction confirmed or failed by hand.
- Turn on `ALLOW_MAINNET`.
- Paste a secret, token or user data into chat, tickets or the incident note.
- Restore a backup over the live database (always into a new one).

## Handing over

At the end of a shift, write down: open incidents, actions taken, anything muted and until when.
Unmute everything you muted, or hand it over by name.
