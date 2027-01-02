# PAYZEN mobile app

A dedicated native app in `mobile/` (Expo SDK 58, React Native 0.88, TypeScript, Expo Router). It is not a WebView, nor a responsive version of the website. It has its own navigation, layouts, components and gestures, and shares only the brand, the backend API and its contract with the web app.

Its structure follows the conventions people already know from leading wallet apps: a centred balance, round action buttons, token rows with chain badges and bottom tabs. Its visual identity, iconography and copy are PAYZEN's own; no third-party logos, layouts or artwork are copied.

## Architecture

```
mobile/src/
  app/                     Expo Router routes (each file = a screen)
    _layout.tsx            fonts + splash, providers, native stack, session restore, biometric app lock
    index.tsx              first-launch logo reveal → route by onboarding state
    welcome.tsx
    (tabs)/                Home · Assets · Swap · Activity · Search (system tab bar)
    asset/[key].tsx        asset details
    send/                  index (asset) → recipient → amount → review → status   (full-screen modal stack)
    receive.tsx  scan.tsx  tx/[id].tsx  payments.tsx  copilot.tsx  notifications.tsx  wallets.tsx  settings.tsx
    security/              index · approvals · devices · apps · backup
    onboarding/            create → backup → verify → biometrics → done · import · connect
    account/               sign-in · sign-up · verify (6-digit) · forgot · reset (new password from the emailed link)
    walletconnect/         index (connections) · proposal (connect review) · request (sign / send review)
    wc.tsx                 deep link payzen://wc?uri=… (pairs, then the proposal screen decides)
  components/
    ui/                    design-system primitives
    wallet/                domain components
    brand/                 PayzenMark, PayzenLockup, PayzenLogoReveal (ported from the website)
  theme/                   tokens (color, type, space, radius, elevation, motion) + ThemeProvider
  data/                    view models, hooks (React Query), live adapter, preview fixtures
  lib/
    api/                   client (bearer session + device key + errors + timeouts), session-store (Keychain/Keystore), endpoints, types
    wallet/                keyring (on-device keys), biometrics, accounts (registers public addresses), review-intent
    wallet/chains/         derive (EVM/Solana/TRON keys), evm · solana · tron (decode + check against the review + sign), intent
    walletconnect/         policy (pure rules), client.native (Reown WalletKit), records, account
    push.ts                Expo push registration and notification routing
    links.ts               reset-link parsing
    format.ts              exact decimal-string money formatting
    qr.ts  recipient.ts  haptics.ts  storage.ts  polyfills.ts  logos.ts
  store/                   app prefs (persisted), session/onboarding/send drafts (memory only)
```

### Two data modes

| Mode | Data | Can sign? | How you enter it |
| --- | --- | --- | --- |
| **Live** | PAYZEN backend (`EXPO_PUBLIC_API_URL`) + keys on this phone | Yes, after Face ID / fingerprint / passcode | Create, import, or sign in |
| **Preview** | Labelled development fixtures (`src/data/preview.ts`) | **Never** | "Explore with sample data" on Welcome |

Every preview screen shows a persistent "PREVIEW · SAMPLE DATA · NOTHING CAN BE SENT" strip. Preview can't reach the review's sign button, invent swap quotes, or show a "sent" success.

### Navigation

- Root: native stack (`slide_from_right`). Send is a `fullScreenModal`, Receive a `modal`, Scan a `fullScreenModal`.
- Tabs: Home, Assets, Swap, Activity and Search, using the system tab bar (`expo-router/unstable-native-tabs`): Apple's Liquid Glass on iOS 26+, icons only, with Search as the separate round button. Profile opens from the Home header.
- Assets → Market and the Search tab list 50 coins with live prices from `GET /market/coins` (needs `MARKET_DATA_PROVIDER=coingecko` on the server). A coin opens its page: price chart, stats, description and Buy/Sell. It is information only: a listed coin is not necessarily one the wallet can hold. Logos for coins the app doesn't ship are loaded from CoinGecko's image host.
- Buy/Sell is **practice only**: orders are recorded on the phone at the live price, no money moves and wallet balances don't change. Real buying needs a licensed payment provider.
- Deep link scheme: `payzen://` (e.g. the identity QR encodes `payzen://pay/@username`).

