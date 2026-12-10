# Backup and recovery

How PAYZEN's database is backed up, how to restore it, and how to prove that restores work.
Read this before enabling backups and again during an incident.

**Status (2026-12-07):** the backup job, storage client, restore and drill workflows are
implemented and were tested locally against PostgreSQL 18 and an S3-compatible server
(SeaweedFS). **No hosted database has been backed up, and no hosted restore has been performed.**
Production recovery is not verified until the first restore drill from a hosted backup passes and
is recorded in the [drill log](#drill-log).

## Layers

| Layer | What | Retention | Recovery point (RPO) | Status |
| --- | --- | --- | --- | --- |
| 1. Provider point-in-time recovery (PITR) | the managed Postgres provider's WAL archiving | the plan's window, **≥ 7 days required** | seconds to minutes | depends on the plan you buy (not purchased) |
| 2. Encrypted logical dumps | `.github/workflows/backup.yml` → `backend/scripts/db-backup-job.mjs` → S3-compatible storage at **another provider** | 35 daily + 12 monthly | ≤ 24 h | implemented; off until `BACKUPS_ENABLED=true` |

PITR covers "undo the last hour". Dumps cover what PITR can't: the provider account or region
being lost, a mistake noticed after the PITR window, and moving to another provider. Keep both.

### PITR requirements for the production database

- Plan with PITR (continuous WAL archiving), window **at least 7 days**; restore creates a **new**
  database or branch (never overwrites in place).
- Same PostgreSQL major version as CI and the dumps (18), same region as the API, encrypted at rest,
  TLS required.
- Record the plan name and window here once chosen: _not chosen yet_.

## Automated daily backups

Each run (02:30 UTC, `.github/workflows/backup.yml`):

1. **Configuration check:** every required secret and variable must be set, or the run fails and
   names the missing ones (a backup that silently doesn't happen is the failure this guards against).
2. **Dump** with `pg_dump -Fc` matching the server's major version (`BACKUP_PG_MAJOR`), as the
   read-only `payzen_backup` role. The job **refuses** a role that is a superuser or can write any
   table (`--require-readonly`). Row counts of every table are taken in the **same snapshot** as
   the dump (`pg_export_snapshot`), so a restore can be compared exactly.
3. **Encrypt** with AES-256-GCM (key from `BACKUP_PASSPHRASE` via scrypt). The job refuses to
   continue without a passphrase (`--require-encryption`), so an unencrypted dump is never uploaded.
4. **Upload** the archive (`.dump.enc`), its checksum (`.sha256`) and manifest (`.json`: size, tables,
   row counts, pg_dump version; no credentials) to `<prefix>/daily/YYYY/MM/`. Requests are signed
   (SigV4) with the payload's SHA-256, so the storage server rejects a corrupted upload.
5. **Verify** the stored copy: size check, then download it again and compare SHA-256.
6. **Monthly copy:** the first successful backup of each month is copied to `<prefix>/monthly/YYYY-MM/`.
7. **Retention:** delete daily sets older than 35 days (the newest set is always kept) and monthly
   sets older than 12 months. Only objects matching PAYZEN's own naming are ever deleted.
8. **Report:** step summary; optional heartbeat ping (`BACKUP_HEARTBEAT_URL`, `/fail` on failure);
   optional Pushgateway metrics (`BACKUP_PUSHGATEWAY_URL`) that drive the `PayzenBackupFailed` and
   `PayzenBackupStale` alerts ([monitoring.md](monitoring.md)). Temporary files are always deleted.

Transient storage errors (network, 5xx, 429) are retried 4 times with exponential backoff; other
errors fail immediately. Output names hosts, object keys and sizes only, never a credential, URL
with a password, or the passphrase.

### Setup (manual, outside the repository)

1. **Storage at a different provider than the database** (Cloudflare R2, Backblaze B2, AWS S3,
   Wasabi; any S3-compatible API with path-style access). Create a **private** bucket with:
   - versioning on, and object lock / retention (compliance or governance mode, ≥ 35 days) if
     offered, so a leaked key can't erase history;
   - an access key **limited to this bucket**: read, write, list, delete (delete is needed for
     retention; object lock still protects locked versions);
   - no public access, no lifecycle rule that deletes sooner than 35 days.
2. **Read-only database role** on the production database (run once as the owner; take the
   password from your password manager, never from chat or tickets):
   ```sql
   CREATE ROLE payzen_backup LOGIN PASSWORD '<from password manager>';
   GRANT pg_read_all_data TO payzen_backup;   -- PostgreSQL 14+; or GRANT SELECT on all tables + default privileges
   ```
   Use the **direct** (not pooled) connection string with `sslmode=require`.
3. **Passphrase:** generate 32+ random characters. Store it in the GitHub secret **and** offline in
   the password manager vaults of two people. Without it every archive is unrecoverable.
4. **GitHub** (Settings → Environments → `backups`, deployment branches: `main` only, **no** required
   reviewers because scheduled runs can't wait for approval). See
   [deployment-setup.md](deployment-setup.md#backups-environment).

   | Name | Kind | Value |
   | --- | --- | --- |
   | `BACKUP_DATABASE_URL` | secret | `postgresql://payzen_backup:…@host:5432/db?sslmode=require` |
   | `BACKUP_PASSPHRASE` | secret | the passphrase |
   | `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` | secret | bucket-scoped key |
   | `BACKUP_HEARTBEAT_URL` | secret (optional) | dead-man's-switch check URL (healthchecks.io, Better Stack heartbeat, Cronitor) |
   | `BACKUP_PUSHGATEWAY_URL` | secret (optional) | Pushgateway base URL if you run one |
   | `BACKUP_S3_ENDPOINT` | variable | `https://<account>.r2.cloudflarestorage.com`, `https://s3.<region>.backblazeb2.com`, … (https only) |
   | `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION` | variable | bucket name; region (`auto` for R2) |
   | `BACKUP_S3_PREFIX` | variable | e.g. `payzen/production` |
   | `BACKUP_PG_MAJOR` | variable | server major version, default `18` |
   | `BACKUPS_ENABLED` | **repository** variable | `true` to turn on both the Backup and Restore drill workflows |

5. Run **Actions → Backup → Run workflow** once, check the summary, then run
   **Restore drill** (below) and record it in the [drill log](#drill-log).
6. Configure the heartbeat to expect one ping per 24 h with a grace of 2 h, alerting by email and phone.

Other schedulers: any job runner with Node 26 and the matching `pg_dump` can run
`node backend/scripts/db-backup-job.mjs` with the same environment variables.

### When a backup fails

The run's summary names the failed stage. Typical causes:

| Stage | Cause | Action |
| --- | --- | --- |
| configuration | a secret or variable missing | set it in the `backups` environment |
| dump | role password changed, `pg_dump` major below the server's, network/TLS | fix the URL or `BACKUP_PG_MAJOR` |
| dump (read-only check) | the role can write | revoke the write privileges; **never** remove `--require-readonly` |
| upload / verify | key revoked or not bucket-scoped, bucket missing, provider outage (after 4 retries) | fix the key; rerun |
| retention | delete denied | key needs delete permission; object lock still protects history |

Rerun manually once fixed. If two consecutive days fail, treat it as an incident: RPO is now
longer than 24 h (PITR still covers the gap if the plan has it).

## Restore

Always restore into a **new, empty** database; never over the live one. `db-restore.mjs` refuses a
target that has tables.

### From a stored dump

```bash
cd backend
# 1. download + checksum (lists with --list; picks the newest daily with --latest)
BACKUP_S3_ENDPOINT=… BACKUP_S3_BUCKET=… BACKUP_S3_REGION=… BACKUP_S3_PREFIX=… \
BACKUP_S3_ACCESS_KEY_ID=… BACKUP_S3_SECRET_ACCESS_KEY=… \
  npm run db:backup:fetch -- --latest --out ./restore          # or --key <object key>
# 2. decrypt (authenticated), restore in one transaction, compare row counts with the manifest
BACKUP_PASSPHRASE=… npm run db:restore -- \
  --file ./restore/<name>.dump.enc --target-url <EMPTY database URL> \
  --expect-manifest ./restore/<name>.dump.enc.json
# 3. migration history, then forward to the release you will run
DIRECT_DATABASE_URL=<restored URL> npx prisma migrate status
DIRECT_DATABASE_URL=<restored URL> npx prisma migrate deploy   # only if the release is newer than the backup
```

Integrity checks performed: SHA-256 of the archive against the stored `.sha256`; AES-GCM
authentication (a modified or truncated archive, or a wrong passphrase, fails decryption);
`pg_restore` in a single transaction (all or nothing); every table's row count equal to the
count taken in the backup's own snapshot; Prisma's migration history readable and complete.

### From provider PITR

Use the provider's "restore to a new database / branch" at a time just before the incident,
then run step 3 above and the readiness check below.

### Switching the API to the restored database (incident)

1. Stop writes: scale the API to zero, or block it at the edge (maintenance).
2. Point `DATABASE_URL` (and `DIRECT_DATABASE_URL` in the deploy environment) at the restored
   database; redeploy the **current** release with `run_migrations=true`.
3. Verify: `/api/v1/health/ready` = `ok` with `migrations: ok`; sign in with a known test account;
   spot-check recent transactions against a block explorer (chain data is the source of truth for
   transaction status; the transaction monitor re-checks in-flight ones automatically).
4. Reopen traffic. Keep the old database untouched until the incident review closes.
5. Data written between the restore point and the incident is lost (RPO). Users' funds are on
   chain and unaffected: PAYZEN holds no keys.

### Bad migration

Migrations are forward-only and additive (enforced by `scripts/check-migrations.mjs` in CI).

- **Failed while applying** (`prisma migrate status` shows it failed): the API that was serving
  keeps serving; the new release was not deployed. Fix with a **new** migration; mark the failed
  one rolled back with `prisma migrate resolve --rolled-back <name>` after confirming nothing of it
  was applied (Postgres DDL is transactional, so a failed migration normally leaves no changes).
- **Applied but wrong** (data intact): roll the application back (redeploy the previous SHA with
  `run_migrations=false`), then ship a corrective forward migration. Never edit an applied migration.
- **Applied and destroyed data:** restore (PITR to just before the deploy, or the last dump) into a
  new database, then follow the switch-over above.

## Recovery objectives

| Objective | Target (first production phase) | Basis |
| --- | --- | --- |
| RPO | ≤ 5 min with PITR; ≤ 24 h if only dumps survive | provider WAL archiving; daily dump schedule |
| RTO | ≤ 4 h | new database from PITR or dump, verification, redeploy of a known image |

Measured so far (local only, 34 tables, dozens of rows): download + verify < 1 s, restore 0.5 s.
These say nothing about production sizes. The quarterly drill measures the real numbers; replace
the targets with measured values once there are two hosted drills.

## Restore drill (quarterly)

`.github/workflows/restore-drill.yml` runs on 1 January, April, July and October (and manually,
optionally with an object key). It downloads the latest daily backup, restores it into a throwaway
PostgreSQL **inside the runner**, compares every row count, checks migration history and applies
newer migrations, builds the API and requires `/health/ready` and `/networks` to succeed against
the restored data. The runner and the restored data are destroyed at the end. Production is never
written to.

After each run, add a line to the drill log: date, archive, durations, result, who checked.

### Recovery checklist

- [ ] Incident declared, writes stopped
- [ ] Restore point chosen (PITR time or archive key) and written down
- [ ] Restored into a new, empty database
- [ ] Checksum + decryption + single-transaction restore succeeded
- [ ] Row counts equal to the manifest (dumps) or plausible against metrics (PITR)
- [ ] `prisma migrate status` clean after `migrate deploy`
- [ ] API deployed against it; `/health/ready` ok; known account signs in
- [ ] In-flight transactions re-checked by the monitor (`payzen_tx_monitor_lag_seconds` back near 0)
- [ ] Traffic reopened; old database retained; timeline recorded

### Drill log

| Date | Source | Result |
| --- | --- | --- |
| 2026-12-05 | local `payzen_dev` (development, seeded) | ✅ 34 tables / 62 rows, counts equal, migrate status clean, restore 0.5 s. Wrong passphrase, tampered archive and non-empty target refused. **Local test, not a production drill.** |
| 2026-12-07 | local `payzen_dev` → local S3-compatible server (SeaweedFS) via `db-backup-job.mjs`, fetched with `db-backup-fetch.mjs` | ✅ read-only role enforced, encrypted upload verified by download, monthly copy, retention; restore with `--expect-manifest` 34 tables / 64 rows equal; migrate status clean; API `/health/ready` ok on the restored DB. Failure path: wrong storage key → run failed at "upload", `PayzenBackupFailed` fired in local Prometheus/Alertmanager and cleared after the next success. **Local test, not a production drill.** |
| 2026-12-09 | isolated containers: synthetic load database (300 users, 90,000 transactions, 76 MB) → local S3-compatible server → new empty PostgreSQL 18 | ✅ read-only role enforced; 12 MB encrypted archive verified after upload; restore with `--expect-manifest` 36 tables / 124,267 rows equal, 2.7 s; migrate status clean; API served pre-existing sessions and history from the restored DB. Writable role, missing or wrong passphrase, tampered archive (with and without a recomputed checksum) and non-empty target refused. **Local test, not a production drill** ([audit record](audit/disaster-recovery-verification.md)) |
| _first hosted drill_ | _pending: needs storage, the backups environment and `BACKUPS_ENABLED=true`_ | |
