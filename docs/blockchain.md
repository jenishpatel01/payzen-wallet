# Wallets and blockchain integration

## Custody model

PAYZEN is **non-custodial**. Wallet creation, key storage and signing happen on the user's side: an embedded wallet in the app, a hardware wallet, or an external wallet via WalletConnect/injected providers. The backend stores **public addresses and labels** only.

- No endpoint accepts private keys, seed phrases or signing secrets. Request schemas are strict, and a stray field like `privateKey` or `mnemonic` is rejected with 422 (covered by tests).
- Associating an address does **not** prove control of it. `ownershipVerified` turns true only after the user signs a server-issued challenge (EIP-191 `personal_sign` for EVM, ed25519 `signMessage` for Solana). The challenge text states it authorises nothing, and it is single-use with a 10-minute expiry.
- Removing a wallet is a soft delete: "Removed from PAYZEN only. Your funds stay on-chain."
- Custodial features are **out of scope**. Proposing any would first need a separate custody architecture (HSM/MPC key management), a legal and licensing review, a threat model and an independent audit.

Wallet kinds: `SELF_CUSTODY_CREATED`, `SELF_CUSTODY_IMPORTED`, `EXTERNAL`, `HARDWARE`, `WATCH_ONLY` (cannot send). Each wallet can hold several accounts (EVM, Solana); multiple wallets per user. Adding an account automatically tracks the native asset of every enabled network in its family.

## Provider abstraction

```
ChainsService ── network registry (code: network-registry.ts → DB rows) + gates (enabled, IMPLEMENTED, RPC configured, ALLOW_MAINNET)
   ├── EvmAdapter    (viem)                    ┐
   ├── SolanaAdapter (@solana/kit + programs)  ├── ProviderPool per network: health ordering, timeouts, backoff,
   └── TronAdapter   (TronWeb 6 + full-node    │   circuit breakers, identity pin, concurrency limit, quorum reads
                      HTTP)                    ┘
TokenRegistryService ── verified tokens (seed) + custom tokens (read on-chain) + on-chain validation
IndexerService       ── incoming transfers: cursors, confirmation depth, reorg handling
```

See [blockchain-architecture.md](blockchain-architecture.md) for the Phase 2 design and the network support matrix.

`ChainAdapter` methods: `normaliseAddress`, `normaliseTxHash`, `getBalance`, `prepareTransfer`, `prepareCall` (EVM), `verifySigned`, `matchesIntentOnChain` (wallet-broadcast mode), `broadcast`, `getStatus`, `health`, and optionally `isContract`, `readTokenMetadata` and the indexer scanners. Transport failures anywhere in viem's error cause chain become `RpcUnavailableError` → API `503 RPC_UNAVAILABLE` ("Nothing was sent"). RPC URLs and keys come only from env (`RPC_URLS_<ID>`, comma-separated failover); none are hard-coded.

### Library choices
| Need | Library | Why |
| --- | --- | --- |
| EVM | `viem` 2.58 | Maintained, typed, tree-shakeable; the same library wagmi uses on the client |
| TRON | `tronweb` 6.5 (TRON DAO) | Address codec, protobuf encoding/decoding, transaction ids, signature recovery, TIP-191 messages. Network calls go through our provider pool, not TronWeb's HTTP client |
| Solana | `@solana/kit` 8.6 + `@solana-program/system` 0.16 + `@solana-program/token` 0.18 | Anza's maintained successor to web3.js 1.x; official program clients |
| Crypto | Node `crypto`, `argon2`, viem/kit signature verification | No home-made primitives |

## Network status (honest)

