# Beta rollback plan

What to do when a beta release goes wrong. It narrows the general procedures in
[operations.md](../operations.md#incident-response) and [backup-and-recovery.md](../backup-and-recovery.md)
to the beta: testnets only, invited testers, `ALLOW_MAINNET=false`.

**Status:** the steps below use workflows that exist in the repository and were exercised locally
([production-readiness.md](../production-readiness.md#phase-4-infrastructure-status-2026-12-07)).
No staging or production environment is configured yet, so none of them has run against hosted
infrastructure. Do the rehearsal on staging (section 6) before inviting testers.

## 1. Decide quickly

| Symptom | Action | Restore data? |
| --- | --- | --- |
| Wrong balance or transaction status shown, wrong transaction prepared, signing request differs from the review | **Stop transactions first** (section 2), then roll back the API | No, unless rows were written wrongly (section 5) |
| Error rate or latency alert after a deploy, data fine | Roll back the API (section 3) | No |
| Web pages broken, API fine | Roll back the web app (section 3) | No |
| A migration failed or broke the API | [backup-and-recovery.md](../backup-and-recovery.md#bad-migration) | Only if the migration destroyed data |
| Mobile build crashes or misbehaves | Stop distributing it (section 4) | No |
| Data exposure or a leaked secret | [secrets.md](../secrets.md#when-a-secret-leaks), then the SEV1 process | Depends |

A wrong answer about money is worse than no answer. When unsure whether data is correct, stop
transactions first and investigate second.

## 2. Stop transactions

The API has **no built-in switch to pause transactions**. Until one exists, use either option:

- **Edge rule:** block `POST /api/v1/transactions/*` with a Cloudflare rule. This works only if the
  API hostname is proxied through Cloudflare, which is optional in the
  [hosting design](../infrastructure.md). Sign-in, reads and history keep working.
- **Scale the API to zero:** this stops everything, including reads.

What happens to transactions already in progress:

- Transactions already broadcast are on chain, whatever PAYZEN does. When the API runs again, the
  monitor re-reads their status from the chain. It never marks one confirmed without a receipt.
- Prepared but unsigned intents expire on their own: 10 minutes on EVM and TRON, 60 s on Solana.
  Nothing needs cleaning up.

## 3. Roll back the API or the web app

**API.** Run **Deploy production** (or redeploy staging) with the previous release SHA and
`run_migrations=false`. The previous SHA is in the last successful run's summary. The workflow waits
until `payzen_build_info` reports the old SHA and readiness passes, then runs the smoke checks.

By policy, migrations are forward-only and additive, and the CI migration gate blocks unreviewed
destructive SQL. So the previous release runs against the newer schema. If a release shipped a
migration that the previous code can't run against, its PR must say so. In that case, follow
[backup-and-recovery.md](../backup-and-recovery.md#bad-migration) instead of a plain rollback.

**Web.** Redeploy the previous web build. On Vercel, promote the previous deployment; on a
container platform, run the previous `payzen-web` image. The web app holds no data, so this is
always safe.

**Never do these as part of a rollback:**

- delete or edit transactions, transaction events, audit logs or security events
- reset a user's wallet
- mark a transaction confirmed or failed by hand

## 4. Mobile

Beta builds go out as internal EAS builds (`preview` profile, `distribution: internal`) to invited
testers only.

- Stop sharing the build link, and tell testers which build to uninstall.
- Send the previous build to the same testers, or a fixed build when it's ready.
- A mobile build can't be pulled from a phone remotely. If the problem is on the server side (API
  contract, wrong data), fix or roll back the API, and every client gets the fix at once.
- No over-the-air update channel is configured (`expo-updates` isn't installed), so there is no OTA
  rollback path.

## 5. Data

Restore only for corruption, never to "undo" a release. Use point-in-time recovery into a **new**
database, verify it, then switch `DATABASE_URL` ([operations.md](../operations.md#disaster-recovery)).
Transactions recorded after the restore point still exist on chain. After a restore, reconcile them
from chain data before telling users anything about their history.

## 6. Rehearse before the beta

On staging, once it exists:

1. Deploy release A, then release B.
2. Roll back to A with `run_migrations=false`. Confirm that `payzen_build_info` shows A and the smoke
   checks pass.
3. Stop transactions with the method chosen in section 2. Confirm that reads still work, and that
   web and mobile refuse a send with a clear error.
4. Run a restore drill from a hosted backup (the **Restore drill** workflow) and log how long it
   took.

Record the date and the results in [beta-readiness.md](beta-readiness.md). Until then, this plan is
written and locally exercised, not rehearsed.
