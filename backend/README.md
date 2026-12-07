# PAYZEN WALLET: Backend

NestJS 12 + TypeScript + PostgreSQL (Prisma 7) API for PAYZEN WALLET.

**Non-custodial by design.** The server never receives private keys, seed phrases or signing secrets. It prepares unsigned transactions, verifies what the user's wallet signed against what the user reviewed, broadcasts it, and reports status from chain data only.

> **Status:** testnet only. Mainnet is disabled by default (`ALLOW_MAINNET=false`) and must stay disabled until the security review and independent audit in [docs/production-readiness.md](../docs/production-readiness.md) are done.

Full documentation lives in [`../docs`](../docs/README.md).

## Requirements

- Node.js 22.12+ (developed on 24)
- PostgreSQL 14+ (developed on 18)
- No Redis needed (see [docs/architecture.md](../docs/architecture.md#background-jobs) for why and when to add it)

## Install

```bash
cd backend
npm install            # also runs `prisma generate`
cp .env.example .env   # then fill SESSION_SECRET and DATABASE_URL
```

npm 11 asks before running install scripts. The approved ones are listed in `package.json → allowScripts` (Prisma engines, SWC, argon2); `@scarf/scarf` (telemetry pulled in by swagger-ui) is denied.

### Local database

Either point `DATABASE_URL` / `TEST_DATABASE_URL` at any Postgres, or create an isolated local cluster with the installed PostgreSQL binaries:

```bash
npm run db:local -- init    # creates ./.pgdata on 127.0.0.1:5433, random password, payzen_dev + payzen_test, writes .env
npm run db:local -- start   # / stop / status
```

On Windows, start it from PowerShell (`Start-Process`) if a background shell keeps exiting: child processes of a killed shell can die with `0xC0000142`.

```bash
npm run db:migrate          # apply migrations (dev)
npm run db:seed             # networks + assets (idempotent)
```

## Run

```bash
npm run dev                 # watch mode, http://localhost:4000
npm run build && npm start  # production build
```

- Swagger UI: http://localhost:4000/api/docs (disabled when `NODE_ENV=production`)
- OpenAPI JSON: `npm run docs:openapi` → `../docs/openapi.json`
- Health: `GET /api/v1/health/live`, `GET /api/v1/health/ready`

### With the frontend

```bash
# backend/.env: CORS_ORIGINS=http://localhost:6969, COOKIE_SECURE=false (plain-http localhost), TRUST_PROXY=1
# frontend (.env.local in ../frontend):
NEXT_PUBLIC_PAYZEN_BACKEND=1
PAYZEN_API_ORIGIN=http://127.0.0.1:4000
```

Next proxies `/api/v1/*` to the API, so the session cookie is first-party and HttpOnly. In this mode the auth screens use the backend; wallet screens still show sample data (see [docs/frontend-integration.md](../docs/frontend-integration.md)).

## Test

```bash
npm test                # 302 tests: unit + integration (needs TEST_DATABASE_URL, migrated; TEST_REDIS_URL for the shared rate-limit tests)
npm run test:unit
npm run test:int
npm run check           # typecheck + lint + test + build
npm run check:live      # read-only RPC smoke check of every testnet (network access)
npm run audit:deps
npm run db:check-migrations   # migration safety gate (destructive SQL needs a reviewed marker)
npm run db:status             # applied vs pending migrations
npm run db:backup / db:restore   # see ../docs/operations.md#backups
```

Docker (API + migrate images) and Docker Compose for the whole stack: [docs/infrastructure.md](../docs/infrastructure.md).

Integration tests run the real Nest app against Postgres. Blockchain RPC is replaced by an in-memory JSON-RPC node behind viem's transport, so the production adapter code (encoding, signature recovery, fee maths, receipts) is what gets tested. Test wallets sign with throwaway keys that exist only inside the test process.

Migrate the test database once (and after schema changes):

```bash
DATABASE_URL=$TEST_DATABASE_URL npx prisma migrate deploy
```

## Deploy

See [docs/deployment.md](../docs/deployment.md). In short: build, `prisma migrate deploy`, `db:seed`, start `node dist/main.js` behind TLS with production env vars from a secret manager. A starting `Dockerfile` is included (untested: no Docker on the development machine).

## Layout

```
src/
  main.ts, bootstrap.ts, app.module.ts   entrypoint, HTTP hardening, module graph
  config/env.ts                          validated configuration
  common/                                errors, validation (zod), amounts, pagination, crypto, redaction
  infra/                                 Prisma, audit log, idempotency
  modules/
    auth/ users/ notifications/ security/   accounts, sessions, devices, Security Center, approvals
    chains/                              network registry + EVM (viem) / Solana (@solana/kit) adapters
    wallets/ transactions/ copilot/      wallet metadata, send pipeline + monitor, pre-sign analysis
    payments/ swaps/ portfolio/ market/  identity, requests, links, recurring, swaps/bridges, valuation, prices
    admin/ health/ mail/
prisma/   schema.prisma, migrations/, seed.ts
test/     unit/, integration/, helpers/ (fake EVM node, test app, test signer)
scripts/  local-postgres.mjs, export-openapi.ts, live-readonly-check.ts
```
