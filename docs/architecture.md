# Backend architecture

## Shape

A single NestJS service (modular monolith) in `backend/`, next to the Next.js frontend. One deployable, clear module boundaries, one PostgreSQL database. Splitting into services later is possible along the module lines below; nothing today needs it.

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js UI] -->|"fetch /api/v1 (same-origin)"| NX
    W[User's wallet / signer]:::wallet
  end
  NX[Next.js server<br/>rewrite proxy] --> API
  subgraph API[PAYZEN API · NestJS]
    G[Guards: throttle → session → CSRF → roles] --> M[Feature modules]
    M --> C[ChainsService]
    M --> P[(PostgreSQL)]
    J[Jobs: tx monitor, expiry,<br/>recurring, snapshots, bridges] --> C
    J --> P
  end
  C -->|JSON-RPC| EVM[(EVM RPC providers)]
  C -->|JSON-RPC| SOL[(Solana RPC)]
  M --> CG[(CoinGecko)]
  M --> LF[(LI.FI)]
  M --> EM[(Email provider)]
  UI -.unsigned tx.-> W
  W -.signed tx / hash.-> UI
  classDef wallet fill:#00C987,color:#101313
```

Keys live only in the user's wallet. The API sees unsigned transactions (which it builds), signed payloads (which it verifies before broadcasting) and public addresses.

## Modules

| Module | Responsibility | Talks to |
| --- | --- | --- |
| `infra` (global) | Validated config, Prisma, audit log, idempotency store | Postgres |
| `core` (global) | Sessions, passwords, one-time codes, notifications, security events | infra, mail |
| `auth` | Register, verify, login (+ new-device code), logout, refresh, reset/change password | core |
| `users` | Profile, `@username`, settings, deactivation | core |
| `chains` (global) | Network registry, transact/read gates, EVM + Solana adapters | RPC |
| `market` (global) | Price provider abstraction + cache with provenance | CoinGecko |
| `wallets` | Wallet metadata, accounts, ownership proof, tracked assets, balance refresh | chains |
| `copilot` | Pre-sign analysis (verified facts vs heuristics) | chains, wallets |
| `transactions` | prepare → submit → broadcast → monitor; history | chains, copilot, wallets, payments-core |
| `payments` | Identity resolution, requests, links, address book, recurring schedules | wallets, payments-core |
| `swaps` | Quotes, execution intents, bridge status polling | chains, copilot, wallets, LI.FI |
| `portfolio` | Valuation, allocation, snapshot history | market |
| `security` | Security Center, sessions/devices, approvals firewall, connected apps | chains, copilot, wallets |
| `notifications` | In-app notification API | core |
| `admin` | User status, audit log, system health (role-guarded) | everything read-only |
| `health` | Liveness/readiness | Postgres |

Rules that keep it modular:
- Controllers validate and delegate; services own logic; adapters own chain I/O.
- Business code depends on `ChainAdapter`, `MarketDataProvider`, `SwapProvider`, never on a vendor SDK directly. Swapping RPC vendors is a config change (`RPC_URLS_*`), swapping market/swap vendors is one new class.
- Cross-cutting services (sessions, notifications, security events) are global so feature modules don't import each other for them. There are no circular module imports.

## Request lifecycle

1. Helmet headers, cookie parsing, JSON-only body (64 KB max; non-JSON unsafe bodies → 415), CORS allow-list.
2. Request id (`X-Request-Id`, echoed), structured pino logs with redaction (no bodies, no cookies).
3. Global guards in order: **ThrottlerGuard** (300/min/IP default, tighter per auth route) → **SessionGuard** (opaque cookie → session row; routes are private unless `@Public()`) → **CsrfGuard** (Origin allow-list for unsafe methods; session-bound `X-CSRF-Token` on authenticated routes) → **RolesGuard**.
4. Zod validation per route (`z.strictObject`: unknown fields are rejected, so no field can carry a key or phrase).
5. Service logic; Postgres via Prisma; chain calls via adapters.
6. `EnvelopeInterceptor` → `{ data }` / `{ data, meta }`; `AllExceptionsFilter` → `{ error: { code, message, details?, requestId } }`. Internal errors never leak driver messages.

## Send pipeline (core flow)

```mermaid
sequenceDiagram
  participant UI
  participant API
  participant Chain as RPC
  participant Wallet as User wallet
  UI->>API: POST /transactions/prepare
  API->>Chain: balances, nonce, gas, fee history
  API->>API: Copilot analysis, intent (expires)
  API-->>UI: review + unsignedTransaction + analysis
  UI->>Wallet: sign (user approves)
  Wallet-->>UI: signed payload (or broadcast → hash)
  UI->>API: POST /transactions/submit (Idempotency-Key)
  API->>API: verify signer + fields == intent; consume intent atomically
  API->>Chain: sendRawTransaction
  API-->>UI: status "pending"
  loop every 10 s (monitor)
    API->>Chain: receipt / signature status / confirmations
  end
  API->>API: CONFIRMED only at required depth → notifications, payment-request PAID, incoming record
```

## Background jobs

In-process schedulers (Nest `SchedulerRegistry`), all off when `JOBS_ENABLED=false`:

| Job | Interval | Notes |
| --- | --- | --- |
| Transaction monitor | `TX_MONITOR_INTERVAL_MS` (10 s) | Claims batches with `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`; safe with several instances; rebroadcasts `SUBMITTED` payloads after RPC outages |
| Payment request expiry + recurring due executions | 60 s | Idempotent (`unique(rule_id, scheduled_for)`) |
| Portfolio snapshots | hourly | One row per user per UTC day (`unique`) |
| Portfolio value points | hourly | My Portfolio total per user in their display currency (`unique` per hour); hourly points older than 8 days are thinned to the 00:00 UTC one |
| Bridge status | 30 s | Only when a swap provider is configured |

Every job runs through `JobsService` ([`src/infra/jobs.service.ts`](../backend/src/infra/jobs.service.ts)): a run never throws (failures are logged with the job name and counted), overlapping runs of the same job are skipped, and per-job status (runs, failures, failure streak, last success, last error class) is exposed in `GET /admin/system` and as Prometheus metrics ([operations.md](operations.md#metrics)). Before Phase 4 the indexer ran as `setInterval(() => void tick())` without an outer catch, so a database error mid-tick was an unhandled rejection that terminated the process.

**Redis only for rate limits; no BullMQ yet:** every job is idempotent and coordinated through Postgres row locks or unique constraints, so jobs need no second dependency. Redis is optional and holds only shared rate-limit counters (`REDIS_URL`; [infrastructure.md](infrastructure.md#redis)). Add BullMQ when job volume needs retries with backoff and dead-letter queues. The job functions are already isolated service methods, so moving them onto BullMQ workers is mechanical.

## Graceful shutdown

On SIGTERM/SIGINT (`enableShutdownHooks()`), in this order:

1. Readiness answers 503 `draining` for `SHUTDOWN_DRAIN_MS` (5 s in production) so load balancers stop routing; liveness stays 200.
2. `JobsService` refuses new runs and waits (bounded) for in-flight ones.
3. The HTTP server stops accepting and finishes in-flight requests.
4. Prisma disconnects (`onApplicationShutdown`). Nest runs `onModuleDestroy` *before* closing the server, which is why the disconnect no longer lives there.
5. A `SHUTDOWN_TIMEOUT_MS` (25 s) backstop exits with code 1 if anything hangs.

Jobs are short and idempotent, so even a hard kill mid-batch is safe (claimed rows are re-checked after `RECHECK_SECONDS`; indexer leases expire).