## Security model (mobile)

- **Chains:** one phrase gives an EVM account (m/44'/60'/0'/0/0, used on Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Smart Chain and Avalanche), a Solana account (m/44'/501'/0'/0', SLIP-0010 ed25519) and a TRON account (m/44'/195'/0'/0/0). All three public addresses are registered when a wallet is created or imported; older EVM-only wallets get an "Add Solana and TRON" action. Bitcoin isn't supported (no backend adapter).
- **Before signing:** the phone decodes the transaction the server prepared (EVM fields, the TRON protobuf `raw_data_hex`, the Solana message bytes) and checks recipient, amount, token, chain and fee limit against the review and the user's own input. A mismatch refuses to sign, before Face ID is even asked. The backend then verifies the signed payload against the same intent. `backend/test/unit/mobile-signer-contract.test.ts` runs this phone code against the backend's real verification.
- **Keys:** the 12-word BIP-39 phrase is generated on the device (expo-crypto CSPRNG → viem/@scure), stored only in iOS Keychain / Android Keystore with `WHEN_UNLOCKED_THIS_DEVICE_ONLY` (never in backups), and bound to biometrics in dev/store builds (`requireAuthentication`). Expo Go can't bind keychain items, so there an app-level LocalAuthentication check gates reads.
- **Signing:** each signature asks the OS to verify the user. The phrase is read, used for one signature, and dropped. The app checks that the unsigned transaction's `from` is the device's account before signing, and the backend verifies the signed payload against the reviewed intent before broadcasting.
- **Never leaves the device:** recovery phrase, private keys. Only public addresses and signed transactions are sent.
- **Screens with the phrase:** screenshots blocked (`expo-screen-capture`); the phrase hides when the app goes to the background; it starts blurred and is revealed on tap; the import field clears the clipboard after paste.
- **App lock:** optional biometric lock on launch and after 60 s in the background.
- **Session:** the session token is issued to the app in the response body and kept only in Keychain/Keystore; it's sent as a bearer token with the app's random device key. No cookies. Logout removes it from the phone even offline; a 401 `SESSION_EXPIRED` removes it, clears caches and routes to sign-in; day-old tokens are rotated on launch.
- **App switcher:** a cover hides the app whenever it's not active (iOS app-switcher snapshot). Android takes its recents snapshot itself; screens with a recovery phrase use FLAG_SECURE.
- **Vault presence:** a separate non-secret marker says whether a wallet's keys are on the phone, so checking never reads the phrase. "Remove from this phone" deletes both after device confirmation.
- **No secrets in the bundle:** the only config is the public API origin. Provider keys stay on the server.
- **No sensitive logging:** ESLint forbids `console.log`; no analytics SDK is included.
- **No silent transactions:** every send, revoke or scheduled payment goes through review plus device confirmation. Recurring payments only create "awaiting approval" reminders.

## Screens implemented

