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
ChainsService ── network registry (DB) + gates (enabled, IMPLEMENTED, RPC configured, ALLOW_MAINNET)
   ├── EvmAdapter    (viem)          one PublicClient per network, fallback() across RPC_URLS_<NETWORK>
   └── SolanaAdapter (@solana/kit,   per-endpoint failover
                      @solana-program/system, @solana-program/token)
```

`ChainAdapter` methods: `normaliseAddress`, `getBalance`, `prepareTransfer`, `prepareCall` (EVM), `verifySigned`, `fetchTransaction` (wallet-broadcast mode), `broadcast`, `getStatus`, `health`. Transport failures anywhere in viem's error cause chain become `RpcUnavailableError` → API `503 RPC_UNAVAILABLE` ("Nothing was sent"). RPC URLs and keys come only from env (`RPC_URLS_<ID>`, comma-separated failover); none are hard-coded.

### Library choices
| Need | Library | Why |
| --- | --- | --- |
| EVM | `viem` 2.58 | Maintained, typed, tree-shakeable; the same library wagmi uses on the client |
| Solana | `@solana/kit` 8.6 + `@solana-program/system` 0.16 + `@solana-program/token` 0.18 | Anza's maintained successor to web3.js 1.x; official program clients |
| Crypto | Node `crypto`, `argon2`, viem/kit signature verification | No home-made primitives |

## Network status (honest)

| Network | Status | Evidence |
| --- | --- | --- |
| Ethereum Sepolia, Base Sepolia, Arbitrum Sepolia, OP Sepolia, Polygon Amoy, BNB Testnet (EVM) | **Implemented (testnet)** | Adapter covered by integration tests against an in-memory JSON-RPC node; **live read-only check passed** on 2026-11-28 (block height, balance read, `eth_feeHistory`, `chainId` match) |
| Solana Devnet | **Implemented (testnet)** | Unit tests with real ed25519 signing against a fake RPC; live read-only check passed |
| Broadcasting a real testnet transaction | **Not verified** | Needs a funded testnet wallet; the development machine has none. First task before calling any network "verified" |
| Ethereum, Base, Arbitrum One, OP Mainnet, Polygon PoS, BNB Chain, Solana mainnet | **Planned**, seeded disabled | Same adapters, but no mainnet testing, no audit; also blocked by `ALLOW_MAINNET=false` |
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
11. **Events + history**: every step writes `transaction_events`; notifications at submit, confirm and fail.

## Receive flow

- Public addresses per account; QR payloads as EIP-681 (EVM) and Solana Pay URIs.
- **PAYZEN-to-PAYZEN transfers**: when a verified outgoing transfer confirms and the destination belongs to another PAYZEN user, an `IN` transaction and a "Payment received" notification are created for them, from chain-confirmed data.
- **External incoming transfers are not indexed yet.** Balance refresh shows the funds arriving, but individual incoming transactions from outside PAYZEN need an indexer (provider transfer APIs such as Alchemy/Helius webhooks, or a log scanner with cursors). This is the main gap for a complete activity feed.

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

- Discovery: `Approval(owner, spender)` logs over a bounded recent window (chunks of 10k blocks, max 50k).
- Truth: current `allowance(owner, spender)` read from the token contract, with block number and time.
- Indicators (labelled verified/heuristic): unlimited allowance, unrecognised spender.
- **Revocation is a real transaction**: `approve(spender, 0)` prepared for the user to sign. The row becomes `REVOKED` only after the transaction confirms and the allowance reads back as **zero**. Rows are never deleted to fake a revoke.

## Transaction Copilot

Runs before signing (prepare, approval revoke, swap execute) and on demand (`POST /copilot/analyze`). Output fields: `transactionSummary`, `action`, `network`, `destination` (contract check, contact, own account, previously paid), `contractAddress`, `asset`, `amount`, `estimatedFee`, `decodedCall`, `requestedPermissions`, `riskIndicators[]` (each with `basis: verified | heuristic`), `riskLevel` (always `riskLevelBasis: "heuristic"`), `warnings`, `limitations`, `analysisTimestamp`.

Decodes ERC-20 `transfer/approve/transferFrom`, `increaseAllowance`, `setApprovalForAll` and `permit`. Flags unlimited approvals, approvals to non-contract spenders, sending tokens to the token contract, address-poisoning lookalikes (same first and last 4 characters as a contact or past recipient), first-time recipients, and moving more than 80% of a balance. It always states its limits (no threat-intel provider configured) and never calls a transaction safe. A hosted model can sit behind the same output shape later.
