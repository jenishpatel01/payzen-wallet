# Phase reports

All work dated 2026-11-28. Nothing is committed to git yet.

## Phase 1: Architecture and audit
- **Implemented:** code-level frontend audit and feature inventory; architecture; database design; API contract; threat model.
- **Files:** `docs/audit.md`, `docs/architecture.md`, `docs/database.md`, `docs/api.md`, `docs/security.md`.
- **External facts verified:** Circle USDC addresses (testnet + mainnet) from Circle's official page; LI.FI `/v1/quote` + `/v1/status` and CoinGecko `/simple/price` parameters from their docs; Nest 12 is ESM-only; `nestjs-zod` doesn't support Nest 12 yet (so validation uses a small in-house zod pipe).
- **Blockers:** none.

## Phase 2: Foundation
- **Implemented:** NestJS 12 ESM project in `backend/`, strict TypeScript, validated env (refuses unsafe production config), Prisma 7 + `@prisma/adapter-pg`, pino logging with redaction, Swagger, helmet/CORS/body limits, error envelope, zod validation, pagination, idempotency store, audit log, health checks, Vitest.
- **Database:** isolated local cluster (`scripts/local-postgres.mjs`, port 5433) using the installed PostgreSQL 18. The existing system service and its password were not touched.
- **Dependencies:** `@nestjs/*` 12, `@nestjs/throttler` 6.8, `prisma`/`@prisma/client` 7.10.1, `pg`, `argon2`, `viem`, `@solana/kit` + program clients, `zod` 4, `helmet`, `cookie-parser`, `nestjs-pino`, `decimal.js`; dev: `vitest`, `unplugin-swc`, `supertest`, `@swc-node/register`, `typescript-eslint`.
- **Redis/BullMQ:** not added (no Redis on the machine, and not needed yet). Jobs coordinate through Postgres; see architecture.md.

## Phase 3: Core accounts
- **APIs:** `/auth/*` (11), `/users/me*` (6), `/security/sessions|devices|events*`.
- **Database:** users, profiles, settings, sessions, devices, auth_challenges, security_events, audit_logs.
- **Tests:** 18 auth integration tests; unit tests for the password policy and hashing.

## Phase 4: Wallet infrastructure
- **APIs:** `/wallets*` (10), `/networks*` (3), `/assets*` (2).
- **Database:** wallets, wallet_accounts, wallet_ownership_challenges, wallet_assets, blockchain_networks, supported_assets, asset_prices. Seed: 15 networks (7 testnets enabled, 7 mainnets disabled, Bitcoin planned), 12 USDC/native assets.
- **Tests:** wallet integration tests (validation, ownership proof, balances, soft delete); live read-only check on all 7 testnets passed.

## Phase 5: Transactions and payments
- **APIs:** `/transactions/*` (5), `/payments/*` (18), `/pay/:slug`, `/copilot/analyze`.
- **Database:** transaction_intents, transactions, transaction_events, payment_requests, payment_links, payment_recipients, recurring rules/executions, idempotency_keys.
- **Migrations:** `tx_intent_verified`, `payment_request_relations`.
- **Tests:** 27 transaction + 10 payment integration tests.
- **Fixed during testing:** viem caches `eth_blockNumber` (~4 s), which lagged confirmation counts; now read with `cacheTime: 0`.

## Phase 6: Financial features
- **APIs:** `/portfolio/*` (3), `/notifications/*` (4); market data adapter (CoinGecko).
- **Database:** portfolio_snapshots, notifications, asset_prices.
- **Honesty rules enforced:** no generated history, no P&L without cost basis, testnet assets valued as "no market value", stale and missing prices flagged.

## Phase 7: Advanced
- **APIs:** `/swaps/*` (4), `/security/approvals*` (4), `/security/apps*` (3), `/security/overview`, `/admin/*` (4).
- **Database:** swap_quotes, swap_orders, token_approvals, connected_applications.
- **Tests:** approval discovery → revoke transaction → confirmed → allowance zero → REVOKED; admin roles; LI.FI parsing and error classes (mocked HTTP).
- **Blockers:** LI.FI can't be live-verified on testnets; no threat-intelligence provider.

## Phase 8: Frontend integration
- **Implemented:** API client + types, Next rewrite proxy, auth screens + sign-out wired behind `NEXT_PUBLIC_PAYZEN_BACKEND`, new `/reset-password` screen, honest footer copy in backend mode, frontend tooling excludes `backend/`.
- **Files modified:** `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `.gitignore`, `src/components/auth/auth-screens.tsx`, `src/components/auth/auth-shell.tsx`, `src/components/app/app-shell.tsx`. **Created:** `src/lib/api/{client,auth,types}.ts`, `src/app/(auth)/reset-password/page.tsx`, `.env.example`.
- **Tests:** frontend `npm run check` ✓; browser E2E 15/15.
- **Not connected (by rule):** wallet screens, because there's no client signer yet.

## Phase 9: Testing and security
- **Results:** 100/100 backend tests, typecheck/lint/build clean, live read-only checks OK, `npm audit` reviewed (one accepted dev-tooling advisory).
- **Fixed during review:** `prisma/seed.ts` loaded `.env` on import, which put developer RPC URLs back into the test process; it now loads env only when run as a CLI. The CSRF token check was moved to authenticated routes only (public auth routes rely on the Origin check), so signing in again with a live session works.
- **Outstanding:** see [production-readiness.md](production-readiness.md).
