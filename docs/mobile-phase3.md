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

## 2. What was built

| # | Change | Where | Tests |
| --- | --- | --- | --- |
| 1 | Bearer sessions for the native app: token in the response body, `Authorization: Bearer`, app device key, no cookies, no CSRF for bearer | `backend/src/modules/auth/*` | `integration/mobile-session.test.ts` (10) |
| 2 | Push: `push_tokens` table, `POST/DELETE /notifications/push-tokens`, Expo fan-out from every in-app notification, lock-screen-safe text, preference-aware, tokens dropped on logout / device removal / sign-out-everywhere | `backend/src/modules/notifications/push.service.ts` | `integration/push.test.ts` (7) |
| 3 | Contract calls for connected apps: `POST /transactions/prepare-call`, `CONTRACT_CALL` intents through the same verification pipeline | `backend/src/modules/transactions/*` | `integration/contract-calls.test.ts` (9) |
| 4 | Mobile session in Keychain/Keystore, rotation, offline-safe logout, offline banner (NetInfo), app-switcher privacy cover | `mobile/src/lib/api/*`, `_layout.tsx` | `session.test.ts` (7) |
| 5 | Multi-chain keyring: EVM, Solana (SLIP-0010 ed25519), TRON from one phrase; pre-signing decoding and checks for every family; single phrase read; vault marker | `mobile/src/lib/wallet/chains/*`, `keyring.ts` | `chains.test.ts` (12), backend `unit/mobile-signer-contract.test.ts` (18) |
| 6 | Wallets register EVM + Solana + TRON addresses; older wallets get "Add Solana and TRON"; "Remove from this phone" | `accounts.ts`, `wallets.tsx`, onboarding | contract test (derivation vectors) |
| 7 | Send for every family with the full recipient shown and the review checked against the user's input; TRON address validation with checksum | `send/review.tsx`, `review-intent.ts`, `recipient.ts` | `chains.test.ts` |
| 8 | Password reset from the emailed link; push registration, routing and per-phone toggle; network labels from live verification | `account/reset.tsx`, `push.ts`, `settings.tsx` | `links.test.ts` (4) |
| 9 | Swap execution: quote → `/swaps/execute` → on-phone check (account, chain, provider contract, value) → sign → submit → status | `(tabs)/swap.tsx` | `chains.test.ts` |
| 10 | WalletConnect (Reown WalletKit): QR, paste and `payzen://wc?uri=` pairing, proposal review with Verify, testnet-only namespaces, personal_sign / eth_signTypedData_v4 / eth_sendTransaction review and signing, session list and disconnect, Security Center records | `mobile/src/lib/walletconnect/*`, `app/walletconnect/*` | `walletconnect.test.ts` (6) |
| 11 | Fixes: real token decimals (was 18 for every token), no duplicate activity rows, flaky backend idempotency test | `live.ts`, `activity.tsx`, `transactions.test.ts` | — |

## 3. Feature status

Legend: ✅ Completed and tested (automated tests; no physical device) · 📱 Implemented, not tested on a physical device · 🟡 Partially implemented · ❌ Not implemented · 🔑 Blocked by external credentials or infrastructure.

No feature is marked "tested on a device": no phone or emulator image was available (see section 5). "Tested" below means automated tests against the real backend code with simulated chains.

| Feature | Status | Notes |
| --- | --- | --- |
| Registration, email code, sign-in, new-device code | ✅ backend + 📱 app | Native flow covered by `mobile-session.test.ts`; app screens unchanged and wired |
| Session persistence, rotation, secure logout, expiry | ✅ client + backend · 📱 | `session.test.ts` and `mobile-session.test.ts` |
| Password reset | 📱 | Endpoint tested before Phase 3; the app screen accepts the emailed link. Opening the link directly in the app needs universal/app links on the production domain |
| Device registration and management | ✅ backend · 📱 | Device key header, named "PAYZEN app on iOS/Android"; list/remove existed |
| Wallet registration (public addresses, 3 families) | ✅ derivation vectors · 📱 | |
| Balances, portfolio, activity, transaction status | 📱 | Existing endpoints; decimals fixed |
| Send: EVM networks (Sepolia, Base, Arbitrum, OP, Amoy, BNB testnet, Fuji) | ✅ signer vs backend verification · 📱 | No live testnet transaction yet |
| Send: Solana Devnet (SOL, SPL) | ✅ signer vs backend verification · 📱 | Was disabled on mobile before Phase 3 |
| Send: TRON Nile (TRX, TRC-20) | ✅ signer vs backend verification and broadcast (fake node) · 📱 | New on mobile |
| Bitcoin | ❌ | No backend adapter; not offered |
| Receive (address, QR, copy, network warning) | 📱 | TRON accounts now have addresses to show |
| Swap quotes | 📱 | Real LI.FI quotes need mainnet, which is disabled: testnets return "no swap liquidity" |
| Swap execution | 🟡 | Native assets and already-approved tokens; token approvals for swaps not implemented; can't be exercised on testnets |
| WalletConnect | 🔑 + 📱 | Needs a Reown project id (`EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID`); EVM testnets only; policy tested |
| Push notifications | 🔑 + 📱 | Backend fan-out tested with a simulated Expo service; device delivery needs an EAS project id plus APNs/FCM credentials and `PUSH_PROVIDER=expo` |
| Biometric confirmation before signing, biometric app lock | 📱 | Code unchanged from Phase 1 apart from single reads; needs Face ID / fingerprint hardware |
| App-switcher privacy cover | 📱 | |
| Offline state | 📱 | NetInfo + React Query online manager |

## 4. Test and build results (2026-12-03)

