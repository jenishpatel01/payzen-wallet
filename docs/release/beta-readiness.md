# Beta readiness

Assessment of PAYZEN for a **controlled private beta**: invited testers, testnets only,
`ALLOW_MAINNET=false`. Written at the end of Phase 6 (2026-12-08). Update it as blocking items close,
and record the evidence each time.

## Verdict: not ready for a private beta yet

The product works end to end in the lab, and the browser E2E proves sign-up, wallet creation,
recovery, refusals and data handling on every pull request. Native-coin transfers have now been
confirmed on three live testnets from a developer machine. **But nothing is hosted, nobody would be
alerted if it broke, and the mobile app has never run on a phone.** The beta can start once the open
blocking items below are closed. None of them needs new product code. They need accounts with hosting
and monitoring providers, a phone, and people.

### Blocking

| # | Item | Why it blocks | How to close it |
| --- | --- | --- | --- |
| B1 | ~~No transfer confirmed on a live testnet through PAYZEN~~ **Closed 2026-12-08** | Was: transaction workflow unverified | One native transfer each on Ethereum Sepolia, TRON Nile and Solana Devnet, run locally ([testing.md](../testing.md#live-testnet-transfers-2026-12-08)). Still to do on staging, from the app screens, as part of the [release checklist](release-checklist.md) |
| B2 | No staging environment | Nothing above can run anywhere real; no release can be rehearsed | [production-readiness.md](../production-readiness.md#remaining-manual-tasks-outside-the-repository), tasks 2–5 |
| B3 | Monitoring not connected; no alert has reached a person | Monitoring requirement below; testers' problems would go unnoticed | Connect metrics, alerts and logs; send one test alert to the on-call person |
| B4 | Rollback and restore not rehearsed on hosted infrastructure; no way to stop transactions decided | Recovery procedure unverified | [rollback-plan.md](rollback-plan.md#6-rehearse-before-the-beta) |
| B5 | Mobile app never run on a physical phone, including restore from the phrase | Mobile recovery workflow unverified | Preview build on one iPhone and one Android phone: create, back up, restore, send |
| B6 | No on-call person, feedback channel, or owner approval to invite testers | Testers need somewhere to report, and someone to answer | Name people; set up the channel in [Beta feedback](#beta-feedback); record the approval |
| B7 | ~~Phase 6 pull requests not merged~~ **Closed 2026-12-08** | Was: fixes and evidence lived on branches | [#14–#22](#phase-6-pull-requests) merged; CI on `main` passed, including the browser E2E |

### Not blocking for a testnet beta (blocking before mainnet or real funds)

Independent security review and penetration test, legal and compliance review, admin four-eyes
approval and admin MFA, balance quorum across providers, a sustained live run of the indexer. See
[production-readiness.md](../production-readiness.md#must-be-true-before-any-real-funds-or-mainnet).

## Critical user journeys

"CI" means the browser E2E job ([PR #20](https://github.com/jenishpatel01/payzen-wallet/pull/20)):
a production web build, the API from the same commit, PostgreSQL, and a local chain stub that holds
no funds and refuses broadcasts. It passed 47/47 locally and on GitHub Actions.

| Journey | Web | Mobile | Status |
| --- | --- | --- | --- |
| Sign up with an email code, sign in, sign out | CI | Unit tests (session store) | Web verified; email delivery by a real provider not verified |
| Wrong password; no session issued | CI | — | Verified (web) |
| Two-step verification: enrol, backup codes, sign-in on a new device | CI | — | Verified (web) |
| Create a wallet; phrase shown once and confirmed; encrypted vault; phrase never sent or stored in plain text | CI | Unit tests (keyring) | Verified (web); mobile not on a device (B5) |
| **Recovery:** restore from the phrase on a new device re-attaches the same wallet | CI | — | Verified (web); mobile not on a device (B5) |
| Receive: the wallet's real address | CI | — | Verified (web) |
| Send: refusals (unfunded, malformed address, unknown network, mainnet, zero, someone else's account, no CSRF token) | CI and API tests | Unit tests (intent checks) | Verified |
| **Send: sign, broadcast, confirm on a live testnet** | Not from the screens | Signing code run by a script; not on a device | Verified through the API for native coins on 3 testnets; tokens and the other 6 testnets not |
| Transaction tracking: confirmed, failed, dropped, replaced, rebroadcast | API tests against stub nodes ([PR #14](https://github.com/jenishpatel01/payzen-wallet/pull/14)) | — | Confirmed verified live on 3 testnets; failed, dropped, replaced and rebroadcast against stubs only |
| Payment request; duplicate submit creates one | CI | — | Verified (web) |
| Ownership proof (sign a message) | CI | — | Verified (web) |
| **Data integrity:** constraints, monitor claim, no older balance over a newer one | API integration tests ([#15](https://github.com/jenishpatel01/payzen-wallet/pull/15), [#16](https://github.com/jenishpatel01/payzen-wallet/pull/16)) | — | Verified in the lab |
| Backup and restore | Workflows, run locally in Phase 4 | — | Not on hosted infrastructure (B4) |

## Known bugs

No open bugs are tracked in GitHub issues at the time of writing. Phase 6 found and fixed these
(each fix is in its pull request, with a test):

- A burst of sign-ins exhausted the database connection pool. The API answered unrelated requests
  with `500 INTERNAL`, and waits reached a minute (#16).
- Two overlapping balance refreshes could store an older reading over a newer one (#16).
- Header menus shifted every app page on load (CLS 0.11–0.15) (#18).
- Several accessibility failures (#19).

Behaviour that is deliberate but may surprise testers is listed in
[known-limitations.md](known-limitations.md#for-testers).

## Performance baselines

Lab figures on one 0.5-CPU / 512 MB API instance, web Lighthouse runs and the mobile bundle size are
in [performance-baselines.md](performance-baselines.md). In short: reads hold at 120 active users,
and sign-in is the limit (about 2 per second per 0.5 CPU, with busy refusals beyond that).

## Supported devices

| Platform | Scope | Tested |
| --- | --- | --- |
| Web | Current Chrome, Edge, Firefox and Safari, desktop and mobile. The page needs a browser that enforces a nonce-based CSP with `strict-dynamic` | Chrome only (desktop, and mobile emulation in Lighthouse). Other browsers not tested |
| iOS | iPhone (`supportsTablet: false`); minimum iOS version is Expo SDK 58's | Simulator and device testing not done (B5) |
| Android | Phones; minimum version is Expo SDK 58's | Not tested on a device (B5) |

## Supported networks

All **testnet only**. Mainnets are defined but disabled (`ALLOW_MAINNET=false`). Labels follow
[blockchain.md](../blockchain.md): a network is called "supported" only after a live transaction
through PAYZEN. Ethereum Sepolia, TRON Nile and Solana Devnet have had one native transfer each
([testing.md](../testing.md#live-testnet-transfers-2026-12-08)); the other six have not, and the
labels in the app are unchanged.

| Network | Family | State |
| --- | --- | --- |
| Ethereum Sepolia, Base Sepolia, Arbitrum Sepolia, OP Sepolia, Polygon Amoy, BNB Testnet, Avalanche Fuji | EVM | Implemented; live read-only check passed (2026-12-03) |
| TRON Nile | TRON | Implemented; live read-only check passed |
| Solana Devnet | Solana | Implemented; live read-only check passed; signing in the mobile app only |

## RPC provider limitations

- **Balances come from one provider per network.** Receipts, TRON transaction info and block hashes
  are cross-checked when two or more providers are configured (`payzen_rpc_quorum_capable` = 1). The
  beta should run with two providers per network (release checklist).
- **Free tiers rate-limit.** At beta scale, provider limits, not the API, are the likely bottleneck
  for balance refreshes. Every network a wallet uses is read on each refresh.
- **Failures are reported, not hidden.** If a network can't be read, the refresh reports it as
  failed (`RPC_UNAVAILABLE` or `READ_FAILED`), and the balance keeps its last reading with the block
  and time it was read at. It is never replaced with zero. An approval scan reports unreachable
  networks as unchecked. Providers that disagree are counted in `payzen_rpc_disagreements`.
- **No RPC provider is configured on any hosted environment yet** (B2).

## Recovery procedures

- **Users:** restore from the 12-word phrase on a new device (verified on web, B5 for mobile); end old
  sessions in Security → Devices; use backup codes when the authenticator is lost. Support content:
  `/support`.
- **Operations:** [rollback-plan.md](rollback-plan.md) for bad releases,
  [backup-and-recovery.md](../backup-and-recovery.md) for data,
  [operations.md](../operations.md#incident-response) for incidents.

## Release requirements

[release-checklist.md](release-checklist.md): what must be true before the first beta release and for
every release after it.

## Rollback conditions

[rollback-plan.md](rollback-plan.md#1-decide-quickly). Any wrong balance, wrong status, or a signing
request that differs from the review means stopping transactions first.

## Monitoring requirements

What exists in the repository (validated in CI by promtool and amtool) and must be connected before
the beta:

| Signal | Source | State |
| --- | --- | --- |
| API latency and errors by route and code | `payzen_http_*` metrics, alert rules, Grafana dashboard | In repo, not connected (B3) |
| Web availability | Uptime check on `app` | Not set up |
| Database health and pool use | readiness check; `payzen_db_pool_connections` ([#16](https://github.com/jenishpatel01/payzen-wallet/pull/16)) | In repo, not connected |
| Redis health | readiness check | In repo, not connected |
| RPC provider health and quorum | `payzen_rpc_*` metrics and alerts | In repo, not connected |
| Transaction processing | monitor lag and status metrics, alerts | In repo, not connected |
| Background jobs | job run and failure metrics, backup heartbeat | In repo, not connected |
| Sign-in saturation | `payzen_password_hash_slots`, alert `PayzenSignInsRefusedBusy` ([#16](https://github.com/jenishpatel01/payzen-wallet/pull/16)) | In repo, not connected |
| Error tracking | Sentry in the API when `SENTRY_DSN` is set | API ready; **web and mobile crash reporting not integrated** |

The details are in [monitoring.md](../monitoring.md) and [logging.md](../logging.md). None of this
is active anywhere yet.

## Beta feedback

**State: designed, not built.** For a small invited beta, a simple channel is enough. Before inviting
anyone:

1. **One private channel** (a form, or an email alias that lands in a tracker). Testers report what
   they did, what they expected, what happened, the time, web or phone (app build number), the
   network, and the transaction hash if there is one.
2. **The error reference.** Every API error carries a `requestId`, and the API logs it with the
   request. Show it in error messages and ask testers to include it, so a report links straight to
   the logs and to Sentry.
3. **Never collected:** recovery phrases, passwords, verification or authenticator codes, screenshots
   of the backup screen. The channel's form and the tester instructions say so.
4. **Triage** into GitHub issues labelled `beta`, with a severity. Anything about a wrong balance,
   status or signing request is SEV1 and goes to the rollback plan.
5. **Later:** an in-app "Report a problem" that fills in the build, platform, network and last
   `requestId`.

## Phase 6 pull requests

| PR | Area | CI |
| --- | --- | --- |
| [#14](https://github.com/jenishpatel01/payzen-wallet/pull/14) | Blockchain reliability: dropped, replaced and rebroadcast transactions | green |
| [#15](https://github.com/jenishpatel01/payzen-wallet/pull/15) | Database: monitor claim uses the status index; integrity tests | green |
| [#16](https://github.com/jenishpatel01/payzen-wallet/pull/16) | Backend: bounded password hashing, parallel balance refresh, pool metrics | green |
| [#17](https://github.com/jenishpatel01/payzen-wallet/pull/17) | k6 load profiles and tooling | green |
| [#18](https://github.com/jenishpatel01/payzen-wallet/pull/18) | Web performance: layout shift, charts on demand | green |
| [#19](https://github.com/jenishpatel01/payzen-wallet/pull/19) | Accessibility: WCAG 2.2 AA on scanned routes | green |
| [#20](https://github.com/jenishpatel01/payzen-wallet/pull/20) | Browser E2E in CI with negative and recovery cases | green |
| [#21](https://github.com/jenishpatel01/payzen-wallet/pull/21) | Mobile bundle: Lucide icons per file | green |

This document links to files that arrive with #17 (`ops/load/`) and #18
(`frontend/scripts/perf/`), so merge it after them.
