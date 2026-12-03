# Blockchain architecture (Phase 2)

Phase 2 adds BNB Smart Chain, Optimism, Avalanche C-Chain and TRON, on **testnets only**. This page records what existed before the work, what changed and why. For the send/receive flows see [blockchain.md](blockchain.md).

## 1. Audit of the existing chain layer (2026-12-02)

| Area | Found | Reuse / gap |
| --- | --- | --- |
| Adapter contract | `ChainAdapter` in `chains/chain.types.ts`: normalise address, balance, prepare transfer/call, verify signed, broadcast, status, health | Kept. TRON implements the same contract. Wallet-broadcast verification and tx-hash formats were hard-coded per family in `TransactionsService`; they move into the adapters |
| EVM adapter | viem, one `PublicClient` per network, `fallback()` across `RPC_URLS_<ID>`, EIP-1559 fees from `eth_feeHistory` with a legacy `eth_gasPrice` fallback, signer recovery | Chain-agnostic already; BNB testnet and OP Sepolia were seeded and mock-tested. Avalanche Fuji was missing from the viem chain map |
| Signed-tx verification (EVM) | Compared chainId, to, value, data; fee cap at most 2x reviewed; **nonce differences only noted**; gas limit not checked; tx type not checked | Gaps: a different nonce can replace another pending transaction; a raised gas limit raises the worst-case fee; an EIP-7702 transaction could delegate the account to a contract. All three are now rejected |
| Solana adapter | `@solana/kit`, exact message-byte comparison, per-endpoint failover | Unchanged |
| Network registry | Database rows seeded from `prisma/seed.ts`; gates in `ChainsService` (enabled, `IMPLEMENTED`, RPC configured, `ALLOW_MAINNET`) | No capability data (tx types, token standards, fee model), no record of what was live-verified. `IMPLEMENTED` meant "mock-tested" |
| RPC management | viem `fallback` (EVM), sequential failover (Solana), one timeout setting | No health tracking, circuit breaking, backoff, latency figures, chain-identity check, or cross-provider agreement for confirmations |
| Transaction lifecycle | prepare → client signs → verify → broadcast → monitor (`FOR UPDATE SKIP LOCKED`), idempotency keys, single-use intents | Reused as is for every new network |
| Incoming transfers | Only PAYZEN-to-PAYZEN transfers recorded (from the sender's confirmed transaction) | No indexer for external deposits |
| Token registry | `supported_assets`: per network, symbol unique per network, contract unique per network, `verified` flag | No on-chain validation, no custom tokens, no token-standard label, no TRC-20 |
| Schema | `ChainFamily` = EVM, SOLANA, BITCOIN; `AssetKind` = NATIVE, ERC20, SPL | TRON and TRC-20 need enum values |
| Tests | 108 backend tests: in-memory EVM JSON-RPC node, fake Solana RPC, web-signer contract test | Reused; TRON gets an in-memory node in the same style |
| OpenAPI | Generated from controllers (`npm run docs:openapi`) | Regenerated |

## 2. Changes (in dependency order)

1. **Network registry in code** (`chains/network-registry.ts`): the single source for every network's static facts and capabilities. The seed writes the database rows from it; `/networks` returns the capability fields. A `verification` record per network states what was checked live and when.
2. **Avalanche Fuji** (and Avalanche mainnet as planned/disabled) through the existing EVM adapter.
3. **Provider pool** (`chains/rpc/provider-pool.ts`): per-endpoint health, timeouts, retries with exponential backoff and jitter, circuit breakers, concurrency limits, latency tracking, endpoint identity pinning (EVM `eth_chainId`, TRON genesis block), and quorum reads. The EVM adapter uses it through a viem `custom` transport, so all viem logic is unchanged.
4. **Stricter EVM verification**: nonce must match, gas limit at most 1.5x reviewed, the transaction type must be legacy, EIP-2930 or EIP-1559 (EIP-4844 blob and EIP-7702 delegation transactions are refused), and the access list must be empty.
5. **Token registry**: token standard per network (ERC-20, BEP-20, TRC-20, SPL), on-chain metadata validation (decimals, symbol, contract code), custom tokens read from the chain (never from user input) and kept apart from verified assets.
6. **TRON adapter** (TronWeb 6 for address codec, protobuf encoding, decoding and signature recovery; HTTP through the provider pool). Transactions are **built locally** from a reference block, so a node can't substitute a different transaction. The signed transaction's `raw_data_hex` must equal the prepared bytes exactly, and the exact signed bytes are broadcast (`broadcasthex`).
7. **Incoming-transfer indexer**: database cursors per network and stream, confirmation depth, block-hash reorg checks, idempotent inserts, retries with backoff, bounded historical backfill.
8. **API/portfolio**: new families and kinds flow through existing endpoints; new fields are additive only.

## 3. Decisions

- **No mainnet.** New mainnet rows are seeded `PLANNED` and disabled; `ALLOW_MAINNET` stays `false`.
- **"Supported" needs evidence.** `integrationStatus: implemented` still means "built and covered by mocked tests". The new `verification` block says whether live reads and a live transaction were verified. Clients must label a network as supported only from `verification.liveTransaction`.
- **TRON accounts use the TRON key path** (`m/44'/195'/0'/0/0`) on the client. The web and mobile apps don't derive TRON accounts yet (design unchanged in this phase); the backend accepts TRON accounts from any non-custodial client.

## 4. Network support matrix (2026-12-03)

"Mock-tested" = covered by automated tests against an in-memory node. "Live read" = `npm run check:live` passed against the public testnet on the date shown (endpoint identity pin, head block, balance read, fee read, verified-token metadata). "Live transaction" = a real transaction prepared, signed, broadcast and confirmed through PAYZEN. **No network has a live transaction yet**, so none is labelled supported (`supportLevel: live_read_verified`).

| Network | Chain id / pin | Native | Token standard | Transfers | Incoming indexer | Mock-tested | Live read | Live transaction |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ethereum Sepolia | 11155111 | ETH | ERC-20 | native, token, contract call | logs + block scan | ✅ | ✅ 2026-12-03 | ❌ |
| Base Sepolia | 84532 | ETH | ERC-20 | native, token, contract call | logs + block scan | ✅ | ✅ 2026-12-03 | ❌ |
| Arbitrum Sepolia | 421614 | ETH | ERC-20 | native, token, contract call | logs + block scan | ✅ | ✅ 2026-12-03 | ❌ |
| OP Sepolia | 11155420 | ETH | ERC-20 | native, token, contract call | logs + block scan | ✅ | ✅ 2026-12-03 | ❌ |
| Polygon Amoy | 80002 | POL | ERC-20 | native, token, contract call | logs + block scan | ✅ | ✅ 2026-12-03 (2 providers, quorum) | ❌ |
| **BNB Smart Chain Testnet** | 97 | BNB | BEP-20 | native, token, contract call | logs + block scan | ✅ | ✅ 2026-12-03 (no verified token: Circle issues no USDC there) | ❌ |
| **Avalanche Fuji C-Chain** | 43113 | AVAX | ERC-20 | native, token, contract call | logs + block scan | ✅ | ✅ 2026-12-03 (Circle USDC metadata) | ❌ |
| **TRON Nile** | genesis `0000…6cd8690dc` | TRX | TRC-20 | TRX, TRC-20 | block + tx-info scan | ✅ | ✅ 2026-12-03 (unsigned TRX transfer built against the live node; Nile USDT metadata) | ❌ |
| Solana Devnet | genesis `EtWTRAB…` | SOL | SPL | SOL, SPL | per-address signatures | ✅ | ✅ 2026-12-03 | ❌ |
| All mainnets (incl. new Avalanche and TRON rows) | | | | | | | — | disabled, `ALLOW_MAINNET=false` |

## 5. What was built

| Change | Where | Tests |
| --- | --- | --- |
| Network registry with capabilities and evidence | `chains/network-registry.ts`, `/networks` (`capabilities`, `verification`, `supportLevel`) | `network-registry.test.ts` |
| Avalanche Fuji | registry + viem chain map | `evm-networks.test.ts` |
| Stricter EVM verification | `evm.adapter.ts` `verifySigned`, `compareEvmTx` | `web-signer-contract.test.ts` |
| Provider pool | `chains/rpc/provider-pool.ts`; EVM via viem `custom` transport, Solana and TRON directly | `provider-pool.test.ts`, `evm-networks.test.ts`, `tron-adapter.test.ts` |
| TRON adapter | `chains/tron.adapter.ts`, `chains/tron/tron-http.ts` | `tron-adapter.test.ts`, `integration/tron.test.ts` |
| Token registry | `chains/token-registry.service.ts`, `POST /networks/:id/tokens/inspect`, `POST /wallets/:id/assets/custom` | `integration/tokens.test.ts` |
| Incoming-transfer indexer | `indexer/indexer.service.ts`, adapters' `scanBlocks` / `scanAddress` | `integration/indexer.test.ts`, `solana-indexer.test.ts` |

## 6. Known limitations

- **No live transaction on any network.** It needs funded testnet wallets (faucets require a human). Until then every network stays at `live_read_verified`.
- **Clients don't derive TRON, BNB or Avalanche accounts in the UI yet.** The backend accepts them; the web and mobile designs were left unchanged in this phase. EVM accounts already work on BNB testnet and Fuji (same address).
- **Native transfers made by contracts** (internal transactions) are not indexed on EVM: that needs `debug_trace*`/`trace_*` APIs most public RPCs don't offer. Token transfers via logs are complete.
- **Indexer history:** the first scan covers `INDEXER_BACKFILL_BLOCKS` behind the head. An address added later is indexed from the cursor onward; older deposits show in its balance but not as history.
- **Solana symbols:** SPL symbols live in the Metaplex metadata program, which isn't read; custom SPL tokens show "UNKNOWN" until it is.
- **Quorum needs two providers.** With one `RPC_URLS_<ID>` endpoint, finality is not cross-checked; `/networks/:id/status` reports `quorumCapable: false`.
- **TRON fees** come from chain parameters and a simulation; dynamic energy penalties are included when the node reports `energy_penalty`. The fee limit adds a 30% margin.