| Check | Result |
| --- | --- |
| Mobile typecheck, lint | Pass |
| Mobile unit tests | 40 passed (6 suites; 11 before Phase 3) |
| Backend typecheck, lint, build | Pass |
| Backend tests | 267 passed in 20 files (223 before Phase 3), including the mobile signer contract test |
| Android production JS bundle (`expo export --platform android`) | Pass, 11 MB Hermes bytecode (WalletConnect included) |
| iOS production JS bundle (`expo export --platform ios`) | Pass, 11 MB Hermes bytecode |
| Android debug APK (`expo prebuild` + `gradlew assembleDebug`, arm64-v8a, on Windows) | **Not completed.** Java/Kotlin and the native libraries of every module (worklets, reanimated, screens, expo-modules-core) compiled and linked; the app's own native step stopped on the Windows 260-character path limit (see section 5) |

## 5. Device testing

### Android
No phone and no emulator image were available, so nothing was installed or run.

A local debug build was attempted (Expo prebuild, Gradle 9.4.1, AGP 9, NDK 27.1, JDK 25):

1. First run: native libraries failed to link because the Android NDK doesn't support paths containing spaces on Windows (`C:\Users\jenish gajera\...`). Building from space-free copies (`C:\pzbuild\mobile`, `C:\AndroidSdk`) fixed that: worklets, reanimated, screens and expo-modules-core all compiled and linked.
2. Second run: the app's codegen step for `react-native-gesture-handler` produces an object path of 326 characters. The `ninja` 1.10 bundled with the SDK's CMake 3.22.1 can't use Windows long paths (they're enabled on this machine), and CMake 3.22 didn't shorten that path even with `CMAKE_OBJECT_PATH_MAX` lowered.

To finish an APK, any one of these works: build with EAS (`npx eas-cli@latest build --profile development --platform android`), build on macOS or Linux, or install a newer CMake package (3.31+, whose ninja supports long paths) through Android Studio's SDK Manager and build from a short, space-free path. Then install it with `adb install` on a phone or an emulator with a system image.

### iOS
Not possible here: building for iOS needs macOS with Xcode (or EAS Build with an Apple developer account). Nothing was run on an iPhone or simulator.

### Still to validate on physical devices (both platforms)

1. Install a development build (`npx expo run:android` / `npx expo run:ios`, or `eas build --profile development`).
2. Onboarding: create a wallet, back up, verify the phrase; import the same phrase on a second phone and check the EVM, Solana and TRON addresses match.
3. Face ID / Touch ID / fingerprint: signing prompt, cancel ("Signature rejected"), app lock after 60 s in the background, behaviour after adding a new fingerprint (keys must be restored from the phrase).
4. Keychain/Keystore: kill and relaunch (session restored), sign out offline (session gone), reinstall (iOS Keychain items may survive a reinstall: confirm the app starts signed out).
5. Testnet sends with funded wallets: Sepolia ETH and USDC, BNB testnet, Fuji AVAX and USDC, Solana Devnet SOL, TRON Nile TRX and USDT. Check pending → confirmed, explorer links, the failure path (insufficient fee balance) and a retried submit (no duplicate).
6. Receive: scan each QR with another wallet.
7. Deep links: `payzen://wc?uri=…`, `payzen://account/reset?token=…`, `payzen://pay/@username`.
8. Push: register, receive a transaction confirmation and a new-sign-in alert, tap opens the right screen, nothing sensitive on the lock screen, sign out stops pushes.
9. WalletConnect: connect a testnet dApp, personal_sign, a permit (warning + acknowledgement), an `eth_sendTransaction`, rejecting, disconnecting; a mainnet-only dApp must be refused.
10. Failure cases: airplane mode (offline banner, no lost state), backend stopped, RPC down (`503 RPC_UNAVAILABLE` message), expired session, invalid and cross-chain addresses, rejected biometrics.
11. App switcher: no balances or phrase in the recents snapshot.

## 6. External services and credentials

| Service | Needed for | Where it goes | Status |
| --- | --- | --- | --- |
| Reown (WalletConnect Cloud) project id | WalletConnect | `EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID` (public) | Not set |
| Expo / EAS project | Push tokens, cloud builds | `app.json` `extra.eas.projectId` via `eas init` | Not set |
| Apple Push Notification service key | iOS push | Uploaded to the Expo project (`eas credentials`) | Not set; needs an Apple Developer account |
| Firebase Cloud Messaging (google-services.json + server key) | Android push | Expo project credentials and `android.googleServicesFile` | Not set |
| Expo access token (optional) | Only if "enhanced push security" is on | Backend `EXPO_ACCESS_TOKEN` | Not needed by default |
| Apple Developer account, Google Play Console | Store and TestFlight / internal testing builds | EAS | Not set |
| Universal links / App Links domain | Opening emailed reset links directly in the app | `apple-app-site-association`, `assetlinks.json` on the web domain | Not set |
| Testnet faucets | Funding test wallets | Manual | Needs a person |
| RPC providers (existing) | All chain reads | Backend `RPC_URLS_*` | Public endpoints configured |

## 7. Known limitations

- Nothing has been run on a physical phone or emulator; no live testnet transaction has been made from the app.
- Token approvals needed before some swaps aren't implemented; swap routing exists only on mainnet, which is disabled.
- WalletConnect covers EVM testnets and three methods; Solana and TRON dApps can't connect. Calldata is shown as a function selector, not decoded.
- WalletConnect relay keys live in AsyncStorage (SDK default).
- Key derivation (PBKDF2 for BIP-39) runs in JavaScript: each signature takes a moment on slower phones. Measure on a low-end Android.
- Emailed reset links open the website unless universal/app links are configured; the app accepts the pasted link.
- Android app-switcher snapshots may be taken before the privacy cover renders on some versions.
