# Blockchain integration security

How PAYZEN reads chain data and handles token approvals. Signing is covered in
[wallet-security.md](wallet-security.md). Findings referenced as F-nn:
[security-findings.md](security-findings.md).

## RPC providers

Code: `backend/src/modules/chains/rpc/provider-pool.ts`, `evm.adapter.ts`, `solana.adapter.ts`,
`tron.adapter.ts`. Endpoints come from `RPC_URLS_<NETWORK_ID>` (comma-separated). Only hosts are
logged, because URLs often carry API keys.

| Control | Behavior |
| --- | --- |
| Identity pinning | Before first use, each endpoint must report the expected EVM chain id (Solana/TRON: genesis). A mismatch disables the endpoint for the life of the process |
| Timeouts and retries | Hard timeout per attempt. Transport errors, 429s and 5xx responses move to the next endpoint with backoff and jitter. JSON-RPC answers, including reverts, are never retried as if they were outages |
| Circuit breaker | Consecutive failures take an endpoint out for a cool-down, then a single trial request |
| Confirmations | With 2+ endpoints, a receipt is accepted only when two providers agree on its block hash and status, and canonical block hashes (reorg checks) need agreement too. Otherwise the transaction stays pending |
| Unavailable | Errors map to `503 RPC_UNAVAILABLE` ("Nothing was sent"). Stored balances carry their block number and fetch time and are flagged `stale` when old. No value is invented |
| Response shape | Responses are decoded by viem against the expected ABI. Malformed data throws; it is never coerced |

### Fallback and data correctness (F-09)

Failover moves a read to another configured endpoint. That endpoint has also passed the identity
check, but **reads other than confirmations come from one provider at a time**: balances,
allowances, approval logs, fee estimates. A dishonest provider could therefore return a wrong
balance or allowance. Testnets only today. Before mainnet:

- configure at least 2 independent providers per network, so confirmations are cross-checked (the
  health endpoint reports `quorumCapable`)
- extend quorum reads to allowances shown in the Approval Firewall and balances used for limits

With a single provider, the health endpoint reports `quorumCapable: false`; this is not hidden.

## Approval Firewall

Code: `backend/src/modules/security/approvals.service.ts`, `approval-state.ts`,
`chains/approvals-abi.ts`; clients `frontend/src/lib/wallet/intent.ts`,
`mobile/src/lib/wallet/chains/evm.ts`.

### What is discovered (EVM)

A scan reads logs for the owner in a bounded recent window (up to 50,000 blocks per network,
10,000 per request) and then reads **the current state from the chain** for every known pair. The
logs only say where to look; the chain state is the truth.

| Kind | Discovered from | Current state read | Shown as |
| --- | --- | --- | --- |
| ERC-20 allowance | `Approval(owner, spender, value)`, exactly 3 topics | `allowance(owner, spender)` | Amount, or unlimited at ≥ max uint160 |
| NFT operator (ERC-721 / ERC-1155) | `ApprovalForAll(owner, operator, approved)` | `isApprovedForAll(owner, operator)` | "Every NFT in this collection" |
| Permit2 allowance | Permit2 `Approval` and `Permit` events (owner, token, spender) | Permit2 `allowance(owner, token, spender)` → amount, expiry | Amount and expiry; `expired` once the expiry passes |

ERC-721's single-token `Approval` has the same event signature as ERC-20's but 4 topics. Such logs
are dropped, not read as allowances (tested). A single-token NFT approval is cleared when the
token moves; these are not listed.

### Provider requirements for scanning

