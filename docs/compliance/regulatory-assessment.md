# Regulatory assessment

Phase 7, 2026-12-09. **This is an engineering assessment to prepare for legal review, not legal
advice.** No lawyer has reviewed it. No regulator has been contacted, and PAYZEN holds no
registration, licence or approval anywhere. Sources were read on 2026-12-09. Every statement about
the law must be checked against the primary text by counsel ([external-legal-review.md](external-legal-review.md)).

India is assessed in most detail because the project is developed there. It is **not assumed** to
be the only jurisdiction: an app-store or web release reaches users wherever it is offered.

## What PAYZEN does (facts that decide classification)

| Fact | Source |
| --- | --- |
| **Non-custodial.** Private keys and recovery phrases exist only on the user's device (web vault in IndexedDB, mobile SecureStore). The backend stores none and cannot sign | [../audit/wallet-security-review.md](../audit/wallet-security-review.md) |
| The backend **prepares unsigned transactions**, receives transactions the user has signed, **broadcasts** them to public networks, and tracks their status | `transactions` module |
| Swaps and bridges are quoted and routed through LI.FI, a third party. PAYZEN adds no fee in code | `swaps/swap-provider.ts` |
| Payment requests, payment links, address book, recurring payments (each run needs manual approval) | `payments` module |
| No real fiat on-ramp or off-ramp, card, bank account or stored value. The web app has buy/sell screens (INR/USD, Apple Pay option) that run **only against a built-in simulator**; connecting a real provider is a code change (`frontend/src/lib/payments/index.ts`) | `frontend/src/lib/payments/`, `components/trade/` |
| Accounts need an email address. **No KYC** (no name, ID, address proof or phone) | `prisma/schema.prisma` |
| **Testnets only.** `ALLOW_MAINNET=false`; mainnet networks are refused at the API and the clients | `config/env.ts`, client chain pins |
| No company, revenue model, marketing or public release exists in the repository | — |

## India

| Regime | What it says (as reported, verify) | Does it apply to PAYZEN? | Type |
| --- | --- | --- | --- |
| **PMLA 2002**: VDA service providers as reporting entities. Notification S.O. 1072(E), 7 March 2023 | Persons who, **for or on behalf of another person** in the course of business, exchange VDAs and fiat, exchange VDAs, **transfer VDAs**, provide **safekeeping or administration** of VDAs or instruments enabling control over them, or provide related financial services, must register with FIU-IND and follow KYC, record-keeping and reporting duties. FIU-IND AML/CFT guidelines for VDA SPs were reported updated on 8 January 2026. Enforcement against unregistered offshore platforms has been reported. | **Unclear: counsel decision L-1.** Custody: no. "Transfer on behalf of another person": PAYZEN prepares and broadcasts but cannot initiate or sign. Swaps routed through a third party may be read as facilitation | Legal requirement **if** in scope |
| **DPDP Act 2023 + DPDP Rules 2025** (notified 13 Nov 2025, phased) | Consent and notice, purpose limitation, security safeguards, breach notification to the Data Protection Board and affected people, erasure, grievance redress. Most obligations reported to apply from 13 May 2027; consent-manager provisions from 13 Nov 2026 | **Yes**, for any personal data of people in India (email, IP prefixes, device data) | Legal requirement. See [data-protection-assessment.md](data-protection-assessment.md) |
| **CERT-In directions**, 28 April 2022 (IT Act s.70B) | Report specified incidents within **6 hours**; keep ICT logs for **180 days** in India; synchronise clocks; VASPs, exchanges and **custodian** wallet providers keep KYC and transaction records for 5 years | 6-hour reporting and 180-day logs: **likely**, as they apply broadly to body corporates (L-3). 5-year KYC: targets VASPs and custodians, depends on L-1 | Legal requirement for in-scope entities |
| **IT Act 2000** and intermediary rules | Reasonable security practices; intermediary due diligence if PAYZEN hosts user content (profiles, payment-link labels, notes) | Partly: user-entered text exists | Counsel to confirm (L-6) |
| **Income tax**: 30% on VDA income and 1% TDS on VDA transfers (Finance Act 2022; Income-tax Act 1961 s.115BBH / s.194S, renumbered by the Income-tax Act 2025 from 1 April 2026) | Tax on users' gains; TDS falls on the person paying consideration for a VDA transfer, usually the exchange | Probably not a PAYZEN duty as a non-custodial tool without consideration flows. Not built (L-5) | Tax adviser |
| **RBI / Payment and Settlement Systems Act 2007; FEMA** | Payment systems and cross-border money movement | Not today (no fiat). Applies if fiat is added | Legal requirement if fiat is added |
| **ASCI guidelines for VDA advertising** (2022) | Mandatory risk disclaimer in ads for crypto products | When PAYZEN advertises. Text not verified for this document | Industry code; verify |

