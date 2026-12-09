# Disaster recovery verification

Independent re-check of the Phase 4 backup implementation and a new restore drill, 2026-12-09.
**This drill ran on a local machine with throwaway containers, not on hosted infrastructure.** No
production database exists, so nothing production was touched or could have been.

## What exists (checked in code and on GitHub)

| Control | Implementation | Verified state 2026-12-09 |
| --- | --- | --- |
| Schedule | `.github/workflows/backup.yml`, daily 02:30 UTC | Runs, but only the "Backups not enabled" job (`BACKUPS_ENABLED` unset; run 48071620206) |
| Consistency | `pg_dump` on a snapshot exported by the script; per-table row counts taken in the same snapshot and written to a manifest (`scripts/db-backup.mjs`) | Verified in the drill (manifest matched after restore) |
| Read-only source role | `--require-readonly`: refuses any role that can write | Verified: superuser refused |
| Encryption | AES-256-GCM, key from `BACKUP_PASSPHRASE` via scrypt, before upload; `--require-encryption` | Verified: no passphrase → refused; wrong passphrase and tampered archive → refused |
| Upload and integrity | S3-compatible upload, downloaded again and SHA-256 compared before success (`db-backup-job.mjs`) | Verified against a local S3-compatible server |
| Retention | 35 daily + 12 monthly (`planRetention`, unit-tested) | Ran (0 objects to remove on a fresh bucket) |
| Bucket access, versioning / object lock | Required by [../backup-and-recovery.md](../backup-and-recovery.md): separate provider, write-only CI key, versioning or object lock | **Not configured**: no bucket exists |
| Restore | `scripts/db-restore.mjs`: explicit `--target-url`, refuses a non-empty target, checksum then GCM authentication, manifest comparison | Verified |
| Scheduled drill | `.github/workflows/restore-drill.yml`, quarterly | **Never run** (no `backups` environment) |
| Point-in-time recovery | Managed provider feature | **Not configured**: no database provider. PITR is **not** claimed |
| Alerting on failed/missing backups | `PayzenBackupFailed`, `PayzenBackupStale`, `PayzenBackupNeverReported` rules; heartbeat URL | Rules valid and unit-tested; no receiver and no heartbeat configured |

## Drill record

| Item | Value |
| --- | --- |
| Date | 2026-12-09, backup started 13:24:11 UTC |
| Environment | Windows 11 workstation; Docker containers `postgres:18-bookworm` (source on 127.0.0.1:5451, restore target on 127.0.0.1:5452) and SeaweedFS S3 gateway (127.0.0.1:8433); PostgreSQL 18.3 client tools; credentials generated for the drill and discarded |
| Code | branch `phase-7/security-audit-preparation` (backup scripts unchanged since `main` `9d813d6`) |
| Source data | migrations (13) + reference seed + synthetic load data: 300 users, 90,000 transactions, 30,000 notifications; database 76 MB; 36 tables, 124,267 rows |
| Backup | `node scripts/db-backup-job.mjs` as the read-only `payzen_backup` role: dump + encrypt 2.6 s, archive 12,053,863 bytes, stored as `payzen/daily/2026/12/…20261209T132412Z.dump.enc`, re-downloaded and SHA-256 verified, monthly copy kept; whole job 4 s |
| Download | `node scripts/db-backup-fetch.mjs --latest`: 0.55 s |
| Restore | `node scripts/db-restore.mjs --expect-manifest`: checksum ✓, decrypt/authenticate ✓, restored in 1.9 s (2.7 s with checks); 36 tables, 124,267 rows; **row counts equal the backup manifest for all 36 tables**; migration history 13 applied, 0 failed |
| Recovered data point | the snapshot taken at 2026-12-09T13:24:12Z (no writes happened after it on the source) |
| Application compatibility | `prisma migrate status` on the restored DB: up to date. API built from the branch, started against the restored DB: `/health/ready` database ok; a session token that existed before the backup authenticated (`GET /users/me` 200); that user's transaction history paged (100 of 300 rows, more available); `/networks` 200; no errors in the API log |
| Measured recovery time | ≈ 3.3 s from "download latest" to "restored and verified", plus about 5 s of API start-up |
| Failure paths | writable (superuser) role → refused; no passphrase → refused; wrong passphrase → "Decryption failed"; one flipped bit → "Checksum mismatch"; flipped bit with a recomputed checksum → "Decryption failed" (GCM), target left with 0 tables; non-empty target → refused |
| Secrets in output | the job log was searched for each generated credential: 0 matches |
| Failures | none |

## Objectives

| | Target ([../backup-and-recovery.md](../backup-and-recovery.md)) | Evidence |
| --- | --- | --- |
| RPO | ≤ 24 h from dumps; minutes once PITR exists | Not achievable today: backups are off and no PITR exists. The drill only proves the mechanism |
| RTO | hours (provision DB + restore + repoint) | Local restore of a 76 MB database took seconds. A hosted RTO depends on provisioning a database, network transfer and the platform's redeploy; it has **not** been measured |

## Remaining risks

1. **No backup is being taken**, because there is nothing to back up yet and no storage exists. Once a
   staging or production database exists, a day without `BACKUPS_ENABLED=true` is a day of
   unrecoverable data.
2. The drill used local storage and a small dataset. Network transfer, a hosted provider's restore
   path and realistic sizes are untested.
3. Bucket controls (separate provider, least-privilege keys, versioning or object lock, encryption at
   rest) are documented, not configured.
4. The passphrase has no hosted home yet; losing it makes every archive useless. It must be stored by
   two people offline (runbook step 3).
5. No alert reaches a person if backups stop.

## To close this item

1. Create the storage and the `backups` environment, set `BACKUPS_ENABLED=true`.
2. Run **Restore drill** on GitHub and add the run to the drill log in
   [../backup-and-recovery.md](../backup-and-recovery.md#drill-log).
3. Configure PITR on the production database and perform one PITR restore into a new database.
4. Connect the heartbeat and the `PayzenBackup*` alerts to a person.