| Area | Screens |
| --- | --- |
| Launch | Native splash (obsidian + mark) → animated PAYZEN reveal (first launch, skippable, static for reduced motion) → Welcome |
| Onboarding | Security introduction + name + acknowledgements, backup (blurred → reveal), backup quiz, biometric setup, wallet ready, import (BIP-39 checksum), connect (watch-only; WalletConnect and hardware marked *Planned*) |
| Account | Sign in, sign up (strength meter), 6-digit verify (email / new device), forgot password |
| Home | Header (settings, mark, wallet switcher, scan, notifications), centred balance with privacy toggle and 24h change, Send / Receive / Swap / Pay, compact chart with scrubbing, Tokens / Activity lists, allocation bar, insights, wallet health, payment shortcuts |
| Assets | Portfolio value, search, Favorites filter, network filter, hide small balances, hide/show tokens |
| Asset details | Logo, network, price + change, chart with ranges, Send / Receive / Swap, available vs incoming-pending balance, testnet notice, history |
| Send | 4 steps + status: asset/network → recipient (paste, scan, contacts, @username resolve, lookalike-address warning, first-time warning) → amount (25/50/75/Max, live fiat) → review (server-prepared tx, live fee with speed, estimated total, Copilot, Safe Mode ack, expiry countdown) → status (signed → broadcast → included → n/required confirmations) |
| Receive | Asset + network, large QR (high-contrast, ECL H), copy, share, wrong-network warning, @username, request an amount (creates a server payment request) |
| Swap | Pay/receive panels, flip, balance, slippage sheet, real provider quote (rate, minimum received, fees, route, ETA, expiry), honest unavailable states |
| Activity | Search, type chips, network filter, day groups, sticky headers, pull to refresh, infinite scroll; detail with hash copy, explorer link, live status |
| Payments | Identity card + QR, claim username, requests (Pay / Decline), links (copy/share), scheduled payments (Review & sign / Cancel), contacts |
| Copilot | Analyze a destination/contract call; verified facts separate from heuristics; "what Copilot checks" |
| Security | Checklist with the basis of each check (no score), Approval Firewall with on-chain revoke, devices & sessions, connected apps, recovery phrase (status, on-device reveal, recovery guidance), Safe Mode |
| Account details (live only) | First/last name and nickname, @username with a live availability check, email change (code to the new address), phone number with country and SMS code (GlassOTP), password change. Email and phone changes ask for the password again when the last sign-in is older than `REAUTH_WINDOW_MINUTES`, then retry |
| Profile | Identity with profile picture (tap it in live mode: photo from the library cropped to a square by the system editor and shrunk to 512 px before upload, a built-in avatar, or remove), account details, wallets, Payment Center, Copilot, Security Center, biometric lock, Privacy Mode, Safe Mode, currency, appearance (dark / system / light), notifications & networks, haptics, help, about, sign out |
| Other | Notifications (read all), wallets (multiple; create / import / watch), settings (notification prefs synced to the account, network availability, about) |

States covered across screens: loading skeletons, empty states, error states with retry, offline wording, invalid address, unsupported network, insufficient funds, insufficient fee balance, mainnet disabled, intent/quote expired, rejected signature, broadcast rejected, failed/dropped transactions, pending confirmations.

## Components

**UI** (`components/ui`): `Txt`, `Button` (primary/secondary/ghost/danger, loading, haptics), `PressScale` (press feedback), `Card`, `Row`, `Divider`, `SectionHeader`, `Pill`, `Field`, `Segmented` (pill / underline / chips), `Sheet` (gesture bottom sheet), `Skeleton`, `ListSkeleton`, `EmptyState`, `ErrorState`, `Notice`, `Screen` (safe areas, header, keyboard avoidance, pull to refresh, sticky footer), `PreviewStrip`, `GlassOTP` (one-time-code field: one hidden input for autofill and paste, glass slots, error/expired/verifying/success states, optional masking).

**Wallet** (`components/wallet`): `PayzenHeader`, `WalletBalanceCard`, `PrivacyToggle`, `QuickActionButton`, `AssetIcon`, `AssetListItem`, `Money` / `TokenAmount` / `Change`, `PortfolioChart`, `AssetSelectorSheet`, `NetworkSelectorSheet`, `SelectorField`, `AmountInput`, `AddressInput`, `QRDisplay`, `TransactionSummary`, `TransactionStatus`, `TransactionHistoryItem`, `CopilotPanel`, `SecurityStatusCard`, `Steps`. QR scanning is the `scan` route (CameraView); confirmation runs through the review screen and revoke sheet.

