# Incident escalation

Who is told what, and by when, during a PAYZEN incident. The general procedure (detect, contain, fix,
communicate, review) is in [../operations.md](../operations.md#incident-response). Security runbooks
are in [../security/incident-response.md](../security/incident-response.md).

**Status 2026-12-09:** roles are defined below. **No person or contact has been assigned to any of
them.** This repository does not and should not contain personal phone numbers. Keep the filled-in
contact sheet in the team's password manager or another place reachable when production is down,
and record here only *where* it is.

Contact sheet location: _not yet created_.

## Severity

| Level | Examples | Response |
| --- | --- | --- |
| **SEV1** | Wrong balance, status or transaction shown or prepared; signing request differs from what the user reviewed; personal data exposed; leaked production secret; full outage; `PayzenRpcDisagreement` not explained | Stop transactions, page the incident lead immediately, all hands |
| **SEV2** | Partial outage; confirmations delayed (> 15 min); backups failing; a security alert that could be an attack | On-call leads; incident lead informed within 30 minutes |
| **SEV3** | Degraded single feature, ticket alerts, no user impact yet | On-call handles in working hours |

When unsure, pick the higher level. Downgrading later is cheap.

## Roles

| Role | Does | Assigned |
| --- | --- | --- |
| On-call engineer | First response, containment, rollback | Not assigned |
| Backup on-call | Takes over if the on-call doesn't acknowledge within 15 minutes | Not assigned |
| Incident lead | Owns SEV1/SEV2: decisions, timeline, who does what | Not assigned (the project owner until others exist) |
| Communications | User-facing status messages; tester notices | Not assigned |
| Privacy / legal contact | Decides on breach notifications; talks to counsel | Not assigned; counsel not engaged ([../compliance/external-legal-review.md](../compliance/external-legal-review.md)) |

One person may hold several roles in a small team; write down which.

## Escalation path

1. Alert → on-call (page). No acknowledgement in 15 min → backup on-call.
2. SEV1, or SEV2 lasting more than 30 minutes → incident lead.
3. Personal data or a secret involved → privacy / legal contact, **immediately** (reporting clocks
   may already be running, see below).
4. A provider is the cause → provider support through their documented support route (dashboard
   ticket or status page). Record the ticket id in the incident note.

## External reporting clocks

Applicability depends on counsel's answers (L-3, L-7). Plan for the shortest one until then.

| Regime | Trigger | Deadline (as reported, verify) |
| --- | --- | --- |
| CERT-In directions (India) | Specified cyber security incidents | **6 hours** from noticing |
| DPDP Rules 2025 (India) | Personal data breach | Board and affected people without delay; detailed report within 72 hours |
| GDPR (if EU users) | Personal data breach | Supervisory authority within 72 hours; people without undue delay if high risk |
| App stores, partners | Per agreement | Per agreement |

Reporting routes and templates are **not prepared**. Preparing them is part of gate O-14 in
[production-readiness.md](production-readiness.md).

## Communicating with users

- Testnet beta: message testers through the beta channel ([../release/beta-readiness.md](../release/beta-readiness.md#beta-feedback)).
- Say what is affected, what users should do (usually: don't send, wait), and when the next update
  comes. Never ask users for recovery phrases or keys. PAYZEN never needs them.
- After a SEV1/SEV2: a short written summary to affected users.

## After the incident

Review within a week: timeline, root cause, what detected it, what slowed the response, actions with
owners. Add a test or an alert so it can't recur silently. Keep the note with the incident records.
