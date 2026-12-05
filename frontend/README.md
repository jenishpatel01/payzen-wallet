# PAYZEN WALLET: Frontend

**Your Money. Your Control.** A premium self-custody crypto wallet and payments frontend: marketing website, authentication and onboarding, and the full wallet product.

> **Demo build.** All balances, prices and transactions are sample data. Transactions are simulated: nothing is signed, broadcast or stored server-side. Recovery phrases are demo phrases held in memory only.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000  (QA used port 3300: npm run dev -- -p 3300)
npm run check      # typecheck + lint + production build
```

Stack: Next.js 16.4 (App Router, Turbopack), React 19.3, TypeScript, Tailwind CSS v4, framer-motion 13, zustand, recharts, qrcode.react.

## Live (backend) mode

The same app runs as a real testnet wallet against the PAYZEN API in `../backend/`:

```bash
# 1. backend (see ../backend/README.md): Postgres + API on :4000
cd ../backend && npm run dev
# 2. web app in backend mode, in a second terminal in frontend/ (the API is proxied same-origin at /api/v1)
NEXT_PUBLIC_PAYZEN_BACKEND=1 PAYZEN_API_ORIGIN=http://127.0.0.1:4000 npx next dev -p 6969
```

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_PAYZEN_BACKEND` | build time | `1` = live wallet; unset = demo with sample data |
| `PAYZEN_API_ORIGIN` | server only | API origin the Next rewrite proxies `/api/v1/*` to; never exposed to the browser |
| `COINGECKO_API_KEY`, `COINGECKO_API_PLAN` | server only, optional | Market data key for the Markets pages |

Keys are generated and encrypted in the browser and never sent to the server: see [docs/wallet-connection.md](../docs/wallet-connection.md). Tests: `npm test` (unit) and `e2e/live-wallet.e2e.mjs` (browser, see [docs/testing.md](../docs/testing.md)).

## Design direction

The website and product follow the **Conicorn** Framer template (studied from its public preview, `conicorn.framer.ai`), translated into the PAYZEN palette:

| Template | PAYZEN |
| --- | --- |
| White page, `#F2F2F2` cards | Soft White `#F5F7F6` page, "mist" `#ECEEED` squircle cards |
| `#1A1A1A` / `#525252` / `#A5A5A5` type | Obsidian `#101313` / ink-soft / Silver `#A6B0AC` |
| Pastel iridescent gradients | Emerald `#00C987` · mint · silver · soft-white iridescence |
| Black 3D centre-piece, black footer | Obsidian portal with Speed Warp, obsidian footer |
| Geist (primary) + Inter | Geist + Inter (+ Geist Mono for figures) |

Motion tokens are taken from the template's published appear animations (`src/lib/motion.ts`): nav `y −40` tween 0.8s `[0.44,0,0.56,1]`, content `y 20` spring 320/70, buttons at 1.5s. Scroll behaviour mirrors the template: character and word text reveals, a horizontal stats band around a growing centre card, a scroll-filled process timeline, and a menu that drops over a blurred page. Reduced motion is respected everywhere (`MotionConfig reducedMotion="user"` plus hydration-safe hooks).

Design tokens live in `src/app/globals.css` (`@theme`).

## Brand

- `src/components/brand/payzen-logo-reveal.tsx`: React/TS port of the supplied logo animation (`payzen_logo_reveal_code.txt`). Geometry, paths, dash lengths, timing and colours are verbatim. The particle loop pauses off-screen and when the tab is hidden, and reduced motion shows the final frame.
- Used for the first-visit website intro (once per session, skippable), the auth brand panel (particles only), the "wallet ready" onboarding moment, and the Transaction Copilot slide. It is not replayed on route changes.
- `payzen-mark.tsx`: static mark and lockup for UI.

## EasyUI components (installed via `npx shadcn add Surajmaurya1/easyui/<name>`)

All live in `src/components/ui/` and were re-skinned in place for PAYZEN:

| Component | Where | Notes |
| --- | --- | --- |
| Rainbow Button | `ui/button.tsx` (shared PAYZEN button) | Emerald/mint/silver edge. Primary and secondary only; soft, ghost and destructive variants have no rainbow. |
| Speed Warp | Landing hero portal | Speed read from a MotionValue (scroll-driven), pauses after the hero. |
| Scroll Velocity Text | Footer brand statement | |
| Gooey Menu | Site menu, wallet and network selectors, quick actions, profile menu | Keyboard accessible. |
| Wallet Balance | Section 001 card, dashboard | Visibility toggle is wired to Privacy Mode. |
| Money Card | Dashboard quick send | Sends via the simulated transaction service; success is shown only after confirmation. |
| Payment Receipt Printer | After confirmed send/swap, receipts in History | Gated on `status === "confirmed"`. |
| Package Box | Optional "3D package" receipt view | Transaction invoice copy, PAYZEN colours. |
| Wave Transition | Send: review → processing → result | Soft mint palette, opaque layers, short duration. |
| Not Found | `app/not-found.tsx` (404 only) | Payment failures use contextual screens in the flows instead. |

