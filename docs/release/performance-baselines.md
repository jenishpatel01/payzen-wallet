# Performance baselines

Lab measurements of the PAYZEN API, web app and mobile bundle, taken on 2026-12-08 on a developer
machine. They are **not** measurements of hosted infrastructure, which doesn't exist yet. Use them to
compare releases on the same setup and to see where the limits are. Don't quote them as production
capacity.

## API

### Method

- **Tooling:** k6 profiles in [`ops/load/api.js`](../../ops/load/api.js), run with
  [`ops/load/run.sh`](../../ops/load/run.sh). The script also samples container CPU and memory, and
  database connections, every 5 s. Setup and caveats are in
  [ops/load/README.md](../../ops/load/README.md).
- **API:** the production image (`NODE_ENV=production`, `APP_ENV=staging`) limited to **0.5 CPU and
  512 MB**, the size of one planned instance (Render Starter). Background jobs on, indexer off.
- **Database:** PostgreSQL 18 in a container limited to 1 CPU / 1 GB (about a Basic-1gb managed
  plan), seeded with 200 synthetic users × 300 transactions × 100 notifications.
- **Chain:** a fake JSON-RPC that answers after 120–180 ms. The balance numbers describe PAYZEN's own
  work plus that fixed latency, not any real provider.
- **Network:** everything runs on one Docker host on an internal network: near-zero latency between
  services, no TLS, no proxy. Hosted latency adds to every number.
- **Users:** each virtual user is its own seeded account, with a mobile bearer session and its own
  client IP, so per-IP limits apply per user as they would in reality. A user opens the app, reads
  history and notifications, then waits 3–7 s.
- Each profile ran on a freshly started API container. The two columns use the same setup. "This
  branch" is the backend change in
  [PR #16](https://github.com/jenishpatel01/payzen-wallet/pull/16) (bounded password hashing,
  parallel balance refresh).

### Results

| Profile | Shape | Before PR #16 | With PR #16 |
| --- | --- | --- | --- |
| `baseline` | 10 users, 2 min | 9.8 req/s, p95 **37 ms**, 0 errors | p95 39 ms, 0 errors |
| `ramp` | 0 → 120 users over 8 min | 56.4 req/s at the top; p95 556 ms, max 1.66 s; **0 errors**; API CPU at its 0.5 limit | not re-run (the change doesn't touch reads) |
| `spike` | 10 → 200 users in 15 s, held 1 min, then 10 | **0 errors**; p95 1.57 s during the spike, **14 ms** in the recovery phase | not re-run |
| `soak` | 40 users, 20 min | 47,544 requests, **0 errors**, p95 24 ms; API memory flat (204 MiB average, 230 MiB peak) | not re-run |
| `login` | 1 → 20 sign-ins/s | 253 signed in; **49.5 % failed** (60 s client timeout), median 31.8 s; 440 MiB; 212 database connection timeouts in the API log | **387 signed in**; the rest refused with `503 SERVER_BUSY` after at most 7.8 s; no timeouts; 300 MiB |
| `mixed` | 20 users browsing during the `login` ramp | sign-in median 58.6 s; read p99 up to 7.2 s; 21 database connection timeouts; 466 MiB | read p99 ≤ **1.16 s** (max 1.63 s); **0** database timeouts; 331 MiB |
| `refresh` | 2 balance refreshes/s, 7 networks each | median **2.20 s**, p99 2.55 s | median **365 ms**, p99 577 ms |

### What the numbers say

- **Reads are not the limit.** One 0.5-CPU instance served 120 active users at p95 under 0.6 s, took
  a 200-user spike without errors, and ran 20 minutes with flat memory.
- **Sign-in is the limit.** Each password check is argon2id at 64 MiB, and one 0.5-CPU instance
  completes about **2 per second**. Before PR #16 a burst above that slowed everything and broke
  database connections. With PR #16 the API checks at most 2 passwords at a time. A caller still
  waiting after 5 s is refused with `SERVER_BUSY` and a `Retry-After` header, and the rest of the API
  stays responsive.
- **Planning figure, not a guarantee:** for sign-in, about 2 per second per 0.5 CPU. Add instances,
  or CPU per instance with `PASSWORD_HASH_CONCURRENCY`, for more. Re-measure on staging before
  relying on it.
- **Not measured:** real RPC providers (their latency and rate limits dominate balance reads),
  hosted network latency, TLS, more than one API instance, Redis-backed rate limits under load, and
  transaction preparation and broadcast.

## Web

Lighthouse 13, mobile preset (Moto G Power, slow 4G, 4× CPU slowdown), median of 3 runs. Demo-mode
production builds on the same machine, measured with
[`frontend/scripts/perf/measure.mjs`](../../frontend/scripts/perf/measure.mjs). "After" is
[PR #18](https://github.com/jenishpatel01/payzen-wallet/pull/18).

| Route | Performance | Total blocking time (ms) | Layout shift (CLS) | JS (KB) |
| --- | --- | --- | --- | --- |
| `/` | 96 → 97 | 228 → 176 | 0 | 306 → 307 |
| `/login` | 100 | 32 → 30 | 0 | 243 |
| `/dashboard` | 90 → 94 | 318 → 277 | 0.108 → 0 | 440 → 445 |
| `/portfolio` | 90 → 96 | 310 → 234 | 0.108 → 0 | 417 → 420 |
| `/markets` | 89 → 97 | 329 → 202 | 0.108 → 0.006 | 412 → 281 |
| `/activity` | 94 → 100 | 86 → 89 | 0.15 → 0 | 290 |
| `/send` | 97 → 100 | 63 → 78 | 0.111 → 0 | 359 |

LCP is 1.07–1.22 s on every route, before and after. Most of the dashboard's remaining blocking time
is React hydrating a large client-side tree (about 1.8 s of script at 4× slowdown).

Accessibility (Lighthouse score), from
[PR #19](https://github.com/jenishpatel01/payzen-wallet/pull/19): `/` 90 → 97 and the other six
routes 95–96 → 100.

## Mobile

`npx expo export --platform android` (production, Hermes bytecode). "After" is
[PR #21](https://github.com/jenishpatel01/payzen-wallet/pull/21).

| | Before | After |
| --- | --- | --- |
| JavaScript bundle | 9.3 MB | 7.4 MB |
| Modules | 5,518 | 3,436 |

Not measured: cold start, frame rate and memory on a device. No device or emulator was available.

## Re-running

- API: `ops/load/run.sh <profile>` against a staging-sized environment, **never production**.
  Compare with the tables above. A change of more than about 20 % on the same machine deserves a
  look.
- Web: `node frontend/scripts/perf/measure.mjs --base <url> --runs 3`.
- Mobile: `npx expo export --platform android --output-dir <dir>` and compare the `.hbc` size.