| Network | Status | Evidence |
| --- | --- | --- |
| Ethereum Sepolia, Base Sepolia, Arbitrum Sepolia, OP Sepolia, Polygon Amoy, BNB Testnet, **Avalanche Fuji** (EVM) | **Implemented (testnet)**, `live_read_verified` | Lifecycle tests against an in-memory JSON-RPC node through the provider pool; **live read-only check passed 2026-12-03** (chain-id pin, head, balance, `eth_feeHistory`, verified-token metadata) |
| **TRON Nile** | **Implemented (testnet)**, `live_read_verified` | Adapter and API tests against an in-memory full node with real TronWeb signing; encoding matched a live Nile node byte-for-byte; live check passed 2026-12-03 (genesis pin, head, balance, unsigned transfer built from a live reference block, USDT metadata) |
| Solana Devnet | **Implemented (testnet)**, `live_read_verified` | Unit tests with real ed25519 signing against a fake RPC; live check passed 2026-12-03 (genesis pin) |
| Broadcasting a real testnet transaction | **Verified for a native transfer on Ethereum Sepolia, TRON Nile and Solana Devnet** (2026-12-08); not on the other networks, and no token transfers | Hashes and method in [testing.md](testing.md#live-testnet-transfers-2026-12-08). The registry's network labels are unchanged |
| Ethereum, Base, Arbitrum One, OP Mainnet, Polygon PoS, BNB Chain, Avalanche C-Chain, TRON, Solana mainnet | **Planned**, seeded disabled | Same adapters, no mainnet testing, no audit; blocked by `ALLOW_MAINNET=false` |
| Bitcoin | **Planned**, no adapter | The frontend shows it; the backend returns `UNSUPPORTED_NETWORK` |
| WalletConnect | **Client-side concern** | The backend records connected apps reported by the client (`/security/apps`); `WALLETCONNECT_PROJECT_ID` belongs in the frontend once wagmi is added |

Run `npm run check:live` in `backend/` to repeat the live read-only check.

## Send flow

1. **Validate**: network transactable, account belongs to the user and matches the family, asset supported on the network, recipient address valid (or `@username` resolved), amount a positive decimal with ≤ asset decimals.
2. **Balances**: live asset balance and native balance; `INSUFFICIENT_BALANCE` before anything else.
3. **Build**: EVM: nonce (`pending`), `estimateGas` (+20% for contract calls), fees from `eth_feeHistory` (10 blocks, p10/p50/p90 tips; max fee = 2× base + tip), or `eth_gasPrice` on legacy chains. Solana: v0 message with the latest blockhash; SPL transfers derive ATAs and add `createAssociatedTokenIdempotent` plus explicit rent when the recipient has no token account; fee from `getFeeForMessage`.
4. **Fee coverage**: native balance ≥ amount (if native) + **maximum** fee, else `INSUFFICIENT_FEE_BALANCE`.
5. **Copilot analysis** attached to the review.
6. **Intent** stored (EVM 10 min, Solana 60 s, because of blockhash expiry) and returned with the unsigned transaction.
7. **Sign** in the user's wallet (client).
8. **Submit** either:
   - `signedTransaction`: EVM recovers the signer (must equal the account) and compares chainId, to, value and data with the intent (fee cap at most 2× the reviewed one; nonce changes noted). Solana requires the signed **message bytes to equal the prepared message exactly** and verifies the fee payer's ed25519 signature.
   - `txHash` (wallets that broadcast themselves, e.g. MetaMask, WalletConnect): the transaction is read back from chain and compared with the intent. If it isn't visible yet, it's stored with `intentVerified: null` and verified by the monitor. A mismatch raises a HIGH security event and a notification.
9. **Broadcast** (`sendRawTransaction` / `sendTransaction`). Node rejections become `FAILED` with a plain-language reason ("No funds were sent"). RPC outages leave the payload `SUBMITTED` for automatic rebroadcast.
10. **Track**: the monitor reads receipts and signature statuses. `CONFIRMED` only when confirmations ≥ the network's `required_confirmations` (Sepolia 3, Amoy 5, Solana = finalized); reverted → `FAILED` (fee spent, nothing transferred); not seen for 30 min, nonce replaced, or blockhash expired → `DROPPED`.
    A broadcast the network refuses is `FAILED` only if the network doesn't already know the transaction: a retried broadcast (the first attempt's answer was lost) is refused with "nonce too low" once the first attempt is mined, and is then recorded as accepted. If the check can't reach the network the transaction stays `SUBMITTED`. Status changes are compare-and-set on the row, so two monitors (two API instances) apply a confirmation, its events and its notification once ([transactions tests](../backend/test/integration/transactions.test.ts)).
    EVM "nonce replaced" is only declared when the transaction that used the nonce is at the required depth **and** every configured provider reports no receipt for ours; until then the transaction stays `PENDING` and the 30-minute rule does not apply. A lagging or load-balanced provider can miss a receipt the network already has, and `DROPPED` tells the user no funds left their wallet ([evm-networks tests](../backend/test/unit/evm-networks.test.ts)). Known limit: a transaction dropped by the 30-minute rule while its nonce is unused could still be mined later if some node kept it; the monitor does not re-check `DROPPED` transactions. The next transfer from the account reuses that nonce, so at most one of the two can be mined.
