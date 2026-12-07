# PAYZEN security documentation

PAYZEN is a **non-custodial** wallet: recovery phrases and private keys exist only on users'
devices. The backend prepares unsigned transactions, verifies signed ones against the reviewed
intent, broadcasts them and tracks them on chain. It never receives key material.

This folder describes how PAYZEN is protected, what is known to be missing, and how to check it.
It is engineering documentation, **not a certification**. PAYZEN has not been independently
audited or penetration-tested and holds no SOC 2, ISO 27001, PCI DSS or other attestation.

## Documents

| Document | Contents |
| --- | --- |
| [threat-model.md](threat-model.md) | Assets, actors, trust boundaries, threats per component |
| [security-findings.md](security-findings.md) | Phase 5 gap report: every finding, severity, type, status |
| [wallet-security.md](wallet-security.md) | Key storage on web and mobile, signing-intent verification |
| [authentication.md](authentication.md) | Passwords, email codes, TOTP, backup codes, reauthentication, recovery |
| [session-management.md](session-management.md) | Session tokens, rotation, reuse detection, devices, limits |
| [transaction-risk.md](transaction-risk.md) | Risk engine: rules, levels, threat-intelligence providers |
| [blockchain-integrations.md](blockchain-integrations.md) | RPC trust, approvals (ERC-20, NFT, Permit2), Solana, TRON |
| [incident-response.md](incident-response.md) | Security alerts and runbooks |
| [security-testing.md](security-testing.md) | What is tested, how to run it, security CI |
| [audit-readiness.md](audit-readiness.md) | State for an external auditor: scope, evidence, open items |

Earlier material stays where it was: [../security.md](../security.md) (controls table and Phase 1–3
threat notes), [../secrets.md](../secrets.md), [../logging.md](../logging.md),
[../monitoring.md](../monitoring.md).

## Ground rules

1. No key material on the server: no route accepts a phrase or private key; request schemas reject
   unknown fields.
2. The client verifies what it signs. A transaction prepared by the server is checked against what
   the user asked for before the key is used, on web and mobile.
3. The server verifies what it broadcasts. A signed transaction must match the reviewed intent
   field by field; intents are single-use.
4. Risk signals inform, they don't silently block. Uncertain signals are labeled heuristic. No
   threat intelligence is invented: without a configured provider, PAYZEN says so.
5. Secrets never reach logs, bundles or git ([../secrets.md](../secrets.md)).
6. Mainnet stays off (`ALLOW_MAINNET=false`) until [../production-readiness.md](../production-readiness.md)
   is satisfied.

## Reporting a vulnerability

There is no public bug-bounty programme. Report privately to the repository owner through GitHub
(Security → Report a vulnerability, if enabled for the repository) or directly; do not open a
public issue. Include steps to reproduce and the affected commit.
