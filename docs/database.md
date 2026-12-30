# Database

PostgreSQL, Prisma 7 (driver adapter `@prisma/adapter-pg`). Schema: [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma). Migrations: `backend/prisma/migrations/` (3 so far: `init`, `tx_intent_verified`, `payment_request_relations`).

## Decisions

- **Snake_case tables and columns**, camelCase in code (`@@map`/`@map`).
- **UUID v4 keys**, except reference data with natural keys: `blockchain_networks.id` (`ethereum-sepolia`, `solana-devnet`…).
- **Money is never floating point.**
  - On-chain amounts are **base units** (wei, lamports, token atoms) in `NUMERIC(78,0)`; any uint256 fits. Code uses `bigint`.
  - Fiat values are `NUMERIC(38,18)`, computed with `decimal.js`, and always stored with `source` + `as_of`.
  - The API exchanges amounts as decimal **strings** (`{ base, formatted }`).
  - Provider JSON prices are parsed from their source text (`parseJsonExact`), so `3051.27` never passes through a binary float.
- **No key material anywhere.** There is no column for private keys, seed/recovery phrases or signing secrets. Request schemas are strict, so such fields are rejected before reaching a service.
- **Hashes, not secrets:** session tokens and device cookies are stored as SHA-256; one-time codes and reset tokens as HMAC-SHA256 keyed with `SESSION_SECRET`; passwords as Argon2id.
- **Soft delete only where history depends on it:** `users.deleted_at` (deactivation), `wallets.deleted_at` (transactions keep referencing the wallet). Everything else is hard-deleted or status-driven.
- **Idempotency and duplicate prevention in the database:** `transaction_intents` are consumed with a conditional update inside a DB transaction (one intent → at most one transaction, `transactions.intent_id UNIQUE`); `idempotency_keys UNIQUE(user, route, key)`; `payment_requests UNIQUE(requester, idempotency_key)`; `recurring_payment_executions UNIQUE(rule, scheduled_for)`; `portfolio_snapshots UNIQUE(user, currency, taken_at)`; `transactions UNIQUE(network, hash, user)`.

## ER diagram

```mermaid
erDiagram
  users ||--|| user_profiles : has
  users ||--|| user_settings : has
  users ||--o{ user_sessions : opens
  users ||--o{ connected_devices : uses
  connected_devices ||--o{ user_sessions : "signed in from"
  users ||--o{ auth_challenges : "codes/tokens"
  users ||--o{ wallets : owns
  wallets ||--o{ wallet_accounts : contains
  wallet_accounts ||--o{ wallet_assets : tracks
  supported_assets ||--o{ wallet_assets : "is"
  blockchain_networks ||--o{ supported_assets : lists
  wallet_accounts ||--o{ wallet_ownership_challenges : proves
  users ||--o{ transaction_intents : prepares
  wallet_accounts ||--o{ transaction_intents : from
  transaction_intents ||--o| transactions : "submitted as"
  users ||--o{ transactions : owns
  wallet_accounts ||--o{ transactions : from
  blockchain_networks ||--o{ transactions : on
  transactions ||--o{ transaction_events : logs
  users ||--o{ payment_requests : requests
  users ||--o{ payment_requests : "is asked to pay"
  payment_requests ||--o{ transactions : "paid by"
  blockchain_networks ||--o{ payment_requests : on
  supported_assets ||--o{ payment_requests : in
  users ||--o{ payment_links : publishes
  users ||--o{ payment_recipients : "address book"
  users ||--o{ recurring_payment_rules : schedules
  recurring_payment_rules ||--o{ recurring_payment_executions : "due runs"
  users ||--o{ swap_quotes : requests
  swap_quotes ||--o{ swap_orders : executes
  wallet_accounts ||--o{ token_approvals : grants
  users ||--o{ connected_applications : connects
  users ||--o{ notifications : receives
  users ||--o{ security_events : "security history"
  users ||--o{ audit_logs : "actor of"
  users ||--o{ idempotency_keys : uses
  users ||--o{ portfolio_snapshots : "daily value"
  users ||--o{ manual_holdings : tracks
  manual_holdings ||--o{ portfolio_entries : "append-only ledger"
  users ||--o{ portfolio_value_points : "hourly value"
  asset_prices }o..o{ supported_assets : "price_source_id"
```

## Tables (38)

