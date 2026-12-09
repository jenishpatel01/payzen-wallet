# External legal review: questions and inputs

Phase 7, 2026-12-09. What qualified counsel must decide before PAYZEN handles real funds or is
offered publicly. **No counsel has been engaged and none of these questions has been answered.**
Nothing in this repository is a legal opinion, a registration or a regulatory approval.

Mainnet stays off (`ALLOW_MAINNET=false`) until the blocking decisions below are made.

## Decisions

| ID | Question | Why it matters | Blocks |
| --- | --- | --- | --- |
| L-1 | Is PAYZEN, or its operating entity, a **VDA service provider** under the PMLA notification of 7 March 2023? In particular, does preparing unsigned transactions, broadcasting user-signed transactions, and routing swaps through LI.FI amount to "transfer" or "exchange" of VDAs "for or on behalf of another person"? | If yes: FIU-IND registration before serving Indian users, KYC, records, reporting, designated officers | Mainnet; public launch in India |
| L-2 | In which countries will PAYZEN be offered, and should others be blocked? | Decides which regimes apply (MiCA/GDPR, UK promotions, US state law) | Public launch |
| L-3 | Is the operating entity in scope of the **CERT-In directions** (6-hour incident reporting, 180-day logs in India, clock sync)? | Log retention target is 30 days today; no reporting contact exists | Production |
| L-4 | Sanctions obligations of the entity and its owners; is address screening required or only advisable? | No screening exists | Mainnet |
| L-5 | Any tax withholding or reporting duty (e.g. TDS on VDA transfers) for a non-custodial tool that receives no consideration? | Not built | Mainnet |
| L-6 | Intermediary status under the IT Act for user-entered text (profiles, payment-link labels, notes) | Takedown and grievance duties | Public launch |
| L-7 | Where may personal data be stored and processed (hosting region, processors abroad)? | DPDP cross-border rules; GDPR if EU users | Production |
| L-8 | Lawful basis / consent design under DPDP (and GDPR if applicable) for each purpose in the [data inventory](data-protection-assessment.md) | Notice and consent text | Public launch |
| L-9 | Children: age restriction or verifiable parental consent | DPDP s.9; no age check today | Public launch |
| L-10 | Retention periods for audit logs, security events and financial records after account erasure | Scrubbing job design (DP-2, DP-8) | Production |
| L-11 | Terms of service and privacy notice text (replacing the placeholders at `/legal/terms` and `/legal/privacy`) | Placeholders must not reach users | Public launch |
| L-12 | Advertising and app-store wording: ASCI VDA guidelines, UK financial promotions, Apple/Google crypto policies | Marketing and distribution | Marketing; store release |
| L-13 | Whether connecting a real fiat on/off-ramp partner to the existing (simulated) buy/sell screens changes any of the above, and what the partner contract must cover | Payments regulation | Fiat feature |
| L-14 | Corporate structure: which entity operates PAYZEN and where | Every question above depends on it | Everything |
| L-15 | WalletConnect Community License (mobile `@walletconnect/*`, `@reown/walletkit`): accept and track the 500 MAU / 2.5M RPC calls a month thresholds, buy a commercial licence, or replace it (Phase 5 F-21, [../security/security-findings.md](../security/security-findings.md)) | Source-available licence with usage thresholds and an IP assignment for modifications | Public mobile release |

## What to give counsel

- [regulatory-assessment.md](regulatory-assessment.md): product facts and the regimes considered.
- [data-protection-assessment.md](data-protection-assessment.md): data inventory, processors, rights support.
- [operational-controls.md](operational-controls.md): what exists and what doesn't.
- [../audit/system-architecture.md](../audit/system-architecture.md) and
  [../audit/wallet-security-review.md](../audit/wallet-security-review.md): evidence that the service
  is non-custodial.
- A demo on testnets.

## Recording the answers

For each decision, record in this file:

- the date
- the counsel (firm or person, as they agree to be named)
- the conclusion
- any conditions
- the changes it requires, linked to issues or PRs

Until a row has that, treat the question as open.
