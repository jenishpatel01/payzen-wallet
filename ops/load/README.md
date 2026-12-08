# Load testing

k6 scripts for the PAYZEN API, a seeder for synthetic accounts, and a fake EVM RPC so load never
reaches public testnet providers. Results and targets: [docs/release/performance-baselines.md](../../docs/release/performance-baselines.md).

**Never run these against production or a shared staging database.** The seeder refuses any
database whose name doesn't end in `_load`, and every profile assumes synthetic accounts.

## What is measured

| Profile | Shape | Answers |
| --- | --- | --- |
| `baseline` | 10 users, 2 min | Reference latency with no contention |
| `ramp` | 0 → 120 users over 8 min | Where latency starts to bend |
| `spike` | 10 → 200 users in 15 s, 1 min held, then 3 min at 10 (`phase=recovery`) | Survives a burst; returns to baseline afterwards |
| `soak` | 40 users, 20 min | Memory growth, connection-pool exhaustion, drift |
| `login` | 1 → 20 sign-ins/s (argon2id, 64 MiB each) | CPU and memory cost of authentication |
| `mixed` | 20 users browsing while the `login` ramp runs | Whether a sign-in burst slows or breaks everything else |
| `refresh` | 2 balance refreshes/s (7 networks each, over the fake RPC) | RPC fan-out latency |

A "user" opens the app (session, wallets, unread count), reads the first page of history (30 % also
read page 2 by cursor), then notifications, with 3-7 s of think time per iteration. Each user is a
seeded account with a bearer session (the mobile client's path) behind its own client IP.

## Environment

The API runs from its production image with the limits of one planned instance (Render Starter:
0.5 CPU, 512 MB, [infrastructure.md](../../docs/infrastructure.md#hosting)); PostgreSQL gets 1 CPU and
1 GB (≈ a Basic-1gb managed database). These are approximations on a developer machine, not the hosted
platform: network latency between services is near zero here and disk and CPU differ.

```bash
docker network create pz-load                    # host access for seeding
docker network create --internal pz-load-int     # the API and k6: no route to the internet
docker run -d --name pz-load-pg --network pz-load --cpus=1 --memory=1g \
  -e POSTGRES_USER=payzen -e POSTGRES_PASSWORD=load-only-not-secret -e POSTGRES_DB=payzen_load \
  -p 127.0.0.1:5440:5432 postgres:18-bookworm
MSYS_NO_PATHCONV=1 docker run -d --name pz-load-rpc --network pz-load --cpus=0.5 \
  -v "$PWD/ops/load:/app:ro" node:24-alpine node /app/fake-rpc.mjs
docker network connect pz-load-int pz-load-pg && docker network connect pz-load-int pz-load-rpc

# schema, reference data, synthetic accounts (200 users × 300 transactions × 100 notifications)
cd backend
export DATABASE_URL=postgresql://payzen:load-only-not-secret@127.0.0.1:5440/payzen_load
npx prisma migrate deploy && npm run db:seed
LOAD_DATABASE_URL=$DATABASE_URL node --import @swc-node/register/esm-register scripts/load/seed.ts
cd ..

# the API image under test, one Starter-sized instance
docker build --target runtime -t payzen-api:load backend
docker run -d --name pz-load-api --network pz-load-int --cpus=0.5 --memory=512m --read-only --tmpfs /tmp \
  -e NODE_ENV=production -e APP_ENV=staging -e LOG_LEVEL=warn -e PORT=4000 \
  -e DATABASE_URL=postgresql://payzen:load-only-not-secret@pz-load-pg:5432/payzen_load \
  -e SESSION_SECRET=$(openssl rand -base64 48 | tr -d '\n') -e COOKIE_SECURE=true \
  -e APP_BASE_URL=https://load.invalid -e CORS_ORIGINS=https://load.invalid -e TRUST_PROXY=1 \
  -e EMAIL_PROVIDER=resend -e EMAIL_PROVIDER_KEY=re_load_test_unreachable -e ALLOW_MAINNET=false -e JOBS_ENABLED=true -e INDEXER_ENABLED=false \
  -e METRICS_TOKEN=$(openssl rand -hex 24) \
  $(for n in ETHEREUM_SEPOLIA:11155111 BASE_SEPOLIA:84532 ARBITRUM_SEPOLIA:421614 OPTIMISM_SEPOLIA:11155420 \
      POLYGON_AMOY:80002 BSC_TESTNET:97 AVALANCHE_FUJI:43113; do echo "-e RPC_URLS_${n%%:*}=http://pz-load-rpc:8545/${n##*:}"; done) \
  payzen-api:load

ops/load/run.sh baseline        # then ramp, spike, soak, login, refresh
```

`run.sh` writes `ops/load/.data/results/<profile>-<time>/` (k6 output, `summary.json`, container
stats every 5 s, `summary.md`). `.data/` is git-ignored: it holds session tokens for the synthetic users.

The API is only on the internal network, so nothing it does during a run (email, RPC, market data)
can leave the machine: production mode refuses the development mailer, and the dummy mail key could
never deliver anyway. Signing in from a seeded, trusted device sends no email.

## Reading the numbers

- Thresholds in `api.js` are the beta targets; a failed threshold fails the run but doesn't stop it.
- `X-Forwarded-For` is set per virtual user. The API trusts one proxy hop (`TRUST_PROXY=1`, as behind
  Render), so each user gets its own per-IP limit. Without it every request would share one IP and
  the test would measure the rate limiter (300 requests/min per IP).
- The fake RPC answers every call after 120–180 ms. Real providers vary far more and rate-limit;
  balance refresh numbers say nothing about a specific provider.
- Clean up: `docker rm -f pz-load-api pz-load-pg pz-load-rpc && docker network rm pz-load pz-load-int`.