| Group | Tables |
| --- | --- |
| Identity | `users`, `user_profiles`, `user_avatars`, `user_settings`, `user_sessions`, `connected_devices`, `auth_challenges` |
| Chains | `blockchain_networks`, `supported_assets`, `asset_prices` |
| Wallets | `wallets`, `wallet_accounts`, `wallet_ownership_challenges`, `wallet_assets` |
| Transactions | `transaction_intents`, `transactions`, `transaction_events` |
| Payments | `payment_recipients`, `payment_requests`, `payment_links`, `recurring_payment_rules`, `recurring_payment_executions` |
| Swaps | `swap_quotes`, `swap_orders` (one table for same-chain and cross-chain, `cross_chain` flag) |
| Security | `token_approvals`, `connected_applications`, `security_events`, `audit_logs` |
| Platform | `notifications`, `idempotency_keys`, `portfolio_snapshots`, `exchange_rates` |
| My Portfolio | `manual_holdings`, `portfolio_entries` (append-only: a trigger refuses any change except setting `superseded_by_id` or a void once, and refuses deletes unless the holding itself is being deleted), `portfolio_value_points` (`UNIQUE(user, currency, taken_at)`, hourly for a week then daily) |
| Assistant | `ai_conversations`, `ai_messages` (deleted `AI_HISTORY_DAYS` after the last message) |
| Indexer | `indexer_cursors` (per network stream; `lease_until`, failures, back-off), `chain_transfers` (one row per network/tx/event/recipient; `PENDING → CONFIRMED`, `REORGED`, `FAILED`) |

Phase 2 changes: `ChainFamily` gained `TRON`, `AssetKind` gained `TRC20`; `supported_assets` gained `verification_source`, `is_custom`, `added_by_user_id`, `onchain_checked_at`, `onchain_mismatch`, and **symbols are no longer unique per network** (a custom token may reuse "USDC"; the contract is the identity, and verified symbols are kept unique by the seed check).

Key indexes: `transactions(status, last_checked_at)` for the monitor, `transactions(user_id, submitted_at DESC)` for history, `notifications(user_id, read_at, created_at DESC)`, `security_events(user_id, created_at DESC)`, `audit_logs(action, created_at DESC)`, expiry indexes on `user_sessions`, `auth_challenges`, `idempotency_keys`.

## Retention

The `retention-cleanup` job ([`retention.service.ts`](../backend/src/modules/retention/retention.service.ts))
deletes expired **operational** rows: every `RETENTION_INTERVAL_MINUTES` (default 6 h, first run 60 s
after start), in batches of `RETENTION_BATCH_SIZE` (1000) up to `RETENTION_MAX_BATCHES` (50) per table
per run, each batch its own short transaction using `FOR UPDATE SKIP LOCKED` (several instances split
the work instead of blocking each other). Every predicate is served by an index (migration
`20261207132217_retention_indexes` added the missing ones). It is idempotent, logs one summary line
per run, counts deletions in `payzen_retention_deleted_rows_total{table}`, and runs under the job
supervisor (failure metrics and alerts like every job). `RETENTION_ENABLED=false` turns it off.

| Data | Keep | Then | Status |
| --- | --- | --- | --- |
| `auth_challenges` | until expiry + 7 days | delete | ✅ job |
| `user_sessions` | until `expires_at` + 30 days | delete | ✅ job |
| `idempotency_keys` | until expiry + 1 day | delete | ✅ job |
| `transaction_intents` | unconsumed, expired + 7 days, and no transaction references it | delete | ✅ job |
| `wallet_ownership_challenges` | until expiry + 7 days | delete | ✅ job |
| `swap_quotes` | expired + 7 days and no swap order references it | delete | ✅ job |
| `notifications` | 180 days | delete | ✅ job |
| `push_tokens` | disabled + 30 days | delete | ✅ job |
| `transactions`, `payment_requests`, swap orders | life of account + legal retention | kept pseudonymous on account erasure (notes removed) | **never deleted by the job** |
| `audit_logs` | 7 years (financial record-keeping; confirm with counsel) | archive to cold storage | **never deleted**; archiving not implemented |
| `security_events` | proposed 2 years | delete | **never deleted**: kept until the period is confirmed with counsel |
| Deactivated users | `ACCOUNT_ERASURE_GRACE_DAYS` (30) after `deleted_at` | scrub email/profile, keep pseudonymous financial records | ✅ `account-erasure` job (`account-erasure.service.ts`), sets `users.erased_at` |

Tested by `test/integration/retention.test.ts` on PostgreSQL: expired rows deleted in batches,
live and referenced rows kept, audit logs and security events untouched, a second run deletes
nothing, two concurrent runs split the work without errors.

