# Service dependency map

What each PAYZEN component depends on, what breaks when a dependency fails, and the fallback.
**Status 2026-12-09:** none of the hosted services below exists yet ("Configured" column).
Architecture: [../audit/system-architecture.md](../audit/system-architecture.md).

```mermaid
flowchart LR
  subgraph Clients
    W[Web app<br/>Next.js]
    M[Mobile app<br/>Expo]
  end
  API[API<br/>NestJS]
  DB[(PostgreSQL)]
  R[(Redis<br/>optional)]
  RPC[RPC providers<br/>per network]
  MAIL[Email<br/>Resend]
  PUSH[Expo push]
  CG[CoinGecko]
  LIFI[LI.FI]
  WC[WalletConnect relay<br/>Reown]
  S3[(Backup storage<br/>S3-compatible)]
  MON[Metrics / logs / Sentry]
  GH[GitHub Actions + GHCR]
  HOST[Hosting platform]

  W --> API
  W --> CG
  M --> API
  M --> WC
  API --> DB
  API -.-> R
  API --> RPC
  API --> MAIL
  API -.-> PUSH
  API -.-> CG
  API -.-> LIFI
  MON -.-> API
  GH --> HOST
  GH --> S3
  S3 -.- DB
```

Solid lines: needed for the core flow. Dashed lines: optional, or only some features need them.

## Dependencies

| Dependency | Used by | If it fails | Fallback / degradation | Configured |
| --- | --- | --- | --- | --- |
| **PostgreSQL** | API (everything) | API unready (`/health/ready` 503); nothing works | Restore into a new database ([../backup-and-recovery.md](../backup-and-recovery.md)) | No |
| Redis | API rate limiting | Limits fall back to per-instance counting (`PayzenRateLimitFallback`) | Automatic | No (optional) |
| **RPC providers** | API: balances, nonces, fees, broadcast, receipts, indexer | Per network: balances stale, sends refused, statuses stay PENDING (never guessed) | Pool fails over between configured providers; circuit breakers; quorum on receipts when 2+ providers | Public endpoints only |
| Email (Resend) | Sign-up verification, new-device and reset codes, security alerts | New sign-ups can't verify, password resets fail, and new-device sign-ins are blocked when `LOGIN_OTP_NEW_DEVICE` is on; production refuses `EMAIL_PROVIDER=log` | None automatic; switch provider key | No |
| Expo push | Mobile notifications | No push; in-app notifications still work | In-app | No (`PUSH_PROVIDER=none`) |
| CoinGecko | Web server routes (market pages), API market data | Prices missing or marked stale (provenance shown) | Prices shown as unavailable; balances still correct | No key |
| LI.FI | Swaps and bridges | Swap quotes unavailable | Feature unavailable; transfers unaffected | No (not live-verified) |
| WalletConnect relay (Reown) | Mobile dApp connections | dApp sessions can't connect | Feature unavailable; wallet otherwise works | Project id only (public) |
| Backup storage | Backup and Restore drill workflows | Backups fail (`PayzenBackupFailed`) | None; fix within RPO | No |
| Metrics, logs, Sentry | Operations | Blind to problems; the app keeps working | — | No |
| GitHub Actions + GHCR | CI, Release, deploys, backups | No releases or deploys; serving version keeps running | Wait, or deploy a known image by hand through the platform | Yes (CI, Release, GHCR) |
| Hosting platform | API, web | Outage | Same images on another platform; DNS switch ([../operations.md](../operations.md#disaster-recovery)) | No |
| DNS / Cloudflare | Hostnames, TLS | Unreachable | — | No |
| Expo EAS | Mobile builds | No new builds; installed apps keep working | — | Not used for a release yet |

## Single points of failure today

1. **PostgreSQL**: one database per environment; PITR and backups are not configured.
2. **One RPC provider per network** (public endpoints) means no quorum, and one lying or failing
   provider affects that network ([../audit/phase-7-security-assessment.md](../audit/phase-7-security-assessment.md), F-09).
3. **Email** gates sign-up verification, password reset and (with `LOGIN_OTP_NEW_DEVICE`) new-device sign-in, with no second provider.
4. **One person** owns every account and every role ([incident-escalation.md](incident-escalation.md)).

## Contracts and accounts

No contract, account or data processing agreement exists for any service above. Each one must be
created by the project owner. This repository does not create accounts or purchase services. When
they exist, record here for each one: the account owner (role), the support route, the plan and
its limits, and the data processing agreement (see [../compliance/data-protection-assessment.md](../compliance/data-protection-assessment.md)).
