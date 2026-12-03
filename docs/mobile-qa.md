# PAYZEN mobile: QA results

## Phase 3 (2026-12-03)

| Check | Command | Result |
| --- | --- | --- |
| Type check | `npm run typecheck` | Pass |
| Lint | `npm run lint` | Pass |
| Unit tests | `npm test` | Pass, 40/40 (6 suites) |
| Signer contract (phone code vs backend verification) | `cd backend && npx vitest run test/unit/mobile-signer-contract.test.ts` | Pass, 18/18 |
| Android production bundle | `npx expo export --platform android` | Pass, 11 MB Hermes bytecode |
| iOS production bundle | `npx expo export --platform ios` | Pass, 11 MB Hermes bytecode |
| Android debug APK | `npx expo prebuild` + `gradlew assembleDebug` | Not completed on Windows: native libraries built, the app's codegen step hit the 260-character path limit of the bundled ninja ([details](mobile-phase3.md#android)) |

New automated coverage: secure session storage and bearer headers, restart restore, offline logout, expiry; EVM/Solana/TRON derivation vectors; pre-signing checks for every family (recipient, amount, token, chain, fee, fee payer, TRON checksum and expiry, Solana programs); review-vs-input checks; swap call checks; WalletConnect proposal policy, message decoding (hidden-character detection), permit flags, `eth_sendTransaction` parsing, pairing links; reset-link parsing; notification routing.

**Still not verified (no phone or emulator image on this machine):** every item in [mobile-phase3.md, section 5](mobile-phase3.md#5-device-testing), in addition to the Phase 1 list below.

## Phase 1

Last run: 2026-11-29. Everything here was run on a Windows development machine with no iOS simulator or Android emulator image. Results that need a real phone are listed separately and marked **not verified**.

## Automated checks

| Check | Command | Result |
| --- | --- | --- |
| Type check | `npm run typecheck` (tsc, strict, `noUncheckedIndexedAccess`) | Pass, 0 errors |
| Lint | `npm run lint` (eslint-config-expo, `no-console`) | Pass, 0 problems |
| Unit tests | `npm test` (jest-expo) | Pass, 11/11 (2 suites) |
| Android production bundle | `npx expo export --platform android` | Pass, Hermes bytecode 8.3 MB (4,397 modules) |
| iOS production bundle | `npx expo export --platform ios` | Pass, Hermes bytecode 8.3 MB (4,425 modules) |
| Web bundle (QA target only) | `npx expo export --platform web` | Pass |

What the unit tests cover:

- **Money maths:** exact decimal strings, no floats. Covers rounding half-up, token truncation, percentage signs, the amount-input rules (asset decimals, no exponents, no leading zeros), exact comparison, and the 25/50/75/Max split.
- **Keyring (pure parts):** BIP-39 checksum and wordlist validation, normalisation, and the standard test vector deriving `m/44'/60'/0'/0/0` → `0x9858EfFD232B4033E47d90003D41EC34EcaEda94`.
- **QR parsing:** plain addresses, EIP-681 (value and ERC-20 `transfer`), Solana Pay, and rejection of URLs and junk.
- **Recipient format:** EVM, Solana, BTC and @username, including cross-chain mistakes.
- **Preview fixtures:** the total is the exact sum of holdings, and the data is flagged as sample.

> Bundling needs more memory than Node's default heap on this machine. If an export exits silently, run it with `NODE_OPTIONS=--max-old-space-size=6144`.

## Visual QA (Expo web target at phone sizes, preview mode)

Playwright drove system Chrome against the web export at 390×844 (iPhone 15/16), 360×740 (small Android) and 430×932 (Pro Max). It took 39 screenshots across launch, welcome, onboarding, sign-in, all five tabs, asset details, the four send steps, receive, payments, Copilot, the Security Center, approvals, devices, backup, notifications, settings and wallets. Each page was also checked automatically for horizontal overflow, console errors and page errors.

Found and fixed:

| Issue | Fix |
| --- | --- |
| Swap: token selector pushed off-screen (the amount input's intrinsic width didn't shrink) | `minWidth: 0` on the input, `flexShrink: 0` on the token button |
| Receive: full address overflowed at 360 and 390 px | Address shown on two balanced lines (identical on every platform) |
| Tab bar: list content visible through the translucent bar | Opaque tab bar background |
| Activity: preview strip below the filters; chips wrapped onto three lines | Strip moved under the title, network filter in the header, chip rows scroll sideways |
| The recovery-phrase reveal in Security → Backup didn't block screenshots (onboarding screens did) | Shared `useScreenGuard` hook on all three phrase screens |
| `expo-screen-capture` threw on web | Hook is a no-op on web (QA-only target) |
| All 16 font weights bundled (index import) | Per-weight imports, 6 files shipped |

Final run: no overflow, no console errors, no page errors at any size.

## Not verified (needs real devices)

- Face ID, Touch ID and fingerprint prompts; keychain items bound to biometrics (`requireAuthentication`); app lock after backgrounding.
- Screenshot blocking (FLAG_SECURE on Android; recording and app-switcher protection on iOS).
- Camera QR scanning, haptics, native share sheet.
- Safe areas on notched and Dynamic Island devices, the Android gesture bar, keyboard avoidance on every form.
- A real testnet send: create wallet → fund on Sepolia → prepare → sign on device → submit → confirmations.
- Live sign-in against the backend from a phone (cookie and CSRF handling through native networking).
- VoiceOver and TalkBack; Dynamic Type and font scaling.
- Performance on a low-end Android (list scrolling, chart scrubbing, reveal animation).

## How to repeat

```bash
cd mobile
npm run check                    # typecheck + lint + tests
NODE_OPTIONS=--max-old-space-size=6144 npx expo export --platform ios --platform android --output-dir dist-native
NODE_OPTIONS=--max-old-space-size=6144 npx expo export --platform web --output-dir dist-web
```

Then on devices: `npx expo run:ios` / `npx expo run:android` (or an EAS development build), and work through the "Not verified" list.
