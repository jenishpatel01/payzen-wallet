# Testing

## Strategy

| Layer | Tooling | What is real | What is faked |
| --- | --- | --- | --- |
| Unit (`backend/test/unit`) | Vitest + SWC | Pure logic, providers' parsing, Solana adapter with real ed25519 keys | HTTP (`fetch`), Solana RPC object |
| Integration (`backend/test/integration`) | Vitest + supertest + `@nestjs/testing` | The whole Nest app (guards, pipes, filters, services, Prisma) on a **real PostgreSQL** test DB; production `EvmAdapter` | EVM JSON-RPC: an in-memory node (`test/helpers/fake-evm.ts`) behind viem's `custom` transport |
| Web unit (`src/**/__tests__`) | Vitest | Wallet vault crypto (WebCrypto), BIP-39/BIP-44 derivation, EVM signing, live DTO mapping, exact amounts | Nothing (pure logic) |
| Web ↔ backend signing contract (`backend/test/unit/web-signer-contract.test.ts`) | Vitest | Production `EvmAdapter.verifySigned` against signatures made exactly like the web signer | No RPC needed |
| Browser E2E (`e2e/live-wallet.e2e.mjs`) | Playwright (system Chrome) | Web app (dev or production build, backend mode) → proxy → API → Postgres; real vault, real signatures | Email delivery (codes read from the dev email log); no funded wallet, so no broadcast |
| Live read-only | `npm run check:live` | Public testnet RPCs | Nothing; reads only, never signs or broadcasts |

Test wallets sign with keys generated inside the test process (`test/helpers/wallet.ts`). The backend under test never receives them, the same as production.

Each integration test truncates and re-seeds the test DB, and clears the local throttle store, so tests are independent. `test/setup-env.ts` forces `NODE_ENV=test`, the test DB, jobs off, the log mailer, and fake RPC URLs. It removes any developer RPC URLs so tests can never reach a real network.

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

## Results (2026-12-07, infrastructure completion)

| Suite | Result |
| --- | --- |
| Backend typecheck, lint | ✅ |
| Backend tests with `TEST_REDIS_URL` set | ✅ 302 passed (27 files), none skipped |
| Migration gate; empty database → `migrate deploy` → drift check → seed twice | ✅ 0 blocking, 6 warnings (index builds without `CONCURRENTLY`) |
| Web typecheck, lint, tests, build | ✅ 19 tests; lint 0 errors, 1 existing warning |
| Mobile typecheck, lint, tests | ✅ 40 tests |
| `promtool test rules` (alerts), `promtool check config`, `amtool check-config` | ✅ |
| actionlint, gitleaks (full history) | ✅ 0 findings |

New tests: `test/integration/rate-limit.test.ts` (two app instances sharing one Redis: auth limit and
per-account limit hold across instances; Redis unreachable → local fallback, readiness `redis: down`,
fallback metric; skipped when `TEST_REDIS_URL` is unset, set in CI), `test/integration/retention.test.ts`,
`test/unit/backup-storage.test.ts` (key layout, retention plan, retry rules), `test/unit/error-reporting.test.ts`
(Sentry event scrubbing), `test/unit/logging.test.ts` (log shape, correlation id, redaction), and new
cases in `test/unit/core.test.ts` (error serialization and URL scrubbing). Alert rules have their own
tests in `ops/monitoring/tests/alerts.test.yml`.

Integration tests that need Redis: `TEST_REDIS_URL=redis://127.0.0.1:6379 npm test` (any local Redis,
e.g. `docker run -d -p 127.0.0.1:6379:6379 redis:8-alpine`).

## Results (2026-12-05, infrastructure and deployment)

All on the development machine (Windows 11, Node 24.22, PostgreSQL 18.3).

| Suite | Result |
| --- | --- |
| Backend typecheck, lint | ✅ |
| Backend tests (unit + integration on Postgres) | ✅ 281 passed (22 files): 267 existing + 14 new |
| Web typecheck, lint, tests, production build, standalone build | ✅ 19 tests; lint 0 errors, 1 existing warning |
| Mobile typecheck, lint, tests | ✅ 40 tests |

