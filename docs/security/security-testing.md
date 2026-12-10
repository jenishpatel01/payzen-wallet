# Security testing

What PAYZEN's automated tests prove about security, how to run them, and what was reviewed by hand
without a test. This is internal engineering work, not an independent penetration test.

## Running the security tests

```sh
cd backend
npm run db:local -- start          # local PostgreSQL on 5433 (or point TEST_DATABASE_URL elsewhere)
npx vitest run test/integration/authorization-matrix.test.ts \
  test/integration/auth.test.ts test/integration/mfa.test.ts \
  test/integration/session-security.test.ts test/integration/mobile-session.test.ts \
  test/integration/wallets-security.test.ts test/integration/risk-engine.test.ts \
  test/unit/risk-engine.test.ts
```

The full suite (`npx vitest run`) runs these too; CI runs it on every pull request.

## Negative authorization (IDOR) matrix

`backend/test/integration/authorization-matrix.test.ts`. Alice owns one of every user-owned record:
wallet, account, transaction, prepared intent, payment request, payment link, saved recipient,
recurring rule, connected app, session, device, security event, notification, token approval,
swap quote and swap order. Bob is an ordinary signed-in user.

| Check | Property |
| --- | --- |
| 29 routes with an id in the path, 12 body fields that name an account, intent, quote or request | Bob gets **404** with Alice's id, and the error body is identical (apart from the request id) to the one for a random UUID: no existence oracle |
| After all 41 attempts | Everything Alice owns is byte-for-byte unchanged in the database |
| 13 list endpoints | Bob's responses contain none of Alice's ids |
| Admin routes | 403 for a normal user; Alice's status unchanged |
| Malformed ids (`1`, `1 OR 1=1`, `../admin`, 500 characters) | Rejected (400/404/422) without SQL, Prisma or stack text in the body |

One route answers differently, by design: `POST /notifications/:id/read` is a user-scoped update
that returns `200 {updated: 0}` for a foreign id, a random id and one's own already-read
notification alike. It is listed in `NOT_404` with that reason and still has to match the random-id
response and leave Alice's data unchanged.