**Design tokens** (`theme/tokens.ts`): brand palette, dark (primary) and light palettes, 4-pt spacing, radius scale, Manrope type scale (balance 36, title 24/19/16, body 15, small 13, caption 12, micro 11) plus Geist Mono for addresses, phrases and hashes, two elevation levels, 44-pt minimum touch targets, motion durations.

## Backend integration

The app uses the existing PAYZEN backend unchanged: no duplicate backend, no second database.

| Feature | Endpoints |
| --- | --- |
| Auth | `GET /auth/session`, `POST /auth/register`, `/auth/verify-email`, `/auth/verify-email/resend`, `/auth/login`, `/auth/login/verify`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/refresh`, `/auth/logout` (all with `X-PAYZEN-Client: mobile`) |
| Profile / settings | `GET /users/me`, `PATCH /users/me`, `PATCH /users/me/settings`, `PUT /users/me/username`, `GET /users/me/username-availability`, `POST /users/me/email`, `POST /users/me/email/verify`, `DELETE /users/me/email/pending`, `GET /users/me/phone/countries`, `POST /users/me/phone`, `POST /users/me/phone/verify`, `DELETE /users/me/phone`, `DELETE /users/me`, `POST /auth/change-password`, `POST /auth/reauthenticate` |
| Networks / assets | `GET /networks`, `GET /assets` |
| Wallets | `GET /wallets`, `POST /wallets` (EVM + Solana + TRON public addresses), `POST /wallets/:id/accounts`, `PATCH /wallets/:id`, `POST /wallets/:id/balances/refresh` |
| Portfolio | `GET /portfolio/summary`, `GET /portfolio/history` |
| Transactions | `GET /transactions`, `GET /transactions/:id`, `POST /transactions/prepare`, `POST /transactions/prepare-call` (WalletConnect), `POST /transactions/submit` (Idempotency-Key) |
| Payments | `GET /payments/resolve/:username`, `GET/POST /payments/requests`, `POST /payments/requests/:id/decline`, `GET /payments/links`, `GET /payments/recipients`, `GET/DELETE /payments/recurring` |
| Swaps | `POST /swaps/quote`, `POST /swaps/execute` |
| Copilot | `POST /copilot/analyze` |
| Security | `GET /security/overview`, `/security/approvals`, `POST /security/approvals/:id/revoke`, `GET/DELETE /security/devices`, `GET/POST/DELETE /security/apps` |
| Notifications | `GET /notifications`, `POST /notifications/read-all`, `POST/DELETE /notifications/push-tokens` |

Client behaviour: typed responses, one error type (`ApiError` with code/status/requestId), 20 s timeouts, request cancellation (React Query `AbortSignal`), cursor pagination, retries only for non-4xx errors, refetch on app foreground, a central session-expiry handler, and Idempotency-Keys reused across retries of the same submission.

Offline: NetInfo drives React Query's online state, so queries pause instead of failing and a banner says the app is offline. Submissions are never retried automatically; a manual retry reuses the same Idempotency-Key, so a transaction can't be sent twice.

**Not integrated:** live price history per asset (no endpoint), financial insights (no service; live mode shows none), token approvals for swaps (no backend endpoint yet; swaps of native assets and already-approved tokens work), fiat on-ramp ("Buy" is intentionally absent). Solana signing now uses `@noble/curves` ed25519 (pure JS), which works on Hermes.

## Dependencies

Expo modules (installed with `npx expo install`, SDK-matched): expo-router, expo-secure-store, expo-local-authentication, expo-camera, expo-haptics, expo-clipboard, expo-sharing, expo-font, expo-splash-screen, expo-crypto, expo-notifications, expo-linear-gradient, expo-blur, expo-screen-capture, expo-constants, expo-linking, expo-status-bar, expo-system-ui, react-native-reanimated 4 + react-native-worklets, react-native-gesture-handler 3, react-native-safe-area-context, react-native-screens, react-native-svg, react-native-web.

Others: `viem` (EVM keys + signing, also used by the backend), `@scure/bip39` (audited mnemonic validation), `@scure/bip32`, `@noble/curves`, `@noble/hashes`, `@scure/base` (pinned; key derivation, ed25519/secp256k1 signing, base58), `@reown/walletkit` + `@walletconnect/core`/`utils`/`react-native-compat` (WalletConnect), `@react-native-community/netinfo`, `@react-native-async-storage/async-storage` + `react-native-get-random-values` + `expo-application` (WalletConnect requirements), `@tanstack/react-query` (fetching/caching/cancellation), `zustand` (state), `react-native-qrcode-svg`, `lucide-react-native` (icons), `@expo-google-fonts/manrope`, `@expo-google-fonts/geist-mono`. Dev: jest-expo, eslint-config-expo, @testing-library/react-native.

Deliberately not added: `@gorhom/bottom-sheet` (a ~100-line Reanimated + Gesture Handler sheet covers the need), an analytics SDK.

## Environment

| Variable | Where | Notes |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `mobile/.env` or `eas.json` build profiles | Public backend origin. Empty = preview-only build. Must be https in production. |
| `EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID` | same | Reown (WalletConnect Cloud) project id: a public client id, 32 hex chars. Empty = WalletConnect shown as unavailable. |
| `extra.eas.projectId` | `app.json` (set by `eas init`) | Needed for Expo push tokens. Push delivery also needs APNs (iOS) and FCM (Android) credentials uploaded to that Expo project, and `PUSH_PROVIDER=expo` on the backend. |

Backend for device testing: run the API and point `EXPO_PUBLIC_API_URL` at it (`http://10.0.2.2:4000` from the Android emulator, the computer's LAN IP from a phone). The app uses bearer sessions, so `COOKIE_SECURE` and CORS don't matter for it; plain http is for local testing only.