New tests: `test/unit/infra.test.ts` (deployment config rules; empty env values are unset; job runner never throws, records failures without messages, skips overlaps, drains on shutdown, exports metrics) and `test/integration/observability.test.ts` (metrics require the token and don't exist without one; route-pattern labels; no secrets in output; readiness fails on a failed migration and while draining; `app.close()` waits for an in-flight job before the pool closes).

Infrastructure checks run by hand: clean-context install/build/prune and a production-mode run of the pruned API; the standalone web server proxying to it; migration gate and drift-check positive and negative cases; encrypted backup → restore drill with tamper, wrong-passphrase and non-empty-target refusals. Details: [infrastructure.md](infrastructure.md#what-was-verified). Not run here: Docker builds, Compose and the GitHub workflows (CI runs them).

## Results (2026-12-03, Phase 2 multi-chain infrastructure)

```
backend: npm run check            typecheck ✓  lint ✓  build ✓
 Test Files  16 passed (16)
      Tests  223 passed (223)      (108 before Phase 2)
migrations: 6 applied to an empty database; schema diff: none
npm run check:live (read-only):   9/9 testnets OK, including Avalanche Fuji and TRON Nile
```

New in Phase 2 (all MOCKED unless stated): `network-registry` (registry, mainnet gating, support levels, token seed), `provider-pool` (failover, timeouts, circuit breaker, identity mismatch, concurrency, quorum), `evm-networks` (full lifecycle on BNB testnet, OP Sepolia, Avalanche Fuji; failover; chain-id pin; receipt disagreement), `web-signer-contract` (nonce, gas, worst-case fee, access list, EIP-7702), `tron-adapter` and `integration/tron` (addresses, fees, verify, broadcast, finality, expiry, rejections, ownership, API), `integration/tokens`, `integration/indexer` (detection, depth, reorg, idempotency, back-off, leases), `solana-indexer`.

The in-memory TRON node (`test/helpers/fake-tron.ts`) decodes and signature-checks broadcasts with TronWeb. Live evidence is separate: TronWeb's local encoding was compared byte-for-byte with a live Nile node, and `check:live` builds (never signs) a TRX transfer against Nile.

## Results (2026-12-02, Phase 1 web wallet integration)

```
backend: npm test
 Test Files  8 passed (8)
      Tests  108 passed (108)      (100 existing + 8 web-signer contract)
backend: typecheck ✓  lint ✓

web: npm test (vitest)            19 passed (wallet vault + signing 9, live mapping 6, amounts 4)
web: typecheck ✓  lint ✓  next build ✓ (demo and backend mode, 96 pages)
browser E2E (live wallet, backend mode): 23/23 checks passed on the dev server
                                          23/23 on the production build with CSP (no CSP violations)

Previous auth-only browser E2E: 15/15 checks passed (2026-11-28)
live read-only: ethereum-sepolia, base-sepolia, arbitrum-sepolia, optimism-sepolia, polygon-amoy, bsc-testnet, solana-devnet: all OK (chainId verified)
```

Files: `unit/core.test.ts` (amounts, config, redaction, password, helpers), `unit/providers.test.ts` (Solana adapter, LI.FI, CoinGecko, payment URIs), `integration/auth.test.ts` (18), `integration/transactions.test.ts` (27), `integration/payments.test.ts` (10), `integration/wallets-security.test.ts` (11), `integration/health.test.ts` (4).

### Running the web tests

```bash
cd frontend
npm test                                  # web unit tests
# live E2E: backend running (npm run dev in backend/, EMAIL_PROVIDER=log) and the web app in backend mode
NEXT_PUBLIC_PAYZEN_BACKEND=1 PAYZEN_API_ORIGIN=http://127.0.0.1:4000 npx next dev -p 6969
PLAYWRIGHT_FROM=<package.json with playwright-core> node e2e/live-wallet.e2e.mjs --backend-log <backend stdout log> [--base http://localhost:6969]
```

The E2E test creates a fresh account each run. To run it against another origin (e.g. a production build on :6971), add that origin to the backend's `CORS_ORIGINS`; the backend refuses unknown origins by design.

### Browser E2E in CI

The `e2e` job in [ci.yml](../.github/workflows/ci.yml) runs the same script on every pull request
against a **production** web build (so the CSP checks run), the API built from the same commit, and an
empty PostgreSQL. Chain reads go to [`e2e/chain-stub.mjs`](../frontend/e2e/chain-stub.mjs), a local
JSON-RPC where the test wallet is empty and `eth_sendRawTransaction` is refused: nothing in CI reaches a
real network, and nothing can look broadcast or confirmed. Locally, the backend can use real public
testnet RPCs instead. On failure the job uploads screenshots, except the one showing the recovery
phrase.

What it checks, besides the happy path (sign-up, wallet creation, receive, payment request, ownership
proof, two-step verification, settings):

| Negative or recovery case | Expected |
| --- | --- |
| Protected page while signed out | Redirect to sign-in with `next=` |
| Weak wallet password | "Encrypt and finish" stays disabled |
| Recovery phrase | Never in an API request body or localStorage; the vault holds AES-GCM ciphertext only |
| Amount above the real balance | Form flags it; review stays disabled; backend refuses to prepare (`INSUFFICIENT_*`) |
| Malformed recipient address | Form error and review disabled; backend `INVALID_ADDRESS` |
| Unknown network, mainnet, zero amount, someone else's account | Backend 4xx with a stable code; no stack trace or database text in the body |
| Request without the CSRF token | 403 `CSRF_FAILED` |
| Two parallel requests with one `Idempotency-Key` | One payment request created |
| Wrong wallet password | Nothing is signed |
| Approval scan where a network can't be reached | Reported as unchecked, never as "nothing found" |
| Injected inline event handler | Blocked by the CSP |
| New device | Sign-in needs the authenticator code; the browser reports the keys aren't there; restoring the phrase re-attaches the same wallet (no duplicate) with an encrypted vault bound to its address |
| Session cleared | Next navigation goes back to sign-in |
| Wrong account password | Error shown, no session cookie issued |

## Live testnet transfers (2026-12-08)

One native-coin transfer per network family, each prepared, signed, broadcast and confirmed through
the PAYZEN API. Setup: the API from `main` on a developer machine, one public RPC endpoint per
network, and a throwaway wallet funded from the public faucets. A script played the phone's part with
the mobile app's own derivation, intent check and signing code.

| Network | Sent | Fee | Balance before → after | Transaction |
| --- | --- | --- | --- | --- |
| Solana Devnet | 0.01 SOL | 0.000005 SOL | 5 → 4.989995 | [explorer](https://explorer.solana.com/tx/3v6F6iMvZ91cNbXi7bvFfRRaUZu6KHhskrVLKRJxQgncAih742z9iMMqtTG2UR1HFtDMs7xk6cZN7KdTEQUn14WT?cluster=devnet) |
| Ethereum Sepolia | 0.001 ETH | 0.000000019113720384 ETH | 0.05 → 0.048999980886279616 | [explorer](https://sepolia.etherscan.io/tx/0x6ead37559b752e336132c382ad2bac2c5089bab10124425a1ac7f4136c7e49b2) |
| TRON Nile | 1 TRX | 0 TRX | 1000 → 999 | [explorer](https://nile.tronscan.org/#/transaction/06bf4a31762ee9a2a533c4c8843cf4c515a760d8ad15fb2ed2bb382ea13a38f2) |

Each was also checked directly against the network's RPC, and each balance after PAYZEN's refresh
equals the balance before, less the amount and the fee.

Not shown by this: sending from the web or mobile **screens**, token (ERC-20, TRC-20, SPL) transfers,
the other six testnets, a failed or dropped transaction on a live network, or a hosted environment.

## Not covered yet

- Live transactions beyond [the three native transfers above](#live-testnet-transfers-2026-12-08): tokens, the other six testnets, sending from the app screens. The network registry's labels have not been changed.
- The indexer against live testnets over a sustained period, and a real reorganisation (only simulated).

- A real testnet broadcast (needs a funded wallet; faucets require a human). The full prepare → sign → submit path is unit- and contract-tested and the backend refuses unfunded transfers live, but no transaction has been confirmed on-chain from the web wallet.
- LI.FI / CoinGecko / Resend against the live services (need keys; LI.FI needs mainnet).
- Swap execute and bridge polling integration tests (provider fakes would be straightforward to add).
- Load and performance tests: the monitor batch size (25) and intervals were chosen conservatively, not measured.
- Mutation testing and coverage thresholds in CI.