11. **Events + history**: every step writes `transaction_events`; notifications at submit, confirm and fail.

### TRON specifics

- **Build:** locally from the latest block (`ref_block_bytes`/`ref_block_hash`), expiration = block time + 10 minutes (the intent lifetime). TRX uses `TransferContract`; TRC-20 uses `TriggerSmartContract` calling `transfer(address,uint256)` with `fee_limit` = simulated energy × energy price × 1.3. The encoded bytes are decoded again and compared with the request before they are returned.
- **Fees:** bandwidth bytes × `getTransactionFee`, energy (from `triggerconstantcontract`) × `getEnergyFee`, after the account's free and staked resources; sending TRX to a never-used address adds the account-activation fee as an explicit extra. TRON has no fee priority: every speed is the same.
- **Sign:** the client signs `txID` (sha256 of `raw_data_hex`), e.g. TronLink `signTransaction`. Submit the JSON transaction (`txID`, `raw_data_hex`, `signature[]`).
- **Verify:** `raw_data_hex` must equal the prepared bytes exactly; the id is recomputed; exactly one 65-byte signature, recovering to the account.
- **Broadcast:** the exact signed bytes via `/wallet/broadcasthex`. `DUP_TRANSACTION_ERROR` means already accepted.
- **Track:** `gettransactioninfobyid`; confirmed at 19 blocks (solidified); past its expiration without inclusion it is `DROPPED`.
- **Ownership proof:** TIP-191 `signMessageV2`. **QR:** the plain base58 address (no ratified TRON payment-URI standard).

### Signed EVM transaction rules (all networks)

Rejected as a mismatch: different chain id, recipient, value, call data or **nonce**; gas limit raised more than 50%; fee cap more than 2× the reviewed one; worst-case fee (gas × cap) more than 2× the reviewed one; any access list; transaction types other than legacy, EIP-2930 and EIP-1559 (**EIP-7702** set-code and EIP-4844 blob transactions are refused on both the signed and the wallet-broadcast path).

## Receive flow

- Public addresses per account; QR payloads as EIP-681 (EVM) and Solana Pay URIs.
- **PAYZEN-to-PAYZEN transfers**: when a verified outgoing transfer confirms and the destination belongs to another PAYZEN user, an `IN` transaction and a "Payment received" notification are created for them, from chain-confirmed data.
- **External incoming transfers** are found by the indexer (`INDEXER_ENABLED=true`): EVM Transfer logs and block bodies, TRON blocks and transaction-info logs, Solana signatures per address. Only registry assets (verified and custom tokens the user tracks) are recorded. A transfer shows as `pending` until the network's confirmation depth **and** a re-check that its block is still canonical; a replaced block marks it `dropped` (reason `REORGED`) and the range is rescanned. Failed transactions are recorded for audit and never shown as received.

## Payments

- `@username` identity resolves only for active, discoverable users and returns display name + public addresses (never email).
- Payment requests carry a reference (`PZ-XXXX-XXXX`), asset, network, amount, receive address, status, expiry and an idempotency key. **A request is never proof of payment.** It becomes `PAID` only when the payer's transaction, prepared from that request and verified against the intent, confirms on-chain with matching recipient, asset, network and amount.
- Payment links: random 16-char slug, optional fixed amount, public view with a "this is a request, not a receipt" notice, can be deactivated.
- **Fiat is not implemented**; it needs a licensed payment provider (on/off-ramp) and its compliance requirements.

