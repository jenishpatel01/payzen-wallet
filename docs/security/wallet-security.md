# Wallet security

How PAYZEN keeps wallet keys on the user's device and makes sure a signature only ever covers
what the user asked for. Findings referenced as F-nn: [security-findings.md](security-findings.md).

## Non-custodial boundary

| Never leaves the device | Leaves the device |
| --- | --- |
| Recovery phrase, private keys, wallet password | Public addresses, signed transactions, ownership-proof signatures |

The backend has no endpoint that accepts a phrase or key, stores none, and logs none. It
prepares unsigned transactions and verifies signed ones; it can't sign or move funds. Signing is
disabled for mainnets (`ALLOW_MAINNET=false` on the server, testnet-only chain lists in both
clients).

## Key storage

| | Web | Mobile app |
| --- | --- | --- |
| Where | IndexedDB in the browser profile | iOS Keychain / Android Keystore, `WHEN_UNLOCKED_THIS_DEVICE_ONLY` (not in backups, not synced) |
| Protected by | AES-256-GCM under a key derived from the wallet password: PBKDF2-HMAC-SHA256, 600,000 iterations, random salt and IV per encryption | The OS secure enclave / TEE key store; in development and store builds the item is bound to biometrics or the device passcode (`requireAuthentication`) |
| Unlock | Wallet password typed for every signature | Biometric or passcode check for every signature. In Expo Go the item can't be biometric-bound, so an app-level check is the gate |
| Lifetime in memory | Decrypted for one signature, then the reference is dropped | Derived for one signature, then wiped |

### Honest assessment of the web vault (F-07)

Browser storage is **not equivalent** to hardware-backed storage:

- Anyone who copies the browser profile gets the encrypted vault and can try passwords offline. The
  only cost per guess is PBKDF2 with 600,000 iterations. A strong wallet password is required (at
  least 10 characters from three character classes), but a weak password chosen within those rules
  remains guessable offline. On the phone the key can't be extracted from the key store at all.
- Script running in the page while the user signs can read the decrypted phrase. The defenses are
  the Content-Security-Policy (only scripts carrying the request's nonce run; no third-party scripts),
  no third-party script tags, and dependency review. None of these is as strong as an OS boundary.
- Browser extensions with page access are outside PAYZEN's control.

The web wallet is meant for convenience on testnets. For larger amounts the mobile app is the
stronger option. A hardware-backed web option (WebAuthn PRF to wrap the vault key) is future work.

## Signing-intent verification

The backend prepares every transaction. A compromised server, deployment or API response could
prepare a different one than the user asked for. Both clients therefore compare the prepared
transaction with **the user's own input on that screen** before any key is touched; a mismatch
refuses to sign and says why. The backend's own check (it compares the signed transaction with the
intent it stored) doesn't protect against a compromised backend, since it would be checking itself.

Web: `frontend/src/lib/wallet/intent.ts`, called by `vault-store.ts` **before the vault is
decrypted** and again by the signer. Mobile: `mobile/src/lib/wallet/chains/{evm,solana,tron}.ts`.

### Checks on every EVM transaction (web)

| Check | Refuses |
| --- | --- |
| Account | `from` other than the account the user is paying from |
| Chain | Chain id other than the one pinned in the build for the chosen network; any network not in the build's list (all mainnets) |
| Type | Anything but EIP-1559 or legacy (no EIP-2930, EIP-4844, EIP-7702) |
| Delegation | Any `authorizationList` (EIP-7702 account delegation) |
| Access list | Non-empty access list |
| Destination | Missing or invalid `to` (no contract creation) |
| Malformed fields | Non-hex or odd-length data; nonce, gas, value or fees that aren't plain non-negative integers; nonce above 2^53; gas outside 21,000–60,000,000; priority fee above the maximum fee |
| Fee | `gas × maxFeePerGas` (or `gasPrice`) above the maximum fee shown on the review screen (+1% rounding margin) |

Then, by kind:

| Kind | Built from | Pinned |
| --- | --- | --- |
| Native payment | Typed address and amount, chosen asset and network | `to`, `value`, empty data |
| Token payment | Same, token contract from PAYZEN's token registry | `to` = token contract, `value` 0, data = exactly `transfer(recipient, amount)`. An `approve` or any other call is refused |
| Revoke approval | The approval's token and spender | `to` = token, `value` 0, data = exactly `approve(spender, 0)`. A revoke can't become a new approval |
| Swap | Chosen network and asset, typed amount, contract named in the quote | `to` = quoted router (when named), `value` = typed amount for a native asset and 0 for a token, data present |

Before building a payment intent, the review returned by the server must agree with the input:
same network, asset, decimals, typed address and amount. Otherwise the review screen shows the
mismatch and no signing form.

### What isn't verified on the device

| Case | Why | Mitigation |
| --- | --- | --- |
| Swap calldata | Built by the swap provider; can't be rebuilt locally | Router, value, chain, account and fee are pinned; the backend validates the provider's chain id; testnets only |
| `@username` recipient | The server resolves the username | The full resolved address is shown on the review screen; Safe Mode asks to type SEND for new recipients |
| Payment request | Recipient and amount come from the request, nothing was typed | The signature is pinned to the reviewed address and amount shown on screen |
| Substituting one supported testnet for another on mobile | The expected chain id comes from the API's network list; mainnets are refused by the app's allow-list (F-20) | Testnet funds only |
| Token metadata (contract, decimals) | From PAYZEN's token registry | The registry is validated against the chain by the backend |

## Message and typed-data signing

- Web: only PAYZEN's ownership challenge (EIP-191), which authorizes no transfer. Before the vault
  is decrypted, the message must match the challenge template exactly and name this account and
  address (`checkOwnershipMessage`), so an API response can't get a signature over other text, such
  as a sign-in message for another site.
- Mobile (WalletConnect): `personal_sign` and `eth_signTypedData_v4` after the user reviews the
  decoded content; requests for chains PAYZEN doesn't enable are refused.

## Replay protection

| Layer | Mechanism |
| --- | --- |
| Chain | EIP-155 chain id in every signature; nonce |
| PAYZEN | Each prepared intent is single-use and expires after minutes; submission is idempotent per intent; the backend recovers the signer and compares every field with the stored intent |

## Tests

| File | Covers |
| --- | --- |
| `frontend/src/lib/wallet/__tests__/intent.test.ts` (17) | Tampered recipient, amount, token contract, token calldata, chain, account, fee; EIP-7702, access lists, unsupported types, contract creation; malformed nonce/gas/value/fees; revoke turned into an approval; swap router and value; review vs input; ownership message replaced or extended |
| `frontend/src/lib/wallet/__tests__/wallet.test.ts` (10) | Vault encryption, phrase handling, signing exactly the prepared fields, refusal for another account or a mismatched intent |
| `mobile/src/__tests__/chains.test.ts` | Mobile EVM, Solana and TRON intent checks, including the chain allow-list |

Mutation check: disabling the recipient check or the chain-id check makes 3 web tests fail.

## Not implemented

- Hardware-backed web vault (WebAuthn PRF).
- Hardware wallets (Ledger, Trezor).
- Transaction simulation (expected balance changes from a simulator) before signing a swap.
