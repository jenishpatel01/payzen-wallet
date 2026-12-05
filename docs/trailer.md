# PAYZEN WALLET product trailer

A 50-second, 1920×1080, 60 fps launch trailer for the website and the mobile app, built inside the web project and rendered to MP4 frame by frame.

- **Preview:** `/trailer` (play, pause, restart, mute, scrub with scene markers, full screen; keys: Space/K, M, ←/→).
- **Render surface:** `/trailer?render=1` (bare 1920×1080 stage used by the renderer).
- **Output:** `exports/trailer/payzen-wallet-trailer-1080p60.mp4` (git-ignored; regenerate with the steps below).

## Storyboard

| Time | Scene | What happens |
| --- | --- | --- |
| 0–5 s | Opening | Darkness, an emerald anamorphic light, the PAYZEN reveal (the brand animation's own geometry and timing), "YOUR ASSETS. YOUR CONTROL." |
| 5–12 s | Website | The real site (light theme) in a browser rising out of the dark; hero lit top-down; eased scroll with motion blur through Capabilities, "One Wallet. Multiple Digital Assets." and Networks. "ONE WALLET. MULTIPLE POSSIBILITIES." |
| 12–19 s | Ecosystem | PAYZEN in a glass orb; the 10 networks of the web catalogue on a perspective-projected orbit with depth of field; catalogue assets on a counter-rotating inner ring. "YOUR CRYPTO ECOSYSTEM, CONNECTED." |
| 19–31 s | iPhone demo | Magic UI iPhone in 3D. One continuous session: Home → Assets tab → Ethereum → Send → paste address (first-time warning) → amount on the keypad → Review → Face ID → status → Confirmed + notification. Labelled "Demonstration · sample data · simulated transaction". |
| 31–37 s | Security | Shield + Face ID scan and lock, hex ring, three claims the app actually implements. "YOUR KEYS. YOUR CONTROL." |
| 37–44 s | Web + mobile | Website (dark theme) behind, phone in front, real app cards in depth, emerald light trails, camera orbit. "BUILT FOR THE WAY YOU MOVE." |
| 44–50 s | Finale | Mark redraws, light sweep, "PAYZEN WALLET", "THE FUTURE OF YOUR DIGITAL ASSETS.", logo hold. |

No public website URL exists in the project, so the end card has none. Add one in `scenes/finale.tsx` once there is a domain.

## How it works

- **Deterministic timeline.** Every visual value is a pure function of film time (`src/components/trailer/motion.ts`, easing from Framer Motion's `cubicBezier`/`interpolate`). Nothing uses springs, CSS transitions or `AnimatePresence`, so frame *n* looks identical in the preview and in the render.
- **One cue sheet.** `src/components/trailer/cues.ts` holds the FPS, scene windows, phone tap times/positions and sound cues. The scenes and the audio generator both import it.
- **iPhone.** `src/components/ui/iphone.tsx` is the Magic UI component, installed unmodified (`npx shadcn add https://magicui.design/r/iphone.json`). It only renders an image or video on its screen, so `parts/phone-device.tsx` wraps it: a transparent pixel as `src` makes it cut its own screen hole, and live React content sits underneath at the same screen rectangle (frame, bezel and Dynamic Island draw on top).
- **App screens.** `phone-app/` is a DOM port of the Expo app's screens and design system (tokens, Txt/Card/Button/Field, AssetListItem, WalletBalanceCard, Steps, TransactionSummary, TransactionStatus, iOS decimal pad), fed by the app's preview fixtures (`mobile/src/data/preview.ts`). React Native components can't run in Next, so these mirror the source rather than import it.
- **Website.** Real captures of the running site (`public/trailer/site/`, from `scripts/trailer/capture-site.mjs`).
- **Audio.** `scripts/trailer/build-audio.mjs` synthesises everything (pad, sub impacts, whooshes, risers, UI taps, key clicks, Face ID tones, chimes, shimmer, lock, Freeverb-style reverb). No samples or third-party music, so it is original and free to use. Master: −14 LUFS integrated, −1 dBFS peak.

## Regenerate

Needs the web app running (`npm run dev`, port 6969), system Chrome, ffmpeg on PATH, and `playwright-core` (this machine borrows it from `~/tradex`).

```bash
export PLAYWRIGHT_FROM="$HOME/tradex/package.json"
cd frontend
npm run trailer:capture   # 1. website captures → public/trailer/site (only when the site changed)
npm run trailer:audio     # 2. soundtrack → exports/trailer/payzen-trailer.wav + public/trailer/audio/payzen-trailer.m4a
npm run trailer:render -- --workers 4   # 3. 3000 frames → exports/trailer/payzen-wallet-trailer-1080p60.mp4 (H.264 High, CRF 16, AAC 256k), ~5 min here
```

The renderer splits the film into one contiguous segment per worker (each its own browser page and ffmpeg), captures JPEG q95 frames, then joins the segments without re-encoding and adds the audio. PNG capture was tried first and was ~30× slower overall on this machine (PNG encoding dominated).

Useful while editing: `npm run trailer:render -- --stills 3.9,24,47.5` writes PNG stills, and `--from 19 --to 31` renders one scene silently.

## Limitations

- The phone demo is a recreation of the app's screens in the DOM, built from the app's own tokens and layout, not a screen recording of the native app. Values are sample data and the transfer is simulated; the film says so on screen.
- In the real app, confirmations take as long as the chain does; the status screen is time-compressed here.
- The security scene shows only what the app implements (biometric-gated signing, keys kept on the device, intent check before signing). It makes no certification or audit claims.