A scan asks `eth_getLogs` for up to 10,000 blocks at a time, filtered by event and owner but not by
contract address (the point is to find contracts the wallet doesn't know about). Public endpoints
often refuse this. Observed on 2026-12-08 with the defaults in `backend/.env.example`:

| Network | Default endpoint | Result |
| --- | --- | --- |
| Arbitrum Sepolia, Optimism Sepolia | public rollup endpoints | Served |
| Ethereum Sepolia | publicnode | Refused: a contract address is required |
| Base Sepolia | `sepolia.base.org` | Refused: 200-block limit |

The other networks' defaults were not checked. A refused scan returns 503 `RPC_UNAVAILABLE` and the
app lists the network as not checked (F-23). Configure a provider that allows the query before
relying on the Approval Firewall on a network.

### Labels and indicators

PAYZEN labels exactly one spender: Permit2 at its canonical address
`0x000000000022D473030F116dDEE9F6B43aC78BA3`. No other spender gets a name, so nothing is
presented as known or trusted on a guess.

| Indicator | Basis | Meaning |
| --- | --- | --- |
| `UNLIMITED` | verified | Allowance ≥ max uint160 |
| `NFT_OPERATOR_ALL` | verified | Operator can move every NFT in the collection, including future ones |
| `PERMIT2_SPENDER` | verified | Token approved to Permit2: apps can then spend it with signatures. Revoking this approval cuts off every Permit2 allowance for the token |
| `PERMIT2_ALLOWANCE` | verified | Allowance held inside Permit2, with its expiry |
| `UNLABELLED_SPENDER` | heuristic | PAYZEN doesn't recognize the spender. This says nothing about whether it is malicious |

### Revoking

Revoking is always a transaction **the user signs**. PAYZEN never revokes automatically and never
signs for the user.

| Kind | Call | Built by |
| --- | --- | --- |
| ERC-20 | `approve(spender, 0)` on the token | Backend prepares; **each client rebuilds the call itself and refuses to sign anything else** |
| NFT operator | `setApprovalForAll(operator, false)` on the collection | Same |
| Permit2 | `lockdown([(token, spender)])` on Permit2, whose address is pinned in each client | Same |

The calls can only take a permission away: a server that answered with `approve(attacker, max)`
or `setApprovalForAll(attacker, true)` instead would be refused on the device (tested on web and
mobile). An approval shows as revoked only after the transaction confirms **and** the chain reads
back zero / not approved. If the chain still shows the approval, it stays active (tested).

### Signatures that grant approvals (EIP-2612 permits, Permit2 signatures)

These are off-chain signatures, so nothing appears on-chain until they are used.

- Once used, an EIP-2612 permit becomes an ERC-20 allowance, emitting `Approval`, and a Permit2
  signature becomes a Permit2 allowance, emitting `Permit`. The next scan finds both.
- A signed but unused permit can't be discovered by anyone. The only defense is not signing it.
  - The web wallet signs no typed data at all; its only message signature is PAYZEN's own
    ownership challenge, pinned to its template.
  - The mobile app's WalletConnect review marks typed data whose type or fields look like a
    permit, order, delegation or approval as able to move funds, and shows a warning before the
    user decides.

### Copilot decoding

The transaction review decodes calls before they are signed:
- `approve` / `increaseAllowance`, including unlimited amounts
- `setApprovalForAll(…, true)` (high) and `(…, false)` (revocation)
- EIP-2612 `permit`
- Permit2 `approve(token, spender, amount, expiration)` and `lockdown`, only when the call goes to
  the canonical Permit2 address

## Solana (separate model)

Solana has no allowances per spender contract. An SPL token account can have **one delegate** with
a delegated amount, set by an `Approve` instruction and cleared by `Revoke`.

**Not implemented in Phase 5.**
- The Approval Firewall doesn't list Solana delegates.
- The web wallet doesn't sign Solana transactions at all.
- The mobile signer verifies Solana transfers only (`checkSolanaIntent`), so it would refuse an
  `Approve` instruction rather than sign it blindly.

Planned design:
- **Discovery:** `getTokenAccountsByOwner` (jsonParsed), listing accounts whose `delegate` is set,
  with `delegatedAmount`.
- **Revoke:** an SPL `Revoke` instruction built and verified on the phone (program id, token
  account, owner signer, nothing else), then signed by the user.

TRON (TRC-20 `approve`) isn't covered by the Approval Firewall either.

## Tests

| File | Covers |
| --- | --- |
| `backend/test/integration/wallets-security.test.ts` | ERC-20 discovery, revoke and on-chain confirmation; NFT operator discovery, revoke via `setApprovalForAll(false)`, still-approved-after-confirm stays active; Permit2 label, Permit2 allowance discovery, revoke via `lockdown`, expiry; ERC-721 single-token logs ignored |
| `frontend/src/lib/wallet/__tests__/intent.test.ts` | Revoke intents per kind; a revoke turned into an approval or pointed at another contract is refused; Permit2 address pinned |
| `mobile/src/__tests__/chains.test.ts` | Same for the phone's revoke calls |
| `backend/test/unit/provider-pool.test.ts` | Failover, circuit breaker, identity pinning, quorum disagreement |

Mutation check: removing the 3-topic filter or the Permit2 expiry check fails 1 test each.