## Other jurisdictions

PAYZEN does not geo-block. Before a public release, decide where it is offered (L-2).

| Jurisdiction | Main question | Note |
| --- | --- | --- |
| EU | MiCA: crypto-asset service provider authorisation; the Transfer of Funds Regulation (EU 2023/1113); GDPR | MiCA is reported to exclude providers of non-custodial wallet software; swap and transfer services are grey zones. **GDPR applies** if PAYZEN offers its service to people in the EU |
| United States | FinCEN money-transmitter rules (2019 guidance treats unhosted-wallet software as generally outside them); state money-transmission laws; OFAC sanctions | Sanctions apply to US persons whatever the classification |
| United Kingdom | FCA cryptoasset registration (MLRs); **financial promotions regime** for cryptoassets (from October 2023) | Promotions rules can apply to marketing aimed at UK consumers even without a UK entity |
| FATF standard | Recommendation 15 and the 2021 guidance: software providers that do not take part in transfers are generally not VASPs | Not law; shapes national rules |
| App stores | Apple and Google crypto-wallet policies (licensing in some regions for exchange features) | Platform rule, not law; blocks distribution if missed |

## What is a legal requirement today, and what is a recommendation

**Legal requirements (if PAYZEN operates as a business):**

1. Data protection law where users are (DPDP in India; GDPR if offered in the EU): notice, lawful
   basis or consent, security, breach handling, erasure. **Gaps:** the privacy policy is a
   placeholder; personal-data scrubbing after deactivation is not built.
2. CERT-In incident reporting within 6 hours and 180-day log retention, if the operating entity is
   in scope (L-3). **Gap:** the documented log retention target is 30 days.
3. Sanctions law applies to the operating entity and its owners wherever they are (L-4).

**Requirements only if counsel concludes PAYZEN is a VDA service provider (L-1):** FIU-IND
registration before offering service to people in India, KYC, record-keeping, suspicious
transaction reporting, a designated director and principal officer, travel-rule handling. **None of
this is built.** If PAYZEN is in scope, it must not launch to Indian users until registered.

**Recommendations (not legal requirements found):**

- Screen destination addresses against public sanctions lists before preparing a transfer, even if
  not a VASP.
- Risk disclaimers in the app, independent of advertising codes.
- Terms of service that state clearly that PAYZEN is non-custodial and cannot reverse transactions.
- Keep mainnet off until the decisions in [external-legal-review.md](external-legal-review.md) are made.

## Data minimisation note

Compliance does not mean collecting more. Do not add KYC fields, phone numbers or identity
documents unless counsel concludes a regime requires them. Collecting identity data "to look
compliant" creates DPDP and breach risk with no legal benefit.

## Sources (read 2026-12-09)

- FIU-IND downloads page (notification S.O. 1072(E), AML/CFT guidelines for VDA SPs): fiuindia.gov.in/files/Downloads/Downloads.html
- Secondary summaries of the VDA SP regime and 2026 guideline update: zigram.tech, cavalier.in
- DPDP Rules 2025 timeline: dpdp-compliance.in; Wikipedia, "Digital Personal Data Protection Rules, 2025"
- CERT-In directions of 28 April 2022 (FAQs and analyses): KPMG, Internet Society
- Non-custodial treatment under FATF, MiCA and FinCEN: elliptic.co, turnkey.com

Secondary sources are not authoritative. Counsel should rely on the gazette notifications and
regulator publications.