## Run

```bash
cd mobile
npm install
cp .env.example .env          # set EXPO_PUBLIC_API_URL (see the comments for emulator/LAN values)
npx expo start                # press i (iOS simulator), a (Android emulator), or scan with a dev build
```

Expo Go runs most of the app, but biometric-bound keychain items and Face ID need a **development build**:

```bash
npx expo run:ios              # macOS + Xcode
npx expo run:android          # Android Studio / SDK + emulator or device
# or in the cloud:
npx eas-cli@latest build --profile development --platform ios|android
```

Store builds: `npx eas-cli@latest build --profile production` then `npx eas-cli@latest submit`.

## Tests and checks

```bash
npm run typecheck   # tsc
npm run lint        # eslint-config-expo + no-console
npm test            # jest-expo
npx expo export --platform ios --platform android   # production native bundles
```

See [testing results](#qa-results) below.

## QA results

Recorded in [mobile-qa.md](mobile-qa.md).

## Known limitations / remaining production requirements

1. **Device testing:** no iOS simulator or Android emulator image was available on the development machine. The app was validated with production native bundle exports, unit tests, and visual QA through Expo's web target at phone sizes. It still needs testing on real iPhones and Android phones (Face ID / fingerprint, keychain binding, camera, haptics, safe areas, keyboard).
2. **Real testnet send:** needs a funded testnet wallet on a device; the full prepare → sign → submit path is implemented but hasn't been run end to end on a phone.
3. Hardware wallets, per-asset price history, insights service, swap token approvals, fiat on-ramp: see "Not integrated". WalletConnect and push need their external credentials (see Environment). Phase 3 status per feature: [mobile-phase3.md](mobile-phase3.md).
4. Security review of the mobile keyring and signing UX, plus jailbreak/root detection policy, certificate pinning decision, and an app-store privacy manifest.
5. Accessibility pass with VoiceOver/TalkBack on devices (labels, roles and 44-pt targets are in place; it hasn't been verified with real screen readers).
6. Localization (strings are English-only, inline).