**Account erasure** (`account-erasure` job, same schedule as the cleanup): once a deactivated
account is past the grace period, one transaction per account replaces the email with
`erased+<id>@invalid` (so the address can register again) and blanks the password hash, the phone
number and the profile. It deletes the profile picture, devices, sessions, push tokens, codes, two-step
verification, the address book, connected apps, notifications, idempotency records, portfolio snapshots,
manual holdings with their ledger, and portfolio value points. It removes the notes
on transactions and payment requests and the names of wallets, accounts, payment links and
recurring payments, and it switches off links and recurring payments. Wallet addresses and financial
records stay, with nothing personal pointing at them. Security events and audit logs stay until their
retention period is decided with counsel. Rows are claimed with `FOR UPDATE SKIP LOCKED`, and a
second run changes nothing. Tested by `test/integration/account-erasure.test.ts`; counted in
`payzen_accounts_erased_total`.

## Query plans and concurrency

Reviewed 2026-12-08 on a synthetic volume (200 users, 60,000 transactions, 20,000 notifications;
`backend/scripts/load/seed.ts`) in PostgreSQL 18 with 1 CPU and 1 GB. The statements are the ones
Prisma sends (captured with `log_statement`), run with `EXPLAIN (ANALYZE, BUFFERS)`.

| Query | Plan | Time |
| --- | --- | --- |
| History, first page (`user_id` ordered by `submitted_at`, 21 rows) | Index scan on `(user_id, submitted_at DESC)` | 0.09 ms |
| History, next page by cursor (`submitted_at < c OR (= c AND id < c.id)`) | Same index; near the top a filter over earlier rows, deep pages a BitmapOr of two index conditions | 0.07–0.15 ms |
| History filtered by status | BitmapAnd of the user and status indexes | 1.1 ms |
| Notifications page | Index on `(user_id, read_at, created_at DESC)` | 0.08 ms |
| Unread count | Index-only scan, same index | 0.05 ms |
| In-flight count (metrics) | Index-only scan on `(status, last_checked_at)` | 0.03 ms |
| **Monitor claim, before** (`status::text IN (…)`) | **Sequential scan of the whole table**, 60,000 rows read | **25.8 ms** |
| Monitor claim, after (enum compared to literals) | Index scan on `(status, last_checked_at)` | 0.035 ms |

- The monitor claim runs every `TX_MONITOR_INTERVAL_MS` (10 s) on every API instance, and its cost
  grew with the whole transaction history. Casting the enum to text hid the column from the index.
  The same cast in the `payzen_tx_monitor_lag_seconds` gauge was removed too. A plan test keeps it
  that way (`test/integration/db-integrity.test.ts`).
- **No index was added.** Every user-facing list is answered by an existing index in well under a
  millisecond at this volume. Keyset pagination with a `<=` bound was tried for the cursor pages
  (0.15 → 0.10 ms on page 13, identical rows); not worth the change.
- Volumes above this (millions of rows per table, or users with tens of thousands of transactions)
  have not been measured.

Concurrency and rollback, on the real database (`db-integrity.test.ts`): the same intent submitted
five times at once records and broadcasts one transaction (the others get `INTENT_CONSUMED`);
parallel retries with one `Idempotency-Key` record one transaction or one payment request (the
others replay the answer or get `IDEMPOTENCY_IN_PROGRESS`); when recording a submission fails, the
intent consumption rolls back with it and nothing is broadcast, and the error carries no database
details.

## Backups

- Managed Postgres with point-in-time recovery (WAL archiving), encrypted at rest. Window per plan: at least 7 days, 35 when the budget allows.
- Daily encrypted logical dump (`pg_dump -Fc`) to a separate account/region: dailies kept 35 days, one per month kept 12 months.
- Quarterly restore drill (`.github/workflows/restore-drill.yml`) into a throwaway database: exact row counts against the backup's snapshot, migration status, API readiness.
- `prisma migrate deploy` runs only forward migrations; destructive changes go through expand → migrate data → contract across releases.
- Tooling (Phase 4): `npm run db:backup` (verified, checksummed, AES-256-GCM-encrypted `pg_dump -Fc`), `npm run db:restore` (only into an empty database, single transaction, row-count comparison), `npm run db:check-migrations` (blocks unreviewed destructive SQL and edits to committed migrations). Scheduled encrypted backups to S3-compatible storage (`npm run db:backup:job`, `.github/workflows/backup.yml`), download (`npm run db:backup:fetch`) and the quarterly restore drill: [backup-and-recovery.md](backup-and-recovery.md).
- Foreign keys used by cascade deletes and per-user lists are indexed (migration `20261205133126_foreign_key_indexes`). Remaining unindexed foreign keys point at reference data that is never deleted (networks, assets, quotes).
- Migrations may use a direct URL (`DIRECT_DATABASE_URL`) while the app uses a pooled one; transaction-mode poolers break migration locks.
