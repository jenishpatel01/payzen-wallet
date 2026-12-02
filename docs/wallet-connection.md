# Web wallet: connection, keys and signing

How the PAYZEN web app holds keys and signs in **backend (live) mode**. Demo mode is unchanged and never touches keys.

## Decision: embedded non-custodial wallet

| Option | Fit for PAYZEN today | Decision |
| --- | --- | --- |
| **Embedded wallet** (keys generated and encrypted in the browser, viem + @scure/bip39) | Same audited libraries and derivation as the mobile app and the backend tests. Signs the backend-prepared transaction byte-for-byte, so the backend verifies the signed payload against the reviewed intent **before** broadcasting. No third-party account or credential needed. | **Chosen** |
| WalletConnect (Reown) | Needs a project ID and a security review of the session model. External wallets usually broadcast themselves (`eth_sendTransaction`), so PAYZEN could only check the transaction against the intent after it is already on-chain (the backend supports this via `txHash`, as a weaker mode). | Next: add as an option for users who already have a wallet |
| Injected wallets (MetaMask etc., EIP-1193) | Same after-the-fact verification limit as WalletConnect; desktop-only. | Later, alongside WalletConnect |
| Custom cryptography | Not acceptable. | Rejected |

## Where things live

| Data | Where | Ever sent to PAYZEN? |
| --- | --- | --- |
| Recovery phrase | Encrypted in this browser's IndexedDB (`payzen-vault`), one record per wallet id | **Never** |
| Private keys | Derived in memory from the phrase for one operation, then dropped | **Never** |
| Wallet password | Typed by the user for each signature; derives the vault key in memory | **Never** |
| Public address | Registered with `POST /wallets` | Yes |
| Signed transaction | `POST /transactions/submit` | Yes (it is public once broadcast) |

Nothing wallet-related goes to `localStorage`, logs, analytics or the backend. The e2e test checks every API request body for the phrase and inspects IndexedDB and localStorage.

## Vault encryption (`src/lib/wallet/vault-crypto.ts`)

WebCrypto only:

- **Key derivation:** PBKDF2-HMAC-SHA256, 600,000 iterations (OWASP 2023), 16-byte random salt, from the wallet password. The derived key is non-extractable.
- **Encryption:** AES-256-GCM with a 12-byte random IV. The authentication tag means a wrong password or a tampered record fails rather than decrypting to garbage.
- **Password rule:** at least 10 characters mixing three of lower case, upper case, digits and symbols. A 6-digit PIN would be brute-forceable offline even with PBKDF2, so the web uses a password.
- **Separation:** the account password (sign-in) and the wallet password (keys) are separate on purpose. PAYZEN can reset the first and can never reset the second.

**Threat model.** This protects a copied or stolen vault record. It cannot protect a page that already runs malicious script (XSS): such script could wait for the user to type the wallet password. Mitigations:
- a production Content-Security-Policy (no third-party scripts, `connect-src 'self'` against exfiltration, `object-src 'none'`, `frame-ancestors 'none'`)
- no third-party analytics
- dependency review

Hardware-backed keys (WebAuthn PRF, passkeys) are the planned upgrade.

## Signing workflow (`components/app/live-tx.tsx`)

1. **Prepare:** `POST /transactions/prepare` (or `/security/approvals/:id/revoke`, `/swaps/execute`). The backend validates the network (testnets only), address, balance and fee, builds the **unsigned** transaction, runs the Copilot analysis and returns a short-lived intent.
2. **Review:** the user sees the amount, recipient, network, balance after, fee options (estimate and max) and Copilot's verified facts and heuristics, kept separate. Safe Mode asks them to type `SEND` for new recipients and high-risk transfers. The review shows a countdown to expiry.
3. **Sign:** the user types the wallet password. The vault decrypts the phrase, refuses if the transaction's `from` isn't this wallet's address, signs the prepared fields unchanged (EIP-1559 or legacy), and drops the phrase.
4. **Submit:** `POST /transactions/submit` with an `Idempotency-Key`. The key is reused if the user retries the same submission, so a double click or a retry after a timeout can't send twice.
5. **Verify and broadcast (backend):** the signer is recovered and compared with the account. `chainId`, `to`, `value`, `data` and `nonce` are compared with the intent, and a fee cap more than double the reviewed one is refused. Only then is it broadcast. A mismatch is refused, recorded as a high-risk security event, and nothing is broadcast.
6. **Track:** `GET /transactions/:id` is polled. Success is shown only when the backend reports `confirmed` (n of required confirmations), never when the user clicks Confirm.

Ownership proofs use the same vault: EIP-191 `personal_sign` over a one-time server challenge. That signature authorises nothing.

## Networks

Live mode offers only networks the backend marks `transactable`. These are all testnets:
- Ethereum Sepolia
- Base Sepolia
- Arbitrum Sepolia
- OP Sepolia
- Polygon Amoy
- BNB Smart Chain Testnet

Solana Devnet is readable and receivable, but **Solana signing isn't in the web wallet yet**, because the vault registers EVM accounts only. Avalanche and TRON appear in Markets as market data only and aren't wallet networks yet. Mainnets are disabled server-side (`ALLOW_MAINNET=false`).

## What has and hasn't been verified

Verified in a real browser against the real backend (`e2e/live-wallet.e2e.mjs`, 23 checks, dev and production builds):
- account sign-up and email verification
- real BIP-39 wallet creation, backup quiz and vault encryption
- that the phrase never appears in API traffic or local storage
- receive address and payment requests
- unfunded sends refused by both the UI and the backend
- the security checklist and sessions
- a vault signature (ownership proof) verified by the backend
- a wrong wallet password signing nothing
- settings persisted to the account
- sign-out

Backend contract tests (`backend/test/unit/web-signer-contract.test.ts`) prove the backend accepts exactly what the web signer produces, and refuses tampered, foreign-key or fee-inflated signatures.

**Not verified:** a real testnet transfer broadcast and confirmed. That needs a wallet funded from a testnet faucet, and faucets require a human. Until one runs, treat live sending as implemented but unproven on-chain.
