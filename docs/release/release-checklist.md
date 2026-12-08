# Beta release checklist

Every beta release is testnets only, for invited testers only, with `ALLOW_MAINNET=false`. The general
deployment checklist is in [operations.md](../operations.md#deployment-checklist); this list adds
what the beta needs on top. Tick an item only with evidence (a CI run, a log, a screenshot), never
from memory.

## Before the first beta release

- [ ] Every item marked **blocking** in [beta-readiness.md](beta-readiness.md) is closed
- [ ] Staging exists and is separate from production: database, secrets, RPC keys, email domain
- [ ] `ALLOW_MAINNET=false` on every environment, and `GET /api/v1/networks` lists no enabled mainnet
- [ ] Two RPC providers per enabled testnet (`payzen_rpc_quorum_capable` is 1 for each)
- [ ] Monitoring connected and one alert delivered to a person ([monitoring.md](../monitoring.md)); uptime checks on `app` and `api`
- [ ] Backups running; one restore drill from a hosted backup passed and logged
- [ ] Rollback rehearsed on staging ([rollback-plan.md](rollback-plan.md#6-rehearse-before-the-beta))
- [ ] A way to stop transactions decided and tested ([rollback-plan.md](rollback-plan.md#2-stop-transactions))
- [ ] On-call person and a backup named for the beta period, with the incident procedure where they can reach it
- [ ] Load profiles re-run against staging (not production) and compared with [performance-baselines.md](performance-baselines.md)
- [ ] Feedback channel set up and tested ([beta-readiness.md](beta-readiness.md#beta-feedback))
- [ ] Testers told in writing: testnet only, no real funds, how to report problems, and that data may be reset
- [ ] Owner approval to invite testers and distribute builds, recorded with the date

## Every beta release

**Code**

- [ ] CI green on the exact SHA: backend, web, browser E2E, mobile, containers, monitoring
- [ ] Migration gate passed; destructive migrations reviewed and carrying the marker
- [ ] No change weakens a test, a threshold or a check without a reason in the PR

**Staging**

- [ ] Release deployed to staging, and `payzen_build_info` shows the SHA
- [ ] Browser E2E run against staging (`node e2e/live-wallet.e2e.mjs --base <staging web>`)
- [ ] On staging, by hand, in one web browser and on one phone, walk the full journey:
  - sign up and create a wallet
  - back up the phrase
  - receive testnet funds from a faucet
  - send a small testnet transfer and see it confirm
  - sign out
- [ ] Mobile preview build installs and signs in against staging
- [ ] `npm run check:live` (read-only RPC check of every enabled testnet) passes

**Production (beta)**

- [ ] Deploy with the full SHA; the workflow confirms the SHA and the smoke checks pass
- [ ] Watch error rate, latency, transaction monitor lag and RPC health for 30 minutes
- [ ] Previous SHA written in the release note, ready for [rollback](rollback-plan.md#3-roll-back-the-api-or-the-web-app)

**Mobile build**

- [ ] Built from the same SHA with the `preview` profile (internal distribution)
- [ ] Shared only with invited testers; build number recorded in the release note

## Release note

- **For testers:** what changed, what to try, and known problems ([known-limitations.md](known-limitations.md)).
- **For the team:** SHA, previous SHA, migrations applied, build numbers, and who approved.
