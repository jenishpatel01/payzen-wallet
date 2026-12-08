/**
 * PAYZEN API load test (k6). Read ops/load/README.md first: it must only ever target a local or
 * dedicated load-test environment seeded by backend/scripts/load/seed.ts, never production.
 *
 *   k6 run -e BASE=http://127.0.0.1:4100 -e PROFILE=baseline -e USERS_FILE=.data/users.json ops/load/api.js
 *
 * PROFILE: baseline | ramp | spike | soak | login | refresh
 *   baseline  10 users for 2 min: the reference numbers
 *   ramp      0 → 120 users over 8 min: where latency starts to bend
 *   spike     10 → 200 users in 15 s, held 1 min, then 3 min back at 10 users, tagged phase=recovery
 *   soak      40 users for 20 min: leaks, pool exhaustion, drift
 *   login     sign-ins per second (argon2id), trusted device so no email code is needed
 *   refresh   balance refreshes (every tracked network over RPC, via ops/load/fake-rpc.mjs)
 *
 * Each virtual user is one seeded account on one phone (bearer session, X-PAYZEN-Client: mobile,
 * no CSRF) behind its own client IP: real users don't share an IP, and the per-IP limit would
 * otherwise measure the rate limiter instead of the API.
 */
import http from "k6/http";
import exec from "k6/execution";
import { check, sleep } from "k6";
import { SharedArray } from "k6/data";
import { Counter, Trend } from "k6/metrics";

const BASE = (__ENV.BASE || "http://127.0.0.1:4100").replace(/\/$/, "");
const PROFILE = __ENV.PROFILE || "baseline";
const data = JSON.parse(open(__ENV.USERS_FILE || ".data/users.json"));
const users = new SharedArray("users", () => data.users);
const PASSWORD = data.password;
// The first half reads; the second half signs in (each sign-in adds a session, and the per-user
// session cap would otherwise sign the readers out).
const half = Math.floor(users.length / 2);

const rateLimited = new Counter("rate_limited");
// 503 SERVER_BUSY: the API refused at once because its password-hash queue was full (fast, by design).
const busy = new Counter("server_busy");
const countRefusals = (r) => {
  if (r.status === 429) rateLimited.add(1);
  if (r.status === 503 && /"SERVER_BUSY"/.test(r.body ?? "")) busy.add(1);
};
const pageTwo = new Trend("history_page2_duration", true);

const read = (stages, extra = {}) => ({ executor: "ramping-vus", exec: "browse", startVUs: stages[0].target, stages, gracefulRampDown: "10s", ...extra });
const LOGIN_RAMP = { executor: "ramping-arrival-rate", exec: "login", startRate: 1, timeUnit: "1s", preAllocatedVUs: 40, maxVUs: 120, stages: [{ duration: "1m", target: 2 }, { duration: "1m", target: 5 }, { duration: "1m", target: 10 }, { duration: "1m", target: 20 }] };
const PROFILES = {
  baseline: { browse: read([{ duration: "2m", target: 10 }]) },
  ramp: { browse: read([{ duration: "30s", target: 10 }, { duration: "3m30s", target: 60 }, { duration: "3m30s", target: 120 }, { duration: "30s", target: 120 }]) },
  spike: {
    spike: read([{ duration: "30s", target: 10 }, { duration: "15s", target: 200 }, { duration: "1m", target: 200 }, { duration: "15s", target: 10 }], { tags: { phase: "spike" } }),
    recovery: read([{ duration: "3m", target: 10 }], { startTime: "2m", tags: { phase: "recovery" } }),
  },
  soak: { browse: read([{ duration: "1m", target: 40 }, { duration: "19m", target: 40 }]) },
  login: { login: LOGIN_RAMP },
  // The same sign-in ramp while 20 users browse: does a sign-in burst slow down or break everyone else?
  mixed: { browse: read([{ duration: "4m30s", target: 20 }]), login: { ...LOGIN_RAMP, startTime: "30s" } },
  refresh: { refresh: { executor: "constant-arrival-rate", exec: "refresh", rate: 2, timeUnit: "1s", duration: "2m", preAllocatedVUs: 20, maxVUs: 60 } },
};