The matrix was checked against a deliberate regression: dropping `userId` from the saved-contact
update query makes two tests fail (the route's 404 check and the "changed nothing" check).

Adding a route that takes an id: add it to `ID_ROUTES` or `BODY_ROUTES`. A route missing from
the matrix is not covered.

## Error leakage

Same file, second block:

- An unexpected exception whose message holds a DSN with a password and a file path yields
  `500 {code: "INTERNAL", message: "Something went wrong", requestId}` and nothing else.
- Malformed JSON gives 400 `BAD_REQUEST` without echoing the body.
- Unknown fields (e.g. a `privateKey` field) are rejected with 422 without echoing their value.

Logs redact cookies, authorization headers and any key matching passwords, secrets, tokens, OTPs,
codes, seeds, mnemonics, phrases, private keys and signatures (`src/common/redact.ts`,
`src/common/logging.ts`).

## Manual review (no dedicated test)

Reviewed on `phase-5/api-security-hardening`, 2026-12-08, by reading the code.

| Area | Finding |
| --- | --- |
| **SSRF** | No route accepts a URL the server fetches. Outbound requests go to fixed or operator-configured endpoints only: RPC (`RPC_URLS_*`), TronGrid, LI.FI (`https://li.quest/v1`, when `SWAP_PROVIDER=lifi`; user input only in the URL-encoded query string), Resend, Expo push, Sentry. The connected-apps `url` field is stored and displayed, never fetched. See F-16. |
| **CSRF** | Browser sessions use an `HttpOnly` cookie (`__Host-` prefixed when `COOKIE_SECURE`) plus a session-bound token that unsafe requests must echo in `X-CSRF-Token`; unknown `Origin` headers are refused, including on public routes (login CSRF). Non-JSON unsafe bodies get 415, which forces a CORS preflight cross-site. Bearer tokens (mobile) aren't sent ambiently and skip the CSRF token. Tested in `auth.test.ts`, `session-security.test.ts`, `mobile-session.test.ts`. |
| **XSS** | The API serves JSON only (CSP `default-src 'self'` covers the non-production Swagger UI). In the web app, React escapes output; the two `dangerouslySetInnerHTML` uses inject compile-time constants (theme/intro boot script, the 404 page's CSS), never user data. |
| **SQL injection** | Prisma queries plus tagged-template `$queryRaw` (parameters bound). The one `$executeRawUnsafe` in application code, the retention job, interpolates only table names and conditions from the constant `RETENTION_RULES`; the cutoff and batch size are bound parameters. See F-18. |
| **Webhooks** | None exposed. See F-17. |
| **Idempotency** | `POST /transactions/submit` and `POST /payments/requests` accept an optional `Idempotency-Key`; reuse with a different body gives 422, a concurrent duplicate 409. Independently of the header, a prepared intent can be submitted only once. Tested in `transactions.test.ts` and `payments.test.ts`. |
| **RPC responses** | Each endpoint's `eth_chainId` must match the network before it is used; one that doesn't is marked misconfigured and skipped. With two or more endpoints, transaction receipts and canonical block hashes need two agreeing answers; a disagreement raises `InconsistentRpcError` and is logged rather than resolved by picking one (`provider-pool.ts`). Other reads, balances included, use one healthy endpoint with failover; with a single endpoint configured, `health()` reports `quorumCapable: false`. A signed transaction is decoded and compared with the prepared one (chain id, to, value, data, nonce) before broadcast. |
| **Request limits** | JSON bodies only, max 64 KB; ids validated as UUIDs; rate limits on authentication, MFA and transaction-submit routes (see [authentication.md](authentication.md)). |

## Security CI

| Check | Where | Blocks a merge when |
| --- | --- | --- |
| Backend, web, mobile tests (including everything above) | `ci.yml` | any test fails |
| `npm audit --omit=dev` per package (API, web, mobile) | `ci.yml` | a high or critical advisory in production dependencies |
| Trivy, API, migrate and web images | `ci.yml` | a fixable critical OS or library vulnerability |
| gitleaks, full history | `secret-scan.yml` | a possible secret in any commit |
| promtool, amtool | `ci.yml` | alert rules or their tests fail, including the security alerts |
| **Semgrep** (`p/javascript`, `p/typescript`, `p/react`, `p/nodejsscan`) | `security-scan.yml` | an ERROR-severity finding in `backend/src`, `frontend/src` or `mobile/src` |
| **OSV-Scanner**, all three lockfiles, dev dependencies included | `security-scan.yml` | any known advisory (there are no exceptions today) |
| **License policy** | `security-scan.yml` | a package whose license isn't allowed by `ops/security/license-policy.json` and has no documented exception, or an exception that no longer matches anything |

`security-scan.yml` also runs every Monday, because new advisories appear without any code change.
The scanner images are pinned by digest. Semgrep runs with `--metrics=off` and uploads nothing.

Dependabot (`.github/dependabot.yml`) opens weekly update PRs for the three npm packages, the
workflow actions and the digest-pinned base images (`node`, `postgres`, `redis`). They go through
the same checks and are merged by a person.

GitHub's dependency review needs Advanced Security, which this private repository doesn't have.
That job is skipped and says why. CodeQL and push protection are unavailable for the same reason
(F-14).

### Semgrep triage

First run on `phase-5/audit-readiness`, 2026-12-08, Semgrep 1.187.0: 419 files, 42 results.

| Rule | Count | Verdict |
| --- | --- | --- |
| `gcm-no-tag-length` (ERROR) | 1 | **Real.** TOTP-secret decryption accepted truncated GCM tags. Fixed: `authTagLength: 16` plus a test (F-22). |
| `node_secret`, `node_password` (ERROR) | 2 | False positives: the two-factor setup screen copying the user's own setup key, and a password-rule validation message. Marked inline with `nosemgrep` and the reason. |
| `node_insecure_random_generator` (WARNING) | 28 | Not security-relevant. `Math.random()` drives animations (glyph matrix, speed warp), local UI ids (toasts, chat messages, demo stores) and demo-mode placeholder data. The idempotency key and the money card use `crypto.randomUUID()`, with `Math.random()` only as a fallback where it's missing; an idempotency key is a per-user deduplication key, not a secret. |
| `regex_dos` (WARNING) | 9 | False positives: every flagged regex is anchored and built from character classes without nested quantifiers (linear time). |
| `helmet_header_check_csp`, `helmet_header_referrer_policy` (INFO) | 2 | Both headers are set explicitly in `bootstrap.ts`. |

Some rules hit the per-file timeout on a few large React files (`live-send-flow.tsx`, `swap-view.tsx`).
CI raises the timeout to 30 s. Any timeouts that remain are listed in the job log, and those files
aren't fully covered by the affected rules.

### Dependency advisories

One accepted as of 2026-12-10: three `css-what` advisories in `mobile/osv-scanner.toml`, expiring
2027-01-09 (see F-12). Before that, none were accepted (`phase-5/web-hardening`, 2026-12-08).
The last advisories (F-12) were fixed with npm `overrides` in `backend/package.json` and
`mobile/package.json`. Remove an override once the parent package asks for a patched version itself.

If one has to be accepted later, add an `osv-scanner.toml` next to the lockfile with a reason and an
`ignoreUntil` date, and record it in [security-findings.md](security-findings.md).

### License exceptions

`ops/security/license-policy.json` allows permissive licenses, plus MPL-2.0, which is file-level
copyleft and fine for unmodified use. Documented exceptions:
- `busboy`, `streamsearch`: MIT, but missing from the lockfile's license field
- `elkjs`: EPL-2.0, dev only, through Prisma Studio
- the `@img/sharp-*` libvips binaries: LGPL-3.0-or-later, dynamically loaded by Next.js image
  optimization; their notices must ship with the web image
- the WalletConnect / Reown WalletKit packages: a source-available commercial license, open as
  **F-21**

This is an engineering policy, not legal advice.

## Not covered

- No dynamic scanning (DAST) or fuzzing.
- No independent penetration test.
- No broadcast of a transfer, swap or revoke from a UI (no funded testnet wallet), and no run of the
  mobile app on a device. The web and mobile unit tests cover the signing-intent checks.
- The browser test (`frontend/e2e/live-wallet.e2e.mjs`) is run by hand against a production build
  and a running backend; CI doesn't run it.
