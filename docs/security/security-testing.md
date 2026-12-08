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

## Not covered

- No dynamic scanning (DAST) or fuzzing.
- No independent penetration test.
- UI flows (send, swap, revoke) were not exercised end to end in a browser or on a device by these tests; the web and mobile unit tests cover the signing-intent checks.