export const options = {
  scenarios: PROFILES[PROFILE],
  // Beta targets, chosen for a wallet UI on one small instance (docs/release/performance-baselines.md).
  // A failed threshold fails the run; it doesn't stop it.
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{kind:read}": ["p(95)<500", "p(99)<1500"],
    "http_req_duration{kind:login}": ["p(95)<2500"],
    "http_req_duration{kind:refresh}": ["p(95)<3000"],
    checks: ["rate>0.99"],
    // Always-true thresholds: they make k6 export per-endpoint and per-phase latency.
    ...Object.fromEntries(
      [
        "GET /auth/session",
        "GET /wallets",
        "GET /notifications/unread-count",
        "GET /transactions",
        "GET /transactions (page 2)",
        "GET /notifications",
        "GET /security/sessions",
        "GET /networks",
        "POST /auth/login",
        "POST /wallets/:id/balances/refresh",
      ].map((n) => [`http_req_duration{name:${n}}`, ["max>=0"]]),
    ),
    "http_req_duration{phase:spike}": ["max>=0"],
    "http_req_duration{phase:recovery}": ["max>=0"],
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)", "max"],
};

// One stable, distinct address per virtual user (10.x.y.z, never routable).
const ipFor = (n) => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
const headersFor = (u, vu) => ({
  Authorization: `Bearer ${u.token}`,
  "X-PAYZEN-Client": "mobile",
  "X-Device-Key": u.deviceKey,
  "X-Forwarded-For": ipFor(vu),
  "User-Agent": "PAYZEN/1.0 (k6 load test)",
  Accept: "application/json",
});

function get(path, headers, name) {
  const r = http.get(`${BASE}/api/v1${path}`, { headers, tags: { name, kind: "read" } });
  countRefusals(r);
  check(r, { [`${name} 200`]: (x) => x.status === 200 });
  return r;
}

export function browse() {
  const vu = exec.vu.idInTest;
  const u = users[(vu - 1) % half];
  const h = headersFor(u, vu);
  // Opening the app: session, wallets, unread badge.
  get("/auth/session", h, "GET /auth/session");
  get("/wallets", h, "GET /wallets");
  get("/notifications/unread-count", h, "GET /notifications/unread-count");
  sleep(1 + Math.random());
  // Activity tab: first page, sometimes the next one.
  const p1 = get("/transactions?limit=20", h, "GET /transactions");
  const cursor = p1.status === 200 ? p1.json("meta.nextCursor") : null;
  if (cursor && Math.random() < 0.3) {
    const p2 = get(`/transactions?limit=20&cursor=${encodeURIComponent(cursor)}`, h, "GET /transactions (page 2)");
    pageTwo.add(p2.timings.duration);
  }
  sleep(1 + Math.random() * 2);
  get("/notifications?limit=20", h, "GET /notifications");
  if (Math.random() < 0.1) get("/security/sessions", h, "GET /security/sessions");
  if (Math.random() < 0.1) get("/networks", h, "GET /networks");
  sleep(1 + Math.random() * 2);
}

export function login() {
  const i = half + (exec.scenario.iterationInTest % (users.length - half));
  const u = users[i];
  const r = http.post(`${BASE}/api/v1/auth/login`, JSON.stringify({ email: u.email, password: PASSWORD }), {
    headers: { "Content-Type": "application/json", "X-PAYZEN-Client": "mobile", "X-Device-Key": u.deviceKey, "X-Forwarded-For": ipFor(100_000 + exec.scenario.iterationInTest), "User-Agent": "PAYZEN/1.0 (k6 load test)" },
    tags: { name: "POST /auth/login", kind: "login" },
  });
  countRefusals(r);
  check(r, { "login signed in": (x) => x.status === 200 && x.json("data.status") === "AUTHENTICATED" });
}

export function refresh() {
  const n = exec.scenario.iterationInTest;
  const u = users[n % half];
  const r = http.post(`${BASE}/api/v1/wallets/${u.walletId}/balances/refresh`, null, { headers: headersFor(u, 200_000 + (n % half)), tags: { name: "POST /wallets/:id/balances/refresh", kind: "refresh" } });
  countRefusals(r);
  check(r, { "refresh 201": (x) => x.status === 201, "every network read": (x) => x.status === 201 && x.json("data.results").every((res) => res.ok) });
}
