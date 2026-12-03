# Mobile Phase 3: device integration and real-device validation

Status page for Phase 3. Section 1 is the audit made before any code changed (2026-12-03). Later sections record what was built and what is still unverified.

## 1. Audit (before changes)

Inspected: every screen in `mobile/src/app`, the API client and endpoint map, the keyring and biometrics modules, the stores, `app.json`/`eas.json`, the backend auth, session, CSRF, device, notification, swap, wallet and transaction modules, and the chain adapters. Baseline: `npm run check` in `mobile/` passes (typecheck, lint, 11 tests).

### 1.1 Working and wired to the backend

| Area | State |
| --- | --- |
| Sign up, email code, sign in, new-device OTP, forgot password (request) | Wired to `/auth/*` |
| Wallet creation and import (EVM) | Phrase generated on device, stored in Keychain/Keystore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`, biometric-bound outside Expo Go), only the address registered |
| Backup and verify | Three-word quiz, screenshots blocked, phrase hidden in the background |
| Portfolio, wallets, activity, transaction detail, notifications list, contacts, payment requests/links/recurring, Security Center (checklist, approvals, devices, apps) | Read from the API, with preview fixtures kept separate |
| EVM send | Prepare → review with Copilot → device confirmation → local signing → submit with an idempotency key → status polling. Success is shown only from chain confirmations |
| Swap quotes | Real LI.FI quotes through `/swaps/quote` |
| Receive and payment requests | Address and QR from the registered account, request creation |

### 1.2 Incomplete or missing

| Area | Gap |
| --- | --- |
| **Solana and TRON** | The keyring derives EVM only. Wallets register one EVM account, so Solana and TRON holdings never appear in live mode, and the review screen says "Solana signing isn't available". TRON addresses are rejected by the recipient check and QR parser |
| BNB, Avalanche, Optimism, Polygon, Arbitrum, Base testnets | Work through the EVM account but were never shown as separate networks in onboarding copy (no code gap) |
| Bitcoin | No backend adapter. Must stay unsupported |
| Password reset | The app can request the email, but cannot set a new password (the emailed link only opens the website) |
| Device management | Each sign-in may look like a new device: the device id lives in a cookie the app doesn't control |
| Push notifications | `expo-notifications` is installed and configured, but nothing registers a push token, and the backend has no push delivery |
| Notification preferences | Not exposed on mobile |
| Swap execution | The review button stops with a message even though the backend has `/swaps/execute` |
| WalletConnect | Not present (listed as "planned") |
| Offline state | `onlineManager` is forced online. Offline errors appear only after a request times out |
| Tests | 11 unit tests: no signing, session or notification tests |

### 1.3 Security findings

| # | Finding | Severity | Fix |
| --- | --- | --- | --- |
| S1 | The session token lives in the OS cookie jar: on iOS a plain file in the app container (`Cookies.binarycookies`), on Android the WebView `CookieManager` database. The app can't wipe it reliably, so a failed logout request leaves a valid session on disk | High | Mobile sessions use a bearer token kept in Keychain/Keystore. Logout deletes it locally even when offline. The backend issues it only to clients that ask, and never sets cookies for them |
| S2 | `hasPhrase` reads the recovery phrase into JS memory (no prompt for non-biometric items) just to test that it exists | Medium | A separate non-secret marker records that a vault exists |
| S3 | `revealPhrase` reads the vault twice and derives a signing account it doesn't need | Low | Single read after device confirmation |
| S4 | The app switcher snapshot shows balances and addresses | Medium | Privacy cover when the app goes inactive |
| S5 | A biometric-bound Keychain item becomes unreadable when the user changes enrolled biometrics (by design of the OS) | Info | Clear message that keys must be restored from the recovery phrase; documented |
| S6 | The device id cookie can be dropped by the OS, which weakens new-device detection | Low | Random device key in Keychain/Keystore, sent as a header |
| S7 | Logout keeps the wallet vault on the phone (intended) but there's no way to remove it | Low | "Remove wallet from this phone" in wallet management, after device confirmation |

### 1.4 Implementation order

1. Backend: bearer sessions for the native app (token and device key in headers, no cookies, no CSRF needed because nothing is sent ambiently).
2. Backend: push tokens and Expo push delivery from the existing notification service, honouring preferences, with preview-safe text.
3. Mobile: session in secure storage, logout wipe, offline detection.
4. Mobile: multi-chain keyring (EVM, Solana, TRON), signing for all three, and a backend contract test that runs the mobile signer against the real adapters' verification.
5. Mobile: register Solana and TRON accounts, send/receive for every family, TRON address checks.
6. Mobile: password reset, notification preferences, push registration.
7. Mobile: swap execution (EVM).
8. Mobile: WalletConnect (wallet side), gated by a project id.
9. Security fixes S2–S7, tests, docs, Android build.
