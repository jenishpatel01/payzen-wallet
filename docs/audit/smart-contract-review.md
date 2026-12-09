# Smart-contract and blockchain integration review

Phase 7, read against `9d813d6`. Sources: `backend/src/modules/chains/network-registry.ts`,
`backend/prisma/seed.ts`, `backend/.env.example`, the chain adapters, and the client signers.

## Summary

- **PAYZEN owns and deploys no smart contracts.** The repository contains no Solidity, Vyper, Move,
  Anchor or other contract source, no deployment scripts and no contract addresses of its own
  (`git ls-files` has no `*.sol`, Hardhat, Foundry, Truffle or Anchor files). There is therefore no
  PAYZEN contract to verify, and **no claim of smart-contract audit readiness is made**: the
  source-verification, compiler, deployment, access-control, upgradeability, emergency-control,
  invariant and fuzz items of a contract audit do not apply.
- PAYZEN is a **client of external contracts and protocols**: native-coin transfers on each chain,
  token contracts (ERC-20/BEP-20, TRC-20, SPL), Uniswap Permit2 (approval discovery and revocation)
  and, when enabled, LI.FI swap routes. PAYZEN controls none of them; it controls only **what it asks
  the user to sign** and **how it checks what was signed**.
- All transactions are limited to testnets (`ALLOW_MAINNET=false`; client chain-id pins).

## Network inventory

Transactable today (testnets). Explorer URLs, chain ids and genesis ids are in
`network-registry.ts`; the endpoint identity checks compare every RPC endpoint with them.

| Network | Chain id / genesis | Default RPC (`.env.example`) | Explorer | Tokens seeded | Confirmations |
| --- | --- | --- | --- | --- | --- |
| Ethereum Sepolia | 11155111 | publicnode.com | sepolia.etherscan.io | USDC `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` | 3 |
| Base Sepolia | 84532 | sepolia.base.org | sepolia.basescan.org | USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` | 3 |
| Arbitrum Sepolia | 421614 | sepolia-rollup.arbitrum.io | sepolia.arbiscan.io | USDC `0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d` | 3 |
| OP Sepolia | 11155420 | sepolia.optimism.io | sepolia-optimism.etherscan.io | USDC `0x5fd84259d66Cd46123540766Be93DFE6D43130D7` | 3 |
| Polygon Amoy | 80002 | publicnode.com, polygon.technology | amoy.polygonscan.com | USDC `0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582` | 5 |
| BNB Smart Chain Testnet | 97 | binance.org seed node | testnet.bscscan.com | — | 5 |
| Avalanche Fuji | 43113 | api.avax-test.network | testnet.snowtrace.io | USDC `0x5425890298aed601595a70AB815c96711a31Bc65` | 1 |
| TRON Nile | block 0 `0000…8690dc` | nile.trongrid.io | nile.tronscan.org | USDT (Nile) `TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf` | 19 |
| Solana Devnet | genesis `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG` | api.devnet.solana.com | explorer.solana.com (`?cluster=devnet`) | USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` | 32 |

