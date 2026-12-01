# Testing

## Strategy

| Layer | Tooling | What is real | What is faked |
| --- | --- | --- | --- |
| Unit (`backend/test/unit`) | Vitest + SWC | Pure logic, providers' parsing, Solana adapter with real ed25519 keys | HTTP (`fetch`), Solana RPC object |
| Integration (`backend/test/integration`) | Vitest + supertest + `@nestjs/testing` | The whole Nest app (guards, pipes, filters, services, Prisma) on a **real PostgreSQL** test DB; production `EvmAdapter` | EVM JSON-RPC: an in-memory node (`test/helpers/fake-evm.ts`) behind viem's `custom` transport |
| Browser E2E (manual script) | Playwright (system Chrome) | Next production build in backend mode → proxy → API → Postgres | Email delivery (codes read from the dev email log) |
| Live read-only | `npm run check:live` | Public testnet RPCs | Nothing; reads only, never signs or broadcasts |

Test wallets sign with keys generated inside the test process (`test/helpers/wallet.ts`). The backend under test never receives them, the same as production.

Each integration test truncates and re-seeds the test DB, and clears the in-memory throttle store, so tests are independent. `test/setup-env.ts` forces `NODE_ENV=test`, the test DB, jobs off, the log mailer, and fake RPC URLs. It removes any developer RPC URLs so tests can never reach a real network.

## Coverage of the required failure conditions

| Condition | Test |
| --- | --- |
| Invalid wallet address | `transactions › rejects invalid address`, `… Solana address on an EVM network`, `wallets › validates, canonicalises…` |
| Unsupported network | `rejects unknown network`, `planned (disabled) mainnet`, `bitcoin`, `blocks mainnet when ALLOW_MAINNET is off` |
| Insufficient balance | `rejects insufficient balance`, `checks that the balance covers amount + maximum fee` |
| Expired quote / intent | `rejects garbage and expired intents` (intent); quote expiry enforced in `SwapsService.execute` (not integration-tested: needs a provider) |
| Failed transaction | `marks reverted transactions failed from the receipt`, `records network rejections as failed…` |
| Duplicate payment request | `creates a request … de-duplicates by Idempotency-Key` |
| Duplicate submission / idempotency | `is idempotent…`, `one intent can be submitted once` |
| Unauthorized access | `doesn't let another user prepare…`, `keeps transactions private…`, payment request 404/403, wallet 404, admin 403 |
| Expired session | `expired sessions are refused`, `logout revokes the session server-side` |
| Invalid authentication | wrong password / unknown email parity, lockout, CSRF, Origin, code attempts |
| RPC provider unavailable | `reports an unavailable RPC provider as 503…`, `keeps the signed payload when the RPC is down and rebroadcasts later`, per-network refresh errors, Solana outage |
| Database connection failure | `health › database outage` (readiness 503, no driver details leaked) |
| Tampered signed transaction | `rejects a signed transaction that differs…`, `… signed by a different key`, Solana message mismatch |

## Results (2026-11-28)

```
backend: npm test
 Test Files  7 passed (7)
      Tests  100 passed (100)

backend: typecheck ✓  lint ✓  build ✓
frontend: npm run check (typecheck + lint + next build) ✓
browser E2E (auth, backend mode): 15/15 checks passed
live read-only: ethereum-sepolia, base-sepolia, arbitrum-sepolia, optimism-sepolia, polygon-amoy, bsc-testnet, solana-devnet: all OK (chainId verified)
```

Files: `unit/core.test.ts` (amounts, config, redaction, password, helpers), `unit/providers.test.ts` (Solana adapter, LI.FI, CoinGecko, payment URIs), `integration/auth.test.ts` (18), `integration/transactions.test.ts` (27), `integration/payments.test.ts` (10), `integration/wallets-security.test.ts` (11), `integration/health.test.ts` (4).

## Not covered yet

- A real testnet broadcast (needs a funded wallet).
- LI.FI / CoinGecko / Resend against the live services (need keys; LI.FI needs mainnet).
- Swap execute and bridge polling integration tests (provider fakes would be straightforward to add).
- Load and performance tests: the monitor batch size (25) and intervals were chosen conservatively, not measured.
- Mutation testing and coverage thresholds in CI.
