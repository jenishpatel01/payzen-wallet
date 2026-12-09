# Threat model (Phase 7 update)

The full model (assets, actors, trust boundaries, threat/control table, out-of-scope) is
[../security/threat-model.md](../security/threat-model.md), reviewed for Phase 5 on 2026-12-07. It was
re-read against the code for Phase 7 and still describes the system. This page records what changed.

Diagrams of components and trust boundaries: [system-architecture.md](system-architecture.md#2-components-and-trust-boundaries).

## Changes since Phase 5

| Area | Threat | Phase 7 observation | Finding |
| --- | --- | --- | --- |
| Off-chain signatures (mobile) | A dApp obtains a permit or order signature valid on **mainnet** from a testnet-only app, against a phrase that also holds mainnet funds | The testnet restriction covered transactions only; typed data for chain 1 was signable after a warning | P7-04, fixed |
| Stolen session | Using a session to guess the account password without tripping the lockout | Password change and deactivation didn't count failures | P7-01, fixed |
| Stolen session | Racing the owner's token rotation to keep a second session | Both rotations succeeded | P7-02, fixed |
| Account enumeration | Timing on registration / reset | Registration hashed on both paths; reset and resend send email after responding | P7-03, fixed |
| Compromised swap provider or API | Routing a swap or approval to an attacker's contract | Router and spender pinned per chain in the API and both signers | P7-05, fixed |
| Phished staff account | Suspending users, reading the audit log | Staff routes need TOTP; status changes need a recent sign-in | P7-06, fixed |
| Insider / compromised maintainer account | Pushing unreviewed code to `main` | No branch protection available on the plan; CI still runs | P7-07, open |
| Registry tag replacement | Deploying an image other than the approved one | Tag, not digest; post-deploy release check exists | P7-08, fix proposed |
| Availability | Locking a known user out of password sign-in | 5 wrong passwords per 15 minutes from anyone; trusted devices still sign in, with their own limit | P7-10, fixed for trusted devices |
| Undetected incident | Attack or outage with no one paged | Alert receivers empty; no hosted monitoring | P7-11 |

## New actors considered

| Actor | Capability | Relevant controls |
| --- | --- | --- |
| Malicious dApp requesting off-chain signatures | Arbitrary EIP-712 payloads over WalletConnect | Session limited to testnets; typed-data domain must be a session testnet signable by the build (P7-04); danger warning + acknowledgement; biometrics |
| Swap aggregator (LI.FI) | Returns routes, calldata, spender addresses | Off by default; mainnet-only routing; router and spender must be the pinned LI.FI Diamond (P7-05) |
| GitHub account holder with write access | Push, run workflows | CI on every push; production deploy refuses without required reviewers; environment-scoped secrets (none exist yet) |

## Assumptions an auditor should challenge

1. The same recovery phrase is likely to hold mainnet funds elsewhere: every signature path is
   treated as if real funds were at stake, even on testnets.
2. The web app served from PAYZEN's own origin is trusted (a malicious build defeats client checks);
   the release pipeline is the control, and it is not yet protected by required review (P7-07).
3. RPC providers are untrusted for data but trusted for availability; one provider per network is
   still a single point of failure and of falsehood (F-09).
