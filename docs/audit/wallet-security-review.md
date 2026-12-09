# Wallet security review

Phase 7 re-check of the key-handling and signing code. Design background:
[../security/wallet-security.md](../security/wallet-security.md),
[../wallet-connection.md](../wallet-connection.md).

## Non-custodial boundary

| Claim | Checked in | Result |
| --- | --- | --- |
| The server never receives a private key or recovery phrase | `backend/prisma/schema.prisma` (35 models: no key/phrase column); `POST /wallets` body schema (addresses only); grep of `backend/src` for `mnemonic`, `privateKey`, `recoveryPhrase` | Holds: those words appear only in redaction lists |
| Logs and error reports can't carry secrets | `backend/src/common/logging.ts` (pino redaction paths) and `common/redact.ts` (any key matching `pass`, `secret`, `token`, `otp`, `code`, `cookie`, `authorization`, `seed`, `mnemonic`, `phrase`, `private`, `signat…`; bearer values and URL credentials stripped from text; request bodies never logged) | Holds for structured fields; free-text messages were reviewed by hand |
| Backups contain no key material | follows from the schema | Holds |

## Key storage

| Client | Storage | Protection | Limits |
| --- | --- | --- | --- |
| Web | IndexedDB `payzen-vault`, one record per wallet | PBKDF2-HMAC-SHA256 600,000 iterations, 16-byte salt, AES-256-GCM 12-byte IV, non-extractable WebCrypto key, wallet password ≥ 10 chars with 3 character classes (`frontend/src/lib/wallet/vault-crypto.ts`) | A script running in the page (XSS, malicious extension) can capture the password; mitigated by the nonce-based CSP and no third-party scripts (F-07, accepted) |
| Mobile | `expo-secure-store` → iOS Keychain / Android Keystore | `WHEN_UNLOCKED_THIS_DEVICE_ONLY`; `requireAuthentication` when biometric binding is chosen (not available in Expo Go) (`mobile/src/lib/wallet/keyring.ts`) | A rooted/jailbroken device can read app memory while unlocked |

The phrase is decrypted or read for one operation and the reference is dropped afterwards
(`withPhrase` in `vault-store.ts`; JavaScript can't guarantee memory is wiped).

## Signing

| Step | Web | Mobile | API |
| --- | --- | --- | --- |
| Before unlocking the key | `checkEvmTransaction`: chain id from `SIGNABLE_EVM_CHAINS` (testnets), from, to, value, ERC-20 calldata rebuilt from the user's input, fee ceiling, no access list, no EIP-7702 authorization list | `checkEvmIntent`/`checkEvmCall`/`checkEvmSwap`, TRON and Solana decoders (see [smart-contract-review.md](smart-contract-review.md#mechanisms-per-chain-family)) | — |
| Messages | Only PAYZEN's ownership-challenge template (`checkOwnershipMessage`) | WalletConnect `personal_sign` (reviewed) and `eth_signTypedData_v4` (testnet domain only since P7-04) | Ownership challenges: single-use, expiring, account-bound |
| After signing | — | — | Signer recovered and every field compared with the stored intent; mismatch → `SIGNED_TX_MISMATCH` + HIGH security event; intent consumed atomically |

## Import, recovery and removal

- Import accepts 12- or 24-word BIP-39 phrases only, checksum-validated (`validateMnemonic` in
  `frontend/src/lib/wallet/keys.ts` and `mobile/src/lib/wallet/chains/derive.ts`); derivation is local.
- There is no server-side recovery of wallets. Password reset never touches wallets (stated in the
  reset email).
- Removing a wallet deletes the local vault / SecureStore entries and the server's address record.

## Phase 7 results

- **P7-04 (HIGH, fixed):** mobile could sign EIP-712 typed data for mainnet or for no chain.
- No other issue found in key storage, derivation, intent checks or server-side verification.

## Open questions for the external auditor

1. Is PBKDF2 600k acceptable for the web vault, or should it move to Argon2id in WebAssembly?
2. Review of the hand-written TRON protobuf and Solana message decoders on the device (they are the
   only parsers between an API response and a signature on those chains).
3. Whether `personal_sign` should be limited to EIP-4361 (SIWE) messages for the session's domain.
4. Clipboard and screenshot handling of the recovery phrase on mobile (`lib/screen-guard.ts`).