Testnet USDC addresses are Circle's published test deployments
(<https://developers.circle.com/stablecoins/usdc-contract-addresses>); the Nile USDT address is the
one listed by the Nile operators, with symbol and decimals read on-chain on 2026-12-02 (seed comment).
These are third-party contracts; PAYZEN did not deploy them.

Registered but **not transactable** (display only, refused by `transactableNetwork`): Ethereum (1),
Base (8453), Arbitrum One (42161), OP Mainnet (10), Polygon PoS (137), BNB Smart Chain (56),
Avalanche C-Chain (43114), Solana, TRON, Bitcoin (no signer exists for Bitcoin in either client).

**RPC providers.** The defaults are public, rate-limited endpoints suitable for development. No
production RPC provider has been contracted (see
[production-infrastructure-verification.md](production-infrastructure-verification.md)).

## Mechanisms per chain family

| | EVM | TRON | Solana |
| --- | --- | --- | --- |
| Key derivation (mobile) | BIP-44 `m/44'/60'/0'/0/0`, secp256k1 | `m/44'/195'/0'/0/0`, secp256k1 | `m/44'/501'/0'/0'`, ed25519 (SLIP-0010) |
| Web signer | Yes (EVM only) | No | No |
| Transaction built by | API (`evm.adapter.ts`, viem) | API (`tron.adapter.ts`, TronWeb) | API (`solana.adapter.ts`, @solana/kit) |
| Signed on | Device | Device (mobile) | Device (mobile) |
| Checked before signing | chain id (pinned), to, value, ERC-20 calldata, fee ceiling, no access list, no EIP-7702 authorization | one contract only, default permission, owner, expiration window, txID matches raw data, TRC-20 contract + calldata or TRX recipient + amount, energy fee limit | single signer = sender, only System/Token/ATA programs, no lookup tables, no extra instructions, recipient, amount |
| Checked after signing (API) | signer recovered, every field vs. the intent | signer, raw data vs. the intent | signer, message vs. the intent |
| Broadcast by | API (`broadcast`), or the wallet itself with hash verification | API | API |
| Replay protection | nonce + EIP-155 chain id | `ref_block` + 10-minute expiration | recent blockhash (≈ 60–90 s) |
| Supported operations | native + ERC-20/BEP-20 transfers, contract calls from WalletConnect (mobile), approval revoke, swaps (if enabled) | TRX + TRC-20 transfers | SOL + SPL transfers |
| Approval management | discover + revoke ERC-20 allowances, NFT operators (`setApprovalForAll`), Permit2 allowances (`lockdown`) | none | none |

## External contract dependencies

| Contract | Address | Used for | PAYZEN's control |
| --- | --- | --- | --- |
| Token contracts (above) | per network | balance reads, `transfer` calldata built by the API and rebuilt on the device | Allow-listed in the seed; custom tokens are added per user after an on-chain read of symbol/decimals (`token-registry.service.ts`) and marked unverified |
| Uniswap Permit2 | `0x000000000022d473030f116ddee9f6b43ac78ba3` (pinned in `approvals-abi.ts` and `mobile/src/lib/wallet/chains/evm.ts`) | reading Permit2 allowances, revoking with `lockdown` | Address pinned in both the API and the app, not taken from any response |
| Swap routers (LI.FI) | LI.FI Diamond `0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae` on chains 1, 10, 56, 137, 8453, 42161, 43114 (pinned in `swap-allowlist.ts`, `mobile/src/lib/wallet/chains/evm.ts`, `frontend/src/lib/wallet/intent.ts`) | executing swaps (off unless `SWAP_PROVIDER=lifi`) | Router and approval spender must be the pinned address (P7-05, fixed); anything else is refused by the API and by the signer. The device still cannot rebuild the calldata |
| Contracts called by dApps (WalletConnect, mobile) | arbitrary | `eth_sendTransaction` → `prepare-call` → simulated, analysed by the Copilot, reviewed, signed | None: the user decides; the Copilot decodes known approval/permit patterns |

## Malicious contract and metadata handling

- **Simulation.** Every transfer and contract call is gas-estimated (EVM), constant-called (TRON)
  or fee-estimated on the exact message (Solana) before an intent exists; a revert is refused.
- **Risk analysis.** `backend/src/modules/copilot/risk/rules.ts` rule codes: `TOKEN_APPROVAL`,
  `UNLIMITED_APPROVAL`, `APPROVAL_TO_EOA`, `UNLIMITED_PERMISSION_TO_WALLET`,
  `OPERATOR_APPROVAL_ALL`, `PERMIT_SUBMISSION`, `TRANSFER_FROM`, `UNDECODED_CALL`,
  `APPROVAL_REVOCATION`, `NEW_RECIPIENT`, `ADDRESS_LOOKALIKE`, `SEND_TO_TOKEN_CONTRACT`,
  `NATIVE_TO_CONTRACT`, `LARGE_SHARE_OF_BALANCE`, and `THREAT_LISTED` / `THREAT_SUSPECTED` from a
  pluggable threat-intelligence provider of which **none is configured** (F-15). Nothing is
  auto-blocked; the user sees the warnings on the review screen.
- **Token metadata.** Symbol, name and decimals of custom tokens are read on-chain and shown as
  unverified; logos come only from the seed. Market metadata (CoinGecko) is display-only and fetched
  for an allow-list of coin ids.
- **Off-chain signatures (mobile WalletConnect).** `personal_sign` and `eth_signTypedData_v4` are
  supported. Phase 7 found that typed data whose domain named mainnet could be signed after a warning
  (P7-04); it is now refused unless the domain's chain is one of the session's testnets that the build
  signs for. `personal_sign` messages carry no chain and remain allowed with review.

## Known limitations

- One RPC provider per network can still lie about balances and history (F-09); two endpoints give
  confirmation cross-checks.
- Swap calldata can't be verified on the device; the router it calls is pinned (P7-05).
- No transaction-simulation service (state-diff preview) is integrated; simulation is limited to
  "would it revert" and fee estimation.
- No threat-intelligence feed is configured (F-15).
- Bitcoin is display-only.

## What an external blockchain auditor should review

1. The intent checks in `frontend/src/lib/wallet/intent.ts` and `mobile/src/lib/wallet/chains/*.ts`
   and the server-side comparisons in the adapters' `verifySigned` / `matchesIntentOnChain`.
2. TRON and Solana transaction decoding on the API (raw-data parsing paths).
3. The approval discovery logic (log ranges, Permit2 event decoding, on-chain re-check).
4. The WalletConnect request policy (`mobile/src/lib/walletconnect/policy.ts`).
5. The pinned swap router list and how it is kept current with the provider (P7-05).