## Coin logos, Animated Beam, Scroll Velocity, profile

- **Logos**: `public/logos/*.png` come from the open-source [Trust Wallet assets repo](https://github.com/trustwallet/assets) (BTC, ETH, SOL, USDC, USDT, ARB, POL, LINK, AAVE, Base, XRP). They're referenced by `logo` in `src/lib/data/catalog.ts` and rendered by `CoinLogo` / `TokenBadge` (cropped to circles). The logos belong to their projects; check each project's brand guidelines before any commercial use.
- **Animated Beam** and **Scroll-Based Velocity** are the Magic UI registry components (`ui/animated-beam.tsx`, `ui/scroll-based-velocity.tsx`), pointed at the existing `framer-motion` instead of the separate `motion` package. The beam section is `site/asset-beam-section.tsx`; the velocity rows sit behind the Wallet Overview card in `site/sections-intro.tsx`.
- **Profile**: name, email, bio, location and photo are editable (Settings → Edit profile, or the avatar menu → Edit profile). Stored in this browser only (`lib/store/profile.ts`); photos are cropped and resized client-side (`lib/image.ts`).

## Dark mode and founder card

- Theme toggle (Magic UI AnimatedThemeToggler, `components/ui/theme-toggle.tsx`) sits in the site nav, app header, auth screens and content pages. The choice is saved in `localStorage` and applied by a boot script before first paint.
- The footer "Meet the founder" row opens one card per channel (X, LinkedIn, Instagram, Email) using the EasyUI `profile-card` (`components/ui/profile-card.tsx`, re-skinned to emerald) inside a bare `Sheet`. Each card has its own photo, handle, text and action. Data and photos: `src/lib/founder.ts` and `public/founder/`.

## Product map

- **Website** `/`: hero (warp portal) + sections 001–010 (What is PAYZEN, Why, Capabilities, How it works, Ecosystem, Networks, Scenarios (labelled illustrative, not testimonials), Protection, App screens, FAQ), CTA + footer.
- **Auth** `/login`, `/signup`, `/forgot-password`, `/verify-email`, `/verify-otp`
- **Onboarding** `/onboarding` (choice), `/create`, `/backup`, `/verify`, `/pin`, `/biometrics`, `/done`, `/import`
- **App** `/dashboard`, `/portfolio`, `/portfolio/[symbol]`, `/activity`, `/send`, `/receive`, `/swap`, `/payments`, `/copilot`, `/security`, `/settings`, `/notifications`
- **Other** `/support`, `/legal/terms`, `/legal/privacy` (placeholder text, must be replaced), 404, error boundary

## Architecture

```
src/lib/types.ts          domain models (the UI ↔ backend contract)
src/lib/data/             seeded demo data (deterministic, hydration-safe)
src/lib/services/         API boundaries, all simulated:
  transactions.ts         fees, recipient checks (address formats, @handles, poisoning guard), submit + confirm
  swap.ts                 quotes and route comparison (same-chain and cross-chain)
  copilot.ts              plain-language analysis + chat (local rules engine)
src/lib/store/            zustand: prefs (persisted, rehydrated after mount), wallet data (memory),
                          onboarding (memory only, phrase wiped after verify), copilot history (local)
src/lib/portfolio.ts      valuation, allocation, P&L, history series
src/lib/security.ts       Wallet Health score with a transparent checklist
src/components/site/      website sections
src/components/app/       app shell and product screens
src/components/auth/      auth + onboarding
```

To connect a backend, replace the bodies of `src/lib/services/*` (and the zustand seed data) with real calls returning the same types. Signing must happen in a secure signer (hardware, secure enclave or MPC), never in this layer.

## Honesty notes

- Copilot is a local rules engine over wallet data in this build; the UI says so. A hosted model can be plugged in behind `respond()` and `analyze*()`.
- Recurring payments are saved schedules only; execution needs on-chain automation and wallet authorisation.
- The proposed differentiators (Copilot, Approval Firewall, Payment Identity, cross-chain routing, Privacy Mode, Wallet Health, recurring payments) are product directions, not claims that competitors lack them.
- Token and network badges are monograms, not third-party logos.
