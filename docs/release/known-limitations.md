# Known limitations (beta)

What PAYZEN does not do, or has not proven, at the start of the beta. Testers should read the first
section; the rest is for the team. Each item links to its detailed documentation.

## For testers

- **Testnets only.** Mainnet is disabled in every environment (`ALLOW_MAINNET=false`). Testnet coins
  have no value. Never send real funds to a PAYZEN address.
- **Real sends are barely proven.** One native-coin transfer each has been confirmed on Ethereum
  Sepolia, TRON Nile and Solana Devnet, run by a script rather than from the app's screens
  ([testing.md](../testing.md#live-testnet-transfers-2026-12-08)). Token transfers and the other six
  testnets have never been sent for real. Report anything about a status or balance that looks wrong.
- **Balances are read on request.** They show when they were read and at which block. To update them,
  pull to refresh (mobile) or press Refresh balances (web). They are not pushed live.
- **A dropped transfer is final in PAYZEN.** If the network hasn't seen a transfer for 30 minutes,
  PAYZEN marks it dropped. In rare cases a node may still mine it later, and PAYZEN doesn't re-check
  dropped transfers ([blockchain.md](../blockchain.md)).
- **Not available:** fiat on- and off-ramps, hardware wallets, NFTs, Bitcoin, Solana signing on the
  web, swap execution on testnets (no liquidity), passkeys.
- **Phones:** the app hasn't been tested on physical iPhones or Android phones yet, nor with
  VoiceOver or TalkBack ([mobile.md](../mobile.md#known-limitations--remaining-production-requirements)).
- **Busy sign-ins:** at a burst of sign-ins, some get "PAYZEN is busy right now. Please try again in a
  few seconds." Waiting a few seconds and retrying works. See Capacity below.
- **English only.**

## Product and security

| Item | State | Detail |
| --- | --- | --- |
| Independent security review and penetration test | Not done | [production-readiness.md](../production-readiness.md) |
| Legal and compliance review (terms, privacy, licensing) | Not done | same |
| Mobile keyring and signing UX review; root/jailbreak policy; certificate pinning decision | Not done | [mobile.md](../mobile.md) |
| Balances come from one provider. Receipts, TRON info and block hashes use quorum when 2+ providers are configured | By design for testnets; must change before mainnet | [blockchain.md](../blockchain.md) |
| Incoming-transfer indexer | Mock-tested and off by default; never run against live testnets for a sustained period | [production-readiness.md](../production-readiness.md) |
| Swaps (LI.FI), market data (CoinGecko), email (Resend), push (Expo) | Implemented, not verified against the live services | [testing.md](../testing.md#not-covered-yet) |
| Admin four-eyes approval, admin MFA | Not built | [production-readiness.md](../production-readiness.md) |
| In-app feedback ("Report a problem") | Not built; beta feedback uses the channel in [beta-readiness.md](beta-readiness.md#beta-feedback) | — |
| Crash reporting in the mobile app and the web app | Not integrated (the API can report to Sentry when a DSN is set) | [beta-readiness.md](beta-readiness.md#monitoring-requirements) |

## Quality

| Item | State |
| --- | --- |
| Browser E2E | One full web journey per CI run, against a local chain stub (no broadcast). No browser E2E against staging yet |
| Mobile E2E | None (no Detox or Maestro suite); unit tests only |
| Accessibility | Automated axe and Lighthouse checks pass on 15 web routes, except two deliberate items in [PR #19](https://github.com/jenishpatel01/payzen-wallet/pull/19). No manual screen-reader pass on web or mobile |
| Web dashboard start-up | About 1.8 s of script at 4× CPU slowdown, mostly React hydration. Reducing it means splitting the dashboard into server and client parts |
| Mobile performance | Bundle measured; cold start, frame rate and memory not measured on a device |

## Operations

| Item | State |
| --- | --- |
| Staging and production hosting, DNS, TLS | Not configured; no accounts exist |
| Monitoring, alerting, log shipping, error tracking | Configured in the repository and verified locally. **Not connected to any service**, so no alert reaches anyone yet |
| Backups and restore drill | Workflows exist and passed locally; no hosted backup or hosted drill yet |
| Production approval gate | Blocked by the repository plan ([deployment-setup.md](../deployment-setup.md#plan-constraint-on-the-production-approval-gate)) |
| On-call rota | Not named |
| Rollback | Written and locally exercised; not rehearsed on hosted infrastructure ([rollback-plan.md](rollback-plan.md)) |

## Capacity

Measured on a developer machine with the API limited to one Starter-sized instance (0.5 CPU,
512 MB). These are lab figures, not hosted capacity. The numbers and the method are in
[performance-baselines.md](performance-baselines.md).

- **Sign-in:** about 2 password checks per second per 0.5 CPU (argon2id at 64 MiB, cost unchanged). A
  burst beyond that is answered with `503 SERVER_BUSY` and `Retry-After` within about 5 s, once
  [PR #16](https://github.com/jenishpatel01/payzen-wallet/pull/16) is merged. Without it, a burst
  causes minute-long waits and database connection failures across the API.
- **Reads:** 120 active users at p95 under 0.6 s, and a 200-user spike with no errors, on one
  instance. Memory stayed flat over 20 minutes at 40 users.
- **Balances:** each refresh reads every network the wallet uses. With PR #16 they are read in
  parallel (365 ms median against a 120–180 ms fake RPC). Real providers are slower and rate-limited.
  At beta scale the providers' free-tier limits, not the API, are the likely bottleneck.
- **Not measured:** more than one API instance, real RPC providers, hosted latency, transaction
  preparation and broadcast under load.