## Recurring payments (non-custodial)

Schedules store recipient, asset, network, amount, frequency and the next run. When a run is due the job creates an execution in `AWAITING_APPROVAL` and notifies the user. Nothing is signed or sent: the user prepares it (`recurringExecutionId`) and signs it like any transfer. The execution then follows the transaction to `COMPLETED`/`FAILED`. Month-end dates clamp (31 Jan → 28 Feb). A future option is user-approved on-chain automation (ERC-4337 session keys or a scheduled-transfer contract), which would need its own audit.

## Swaps and cross-chain

- `SwapProvider` interface; `LifiProvider` implements LI.FI `GET /v1/quote` and `GET /v1/status` (parameters verified against LI.FI docs: `fromAmount` in base units, slippage as a fraction, `x-lifi-api-key`).
- Quotes persist with a **60 s expiry**, explicit `estimate` language, fee items with `included` flags, gas costs, route steps and the provider's estimated duration. An allowance check tells the client whether an approval is needed first.
- `execute` re-estimates the provider's transaction with our own adapter, runs the Copilot on it, and returns an unsigned transaction + intent. Execution needs the user's signature through the normal submit endpoint.
- Cross-chain orders move `SOURCE_PENDING → BRIDGE_PENDING → DONE | FAILED | REFUNDED` from LI.FI status polling. Per LI.FI's docs, a 404 means "not indexed yet", not failure.
- **Limits:** EVM only; LI.FI has no testnet liquidity, so swaps can't be exercised until mainnet is approved. Not live-verified.

## Approval Firewall

Three kinds (`kind` in the API): `erc20`, `nft_operator`, `permit2`. Details and the security model: [security/blockchain-integrations.md](security/blockchain-integrations.md#approval-firewall).

- Discovery: ERC-20 `Approval(owner, spender)`, `ApprovalForAll(owner, operator)` and Permit2 `Approval`/`Permit` logs over a bounded recent window (chunks of 10k blocks, max 50k).
- Truth: the current state read from the chain (`allowance`, `isApprovedForAll`, Permit2 `allowance` with expiry), with block number and time. Expired Permit2 allowances show as `expired`.
- Indicators (labelled verified/heuristic): unlimited allowance, NFT operator over a whole collection, approval to Permit2, allowance inside Permit2, unrecognised spender. Only the canonical Permit2 address is labelled.
- **Revocation is a real transaction** prepared for the user to sign: `approve(spender, 0)`, `setApprovalForAll(operator, false)` or Permit2 `lockdown`. The clients rebuild that call themselves and refuse anything else. The row becomes `REVOKED` only after the transaction confirms and the chain reads back **zero / not approved**. Rows are never deleted to fake a revoke.

## Transaction Copilot

Runs before signing (prepare, approval revoke, swap execute) and on demand (`POST /copilot/analyze`). Output fields: `transactionSummary`, `action`, `network`, `destination` (contract check, contact, own account, previously paid), `contractAddress`, `asset`, `amount`, `estimatedFee`, `decodedCall`, `requestedPermissions`, `riskIndicators[]` (each with `basis: verified | heuristic`), `riskLevel` (always `riskLevelBasis: "heuristic"`), `warnings`, `limitations`, `analysisTimestamp`.

Decodes ERC-20 `transfer/approve/transferFrom`, `increaseAllowance`, `setApprovalForAll` and `permit`, and Permit2 `approve`/`lockdown` on the canonical Permit2 address. Flags unlimited approvals, approvals to non-contract spenders, sending tokens to the token contract, address-poisoning lookalikes (same first and last 4 characters as a contact or past recipient), first-time recipients, and moving more than 80% of a balance. Checks are named rules (levels low/medium/high/critical, each indicator with its rule and basis), and a threat-intelligence provider can be plugged in (none ships). It always states its limits, never calls a transaction safe and never blocks one. Details: [security/transaction-risk.md](security/transaction-risk.md). A hosted model can sit behind the same output shape later.
