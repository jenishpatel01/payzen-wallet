# Transaction risk engine

What PAYZEN tells a user about a transaction before they sign it, and on what basis. Code:
`backend/src/modules/copilot/` (`copilot.service.ts` collects facts, `risk/rules.ts` turns them
into indicators, `risk/threat-intel.ts` is the provider interface). Findings: F-15 in
[security-findings.md](security-findings.md).

## Principles

- **Explain, don't decide.** Every analysis has `blocking: false`. No transaction is refused because
  of a risk signal. The user decides, with the reasons in front of them. Protections that do refuse
  (intent mismatch, single-use intents, signature checks) are separate and based on verified facts
  ([wallet-security.md](wallet-security.md)).
- **Never "safe".** The analysis lists what was found and always states its limits. A low level
  means no rule matched, not that the transaction is safe.
- **Basis on every statement.** `verified` = derived from data PAYZEN checked: decoded calldata,
  contract code on chain, the user's own records. `heuristic` = a pattern that is often, but not
  always, a problem.
- **No invented threat intelligence.** PAYZEN ships no scam lists and no provider. Without a
  provider, the analysis says so (`threatIntel.status: "not_configured"`).

## Levels

| Level | When |
| --- | --- |
| `critical` | Verified facts that together almost always mean loss, or a provider's **confirmed** listing |
| `high` | A verified dangerous permission or loss, or a strong scam pattern |
| `medium` | A permission or call that needs attention; a provider's *suspected* flag |
| `low` | Context only, or nothing matched |

`riskSeverity` has the full scale. `riskLevel` is kept for older clients and caps `critical` at
`high`. Both clients show critical indicators separately ("Critical: …"). Web Safe Mode asks the
user to type SEND for high and critical.

## Rules

Each indicator names the rule that produced it (`rule`). Most also carry a `recommendation`.

| Rule | Indicators | Severity | Basis |
| --- | --- | --- | --- |
| `permission.revoke` | `APPROVAL_REVOCATION` | info | verified |
| `permission.grant` | `UNLIMITED_APPROVAL` / `TOKEN_APPROVAL`, `OPERATOR_APPROVAL_ALL`, `PERMIT2_APPROVAL` (with expiry), `PERMIT_SUBMISSION` | high / medium | verified |
| `permission.to_non_contract` | `UNLIMITED_PERMISSION_TO_WALLET`: an unlimited or collection-wide permission to an address with no contract code that isn't one of the user's own wallets | **critical** | verified |
| | `APPROVAL_TO_EOA`: a limited permission to such an address | high | heuristic |
| `call.transfer_from` | `TRANSFER_FROM` | medium | verified |
| `call.undecoded` | `UNDECODED_CALL` | medium | heuristic |
| `recipient.new` | `NEW_RECIPIENT`: first transfer to the address from PAYZEN | low | verified |
| `recipient.lookalike` | `ADDRESS_LOOKALIKE`: same first and last 4 characters as a contact or past recipient, different in between | high | heuristic |
| `transfer.to_token_contract` | `SEND_TO_TOKEN_CONTRACT` | high | verified |
| `transfer.large_share` | `LARGE_SHARE_OF_BALANCE`: more than 80% of the balance | low | verified |
| `transfer.native_to_contract` | `NATIVE_TO_CONTRACT` | info | verified |
| `threat_intel` | `THREAT_LISTED` (provider says confirmed) | **critical** | verified *by the named provider* |
| | `THREAT_SUSPECTED` (provider says suspected): "This is not a confirmed listing." | medium | heuristic |

Why the critical permission rule is safe to call critical: the contract-code check is a chain read,
and the user's own wallets are excluded. If the code check couldn't run (RPC unavailable), the rule
doesn't fire, and the analysis lists the missing check under limitations.

A rule that throws is reported in `limitations` ("Some checks couldn't run (…), so this review is
incomplete") and never treated as "no risk".

## Threat-intelligence providers

```ts
interface ThreatIntelProvider {
  readonly name: string;          // shown to the user with every signal
  readonly configured: boolean;
  lookup(input: { networkId: string; family: string; addresses: string[] }): Promise<ThreatSignal[]>;
}
// ThreatSignal: { address, category, confidence: "confirmed" | "suspected", description, reference }
```

Bind an implementation to `THREAT_INTEL_PROVIDER` in `copilot.module.ts`. The default is
`NoThreatIntelProvider`. Guarantees of the wrapper (`lookupThreats`):

| Situation | Result |
| --- | --- |
| No provider | `status: "not_configured"`; the analysis says lists were not checked |
| Provider answers | `status: "checked"`. Only signals for the addresses asked about, with a valid confidence, are kept. The analysis adds "Not being listed doesn't mean an address is safe" |
| Provider fails or takes over 2 s | `status: "unavailable"`; the analysis says the lists weren't checked this time. **Never reported as clean** |

Which addresses are sent: the contract called and the recipient or spender. Nothing else (no
user id, email or balances). A provider is an external service: choosing and contracting one is a
manual step, not done in Phase 5.

## API

`POST /copilot/analyze`, and the `analysis` returned by every prepare endpoint (transfer, contract
call, swap, approval revoke), include:

- `riskIndicators[]` (`code`, `severity`, `basis`, `message`, `rule`, `recommendation`)
- `riskSeverity`, `riskLevel`, `riskLevelBasis: "heuristic"`
- `blocking: false`
- `threatIntel: { provider, status, matches }`
- `warnings` (messages of high and critical indicators)
- `limitations`

## Tests

| File | Covers |
| --- | --- |
| `backend/test/unit/risk-engine.test.ts` (13) | Every rule; critical only for unlimited/collection-wide permissions to non-contract, non-own addresses; no permission warnings on revocations; provider confirmed → critical, suspected → medium; failing rule reported; level mapping; provider not configured / irrelevant signals dropped / failure and timeout → unavailable |
| `backend/test/integration/risk-engine.test.ts` (6) | With a stand-in provider: critical listing attributed and explained; suspected stays medium; **preparing a transfer to a listed address still succeeds**; provider down → unavailable, no listing; without a provider → "not configured" |
| `contract-calls`, `transactions`, `wallets-security`, `tron` integration tests | Existing analysis behavior unchanged by the refactor |

Mutation check: reporting a failed provider as "checked", or grading the drainer pattern as high,
fails 3 tests.

## Not implemented

- Transaction simulation (expected balance changes) before signing.
- Contract verification status or age (needs an explorer API key).
- Any threat-intelligence provider; the interface is ready.
