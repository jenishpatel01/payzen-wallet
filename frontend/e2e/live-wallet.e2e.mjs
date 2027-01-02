/**
 * PAYZEN live-mode end-to-end check (browser → web app → real backend).
 *
 * For the Content-Security-Policy checks the web app must be a production build (`npm run build`
 * then `npx next start -p 6969`, same env); against `next dev` those checks are skipped.
 *
 * Runs against a web app started in backend mode and a running backend:
 *   NEXT_PUBLIC_PAYZEN_BACKEND=1 PAYZEN_API_ORIGIN=http://127.0.0.1:4000 npx next dev -p 6969
 *   (backend) npm run dev   with EMAIL_PROVIDER=log, NODE_ENV=development
 *
 *   node e2e/live-wallet.e2e.mjs --backend-log <path to backend stdout log> [--base http://localhost:6969] [--out e2e-shots]
 *
 * Uses system Chrome through playwright-core (PLAYWRIGHT_FROM points at a
 * package.json whose node_modules has playwright-core). The email code is read
 * from the backend's development log, which is the only place dev codes exist.
 * No real funds are involved: a fresh wallet has no balance, so the send test
 * checks that PAYZEN refuses an unfunded transfer instead of faking success.
 */
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const arg = (k, d) => {
  const i = process.argv.indexOf(k);
  return i > -1 ? process.argv[i + 1] : d;
};
const BASE = arg("--base", "http://localhost:6969");
const LOG = arg("--backend-log");
const OUT = arg("--out", "e2e-shots");
if (!LOG) throw new Error("--backend-log is required (backend stdout, where development email codes are printed)");
fs.mkdirSync(OUT, { recursive: true });

const require = createRequire(process.env.PLAYWRIGHT_FROM ?? path.resolve("package.json"));
const { chromium } = require("playwright-core");

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

async function codeFor(email, sinceBytes) {
  for (let i = 0; i < 40; i++) {
    const text = fs.readFileSync(LOG, "utf8").slice(sinceBytes);
    const idx = text.lastIndexOf(`to=${email}`);
    if (idx > -1) {
      const m = text.slice(idx, idx + 2000).match(/\b(\d{6})\b/);
      if (m) return m[1];
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email code for ${email} in the backend log`);
}

/** RFC 6238 code from the base32 setup key, as an authenticator app would compute it. */
function totp(secret) {
  const bits = [...secret.replace(/\s/g, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const email = `e2e+${Date.now()}@payzen.test`;
const accountPassword = "Payzen-E2E-2026!";
const walletPassword = "Wallet-E2E-2026#";
// Set when two-step verification is turned on (9c): the setup key and the 30-second window already used.
let mfa = null;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
await ctx.addInitScript(() => {
  try {
    sessionStorage.setItem("pz-intro-seen", "1");
  } catch {}
});
// Every blocked script, style or request is recorded; the flows below must cause none.
const violations = [];
await ctx.exposeBinding("__cspViolation", (_source, v) => violations.push(v));
await ctx.addInitScript(() => {
  document.addEventListener("securitypolicyviolation", (e) => window.__cspViolation(`${e.violatedDirective} ${e.blockedURI}`));
});
const page = await ctx.newPage();
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(e.message));
const requests = [];
page.on("request", (r) => {
  if (r.url().includes("/api/v1/")) requests.push({ url: r.url(), body: r.postData() ?? "" });
});
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`), fullPage: true });

try {
  // 1. Signed-out users are sent to sign-in
  await page.goto(`${BASE}/dashboard`);
  await page.waitForURL(/\/login/, { timeout: 30_000 });
  check("protected route redirects to sign-in", /next=%2Fdashboard/.test(page.url()), page.url());

  // 1b. Content-Security-Policy: per-request nonce, no inline scripts (production builds only)
  const first = await page.request.get(`${BASE}/login`);
  const second = await page.request.get(`${BASE}/login`);
  const csp = first.headers()["content-security-policy"] ?? "";
  const production = csp !== "";
  if (production) {
    const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";
    const nonceOf = (r) => /'nonce-([^']+)'/.exec(r.headers()["content-security-policy"])?.[1];
    check("script policy has a nonce and no unsafe-inline or unsafe-eval", !!nonceOf(first) && !/unsafe/.test(scriptSrc), scriptSrc.replace(/nonce-[^']+/, "nonce-…"));
    check("each request gets a new nonce", nonceOf(first) !== nonceOf(second));
    const untagged = (await first.text()).match(/<script(?![^>]*\snonce=)[^>]*>/g) ?? [];
    check("every script in the page carries the nonce", untagged.length === 0, untagged.slice(0, 2).join(" "));
    check("the boot script still runs", !!(await page.evaluate(() => document.documentElement.dataset.intro)));
  } else console.log("SKIP  Content-Security-Policy checks (not a production build)");

  // 2. Sign up and verify the email with the real code
  const logStart = fs.statSync(LOG).size;
  await page.goto(`${BASE}/signup`);
  await page.getByLabel(/name/i).first().fill("E2E Tester");
  await page.getByLabel("Email").fill(email);
  await page.locator("#password").fill(accountPassword);
  const terms = page.getByRole("checkbox").first();
  if (await terms.count()) await terms.check();
  await page.getByRole("button", { name: /create account/i }).click();
  await page.waitForURL(/verify-(otp|email)/, { timeout: 30_000 });
  const enter = page.getByRole("button", { name: /enter the code/i });
  if (await enter.count()) await enter.click();
  await page.waitForURL(/verify-otp/, { timeout: 30_000 });
  const code = await codeFor(email, logStart);
  const boxes = page.locator('input[inputmode="numeric"]');
  if ((await boxes.count()) >= 6) for (let i = 0; i < 6; i++) await boxes.nth(i).fill(code[i]);
  else await boxes.first().fill(code);
  const verifyBtn = page.getByRole("button", { name: /verify|confirm|continue/i }).first();
  if (await verifyBtn.isEnabled().catch(() => false)) await verifyBtn.click().catch(() => {});
  await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
  check("email verified with the real code and signed in", true);

  // 3. Create a wallet: real phrase, quiz, wallet password
  await page.goto(`${BASE}/onboarding/create`);
  for (const cb of await page.getByRole("checkbox").all()) await cb.check();
  await page.getByRole("button", { name: /create wallet/i }).click();
  await page.waitForURL(/backup/);
  await page.getByRole("button", { name: /reveal phrase/i }).click();
  const words = (await page.locator("ol.grid > li").allInnerTexts()).map((t) => t.replace(/^\d+\s*/, "").trim());
  check("a real 12-word phrase is generated", words.length === 12 && words.every((w) => /^[a-z]+$/.test(w)), words.length + " words");
  await shot("01-backup");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /continue/i }).click();
  await page.waitForURL(/verify/);
  for (const fs_ of await page.locator("fieldset").all()) {
    const n = Number((await fs_.locator("legend").innerText()).replace(/\D/g, "")) - 1;
    await fs_.getByRole("button", { name: words[n], exact: true }).click();
  }
  await page.getByRole("button", { name: /verify phrase/i }).click();
  await page.waitForURL(/secure/);
  await page.locator("#vault-pw").fill("weak");
  check("weak wallet passwords are refused", await page.getByRole("button", { name: /encrypt and finish/i }).isDisabled());
  await page.locator("#vault-pw").fill(walletPassword);
  await page.locator("#vault-pw2").fill(walletPassword);
  await shot("02-secure");
  await page.getByRole("button", { name: /encrypt and finish/i }).click();
  await page.waitForURL(/onboarding\/done/, { timeout: 60_000 });
  check("wallet registered and vault stored", true);

  // 4. Security invariants: the phrase never left the browser
  const leaked = requests.filter((r) => words.slice(0, 4).every((w) => r.body.includes(w)));
  check("recovery phrase never sent to the backend", leaked.length === 0, `${requests.length} API requests inspected`);
  const vault = await page.evaluate(
    () =>
      new Promise((res) => {
        const req = indexedDB.open("payzen-vault", 1);
        req.onsuccess = () => {
          const t = req.result.transaction("vaults", "readonly").objectStore("vaults").getAll();
          t.onsuccess = () => res(JSON.stringify(t.result));
        };
        req.onerror = () => res("");
      }),
  );
  check("vault holds ciphertext only", !!vault && !words.some((w) => vault.includes(` ${w} `)) && vault.includes("AES-GCM"));
  const ls = await page.evaluate(() => JSON.stringify(localStorage));
  check("no phrase in localStorage", !words.slice(0, 3).every((w) => ls.includes(w)));

  // 5. Dashboard shows live data, not demo data
  await page.goto(`${BASE}/dashboard`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2500);
  const body = await page.locator("main").innerText();
  check("dashboard shows no demo sample data", !/Aarav|Riya Kapoor|w-main/.test(body));
  await shot("03-dashboard");

  // API helper from inside the page: same-origin, session cookie + CSRF header, exactly like the app.
  // `headers` adds request headers; `csrf: false` leaves the CSRF token out, as a forged cross-site request would.
  const apiCall = (method, p, body, { headers = {}, csrf = true } = {}) =>
    page.evaluate(
      async ({ method, p, body, headers, csrf }) => {
        const m = csrf && document.cookie.match(/(?:^|;\s*)(?:__Host-)?pz_csrf=([^;]+)/);
        const res = await fetch(`/api/v1${p}`, { method, headers: { "Content-Type": "application/json", ...(m ? { "X-CSRF-Token": decodeURIComponent(m[1]) } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, json: await res.json().catch(() => null) };
      },
      { method, p, body, headers, csrf },
    );

  // 6. Receive shows the address derived from the phrase (the backend only ever got this public address)
  const wallets = (await apiCall("GET", "/wallets")).json.data;
  const address = wallets[0].accounts[0].address;
  await page.goto(`${BASE}/receive`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  check("receive shows the wallet's real address", (await page.locator("main").innerText()).toLowerCase().includes(address.toLowerCase()), address);
  await shot("04-receive");

  // 7. Create a real payment request from Receive; it appears in Payments
  await page.getByRole("radio", { name: "Request an amount" }).click();
  await page.locator("#lr-amount").fill("0.01");
  await page.getByRole("button", { name: /create payment request/i }).click();
  await page.getByText(/Request PZ-/).waitFor({ timeout: 20_000 });
  const reqs = (await apiCall("GET", "/payments/requests?limit=5")).json.data;
  check("payment request created through the API", reqs.length === 1 && reqs[0].amount.formatted === "0.01", reqs[0]?.reference);
  await page.goto(`${BASE}/payments?tab=requests`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
  check("payments page lists the real request", (await page.locator("main").innerText()).includes("0.01"));

  // 7b. A request retried in parallel with one Idempotency-Key is created once
  const reqBody = { networkId: reqs[0].network.id, assetId: reqs[0].asset.id, amount: "0.02", receiveAccountId: wallets[0].accounts[0].id };
  const key = { headers: { "Idempotency-Key": `e2e-request-${Date.now()}` } };
  const dup = await Promise.all([apiCall("POST", "/payments/requests", reqBody, key), apiCall("POST", "/payments/requests", reqBody, key)]);
  const after = (await apiCall("GET", "/payments/requests?limit=10")).json.data;
  check(
    "a duplicate submission creates one payment request",
    dup.every((r) => r.status === 201 || (r.status === 409 && r.json?.error?.code === "IDEMPOTENCY_IN_PROGRESS")) && after.filter((r) => r.amount.formatted === "0.02").length === 1,
    dup.map((r) => r.status).join(","),
  );

  // 8. Send refuses an unfunded amount; the backend independently refuses to prepare it
  await page.goto(`${BASE}/send`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
  await page.locator("#ls-to").fill("0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238");
  await page.locator("#ls-amount").fill("0.001");
  await page.waitForTimeout(300);
  check("send flags amounts above the real balance", /More than your balance/.test(await page.locator("main").innerText()));
  check("review stays disabled for an unfunded transfer", await page.getByRole("button", { name: /review transaction/i }).isDisabled());
  await shot("05-send-unfunded");
  const net = (await apiCall("GET", "/networks?testnets=true")).json.data.find((n) => n.id === "ethereum-sepolia");
  const eth = (await apiCall("GET", `/assets?networkId=${net.id}`)).json.data.find((a) => a.kind === "native");
  const prep = await apiCall("POST", "/transactions/prepare", { accountId: wallets[0].accounts[0].id, networkId: net.id, assetId: eth.id, to: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", amount: "0.001" });
  check("backend refuses to prepare a transfer the wallet can't fund", prep.status === 422 && ["INSUFFICIENT_BALANCE", "INSUFFICIENT_FEE_BALANCE"].includes(prep.json?.error?.code), prep.json?.error?.code);

  // 8b. Bad transfer input is refused with a clear error, in the form and again by the backend
  await page.locator("#ls-to").fill("0x1234");
  await page.waitForTimeout(300);
  check("send rejects a malformed address in the form", /Enter a 0x… address/.test(await page.locator("main").innerText()) && (await page.getByRole("button", { name: /review transaction/i }).isDisabled()));
  const transfer = { accountId: wallets[0].accounts[0].id, networkId: net.id, assetId: eth.id, to: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", amount: "0.001" };
  const refused = async (name, body, codes) => {
    const r = await apiCall("POST", "/transactions/prepare", { ...transfer, ...body });
    const code = r.json?.error?.code;
    // A refusal is a 4xx with a stable code and a message, never a stack trace or a database error.
    const leak = /prisma|stack|at \w+ \(|\.ts:\d+/i.test(JSON.stringify(r.json ?? ""));
    check(name, r.status >= 400 && r.status < 500 && codes.includes(code) && !leak, `${r.status} ${code}`);
  };
  await refused("backend refuses a malformed recipient address", { to: "0x1234" }, ["INVALID_ADDRESS", "VALIDATION_FAILED"]);
  await refused("backend refuses an unknown network", { networkId: "dogecoin" }, ["UNSUPPORTED_NETWORK"]);
  await refused("backend refuses a mainnet transfer", { networkId: "ethereum" }, ["UNSUPPORTED_NETWORK", "MAINNET_DISABLED"]);
  await refused("backend refuses a zero amount", { amount: "0" }, ["INVALID_AMOUNT", "VALIDATION_FAILED"]);
  await refused("backend refuses sending from an account the user doesn't own", { accountId: "00000000-0000-4000-8000-000000000000" }, ["NOT_FOUND", "VALIDATION_FAILED"]);

  // 8c. A state-changing request without the CSRF token is refused (what a forged cross-site request looks like)
  const forged = await apiCall("POST", "/payments/requests", { ...reqBody, amount: "0.03" }, { csrf: false });
  check("a request without the CSRF token is refused", forged.status === 403 && forged.json?.error?.code === "CSRF_FAILED", `${forged.status} ${forged.json?.error?.code}`);

  // 9. Security Center uses the backend checklist and real sessions (no client-side score)
  await page.goto(`${BASE}/security`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  const sec = await page.locator("main").innerText();
  check("security shows the backend checklist", /checks passed/.test(sec) && /Based on:/.test(sec) && !/Wallet Health/.test(sec));
  check("security lists the current session", /This session/.test(sec));
  await shot("06-security");

  // 9b. Real signature from the browser vault, verified by the backend (EIP-191 ownership proof; moves nothing)
  await page.goto(`${BASE}/security?tab=recovery`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /prove ownership/i }).click();
  await page.locator("#own-pw").fill("Wrong-Password-1!");
  await page.getByRole("button", { name: /sign message/i }).click();
  await page.getByText(/wallet password isn't right/i).waitFor({ timeout: 30_000 });
  check("wrong wallet password signs nothing", true);
  await page.locator("#own-pw").fill(walletPassword);
  await page.getByRole("button", { name: /sign message/i }).click();
  await page.getByText(/Ownership proven/i).waitFor({ timeout: 30_000 });
  const proven = (await apiCall("GET", "/wallets")).json.data[0].accounts[0].ownershipVerified;
  check("vault signature verified by the backend (ownership proof)", proven === true);
  await shot("07-ownership");

  // 9c. Two-step verification: enroll with the shown setup key, get one-time backup codes
  await page.goto(`${BASE}/security`);
  await page.waitForLoadState("networkidle");
  const setUp = page.getByRole("button", { name: /set up authenticator app/i });
  if (await setUp.count()) {
    await setUp.click();
    const dialog = page.getByRole("dialog");
    const secret = (await dialog.locator("p.break-all").innerText()).replace(/\s/g, "");
    await page.locator("#mfa-code").fill(totp(secret));
    mfa = { secret, window: Math.floor(Date.now() / 30_000) };
    await dialog.getByRole("button", { name: /^turn on$/i }).click();
    await dialog.locator("ul > li").first().waitFor({ timeout: 30_000 });
    const codes = await dialog.locator("ul > li").allInnerTexts();
    await shot("08-backup-codes");
    await dialog.getByRole("button", { name: /saved them/i }).click();
    const status = (await apiCall("GET", "/auth/mfa")).json?.data;
    check("two-step verification turned on with backup codes", codes.length >= 8 && status?.enabled === true, `${codes.length} codes`);
  } else check("two-step verification is offered (set MFA_ENCRYPTION_KEY on the backend)", false);

  // 9d. Approvals: a scan that couldn't reach the chain must not read as "nothing found"
  await page.goto(`${BASE}/security?tab=approvals`);
  await page.waitForLoadState("networkidle");
  const scans = [];
  page.on("response", (r) => r.url().includes("/security/approvals/scan") && scans.push(r.status()));
  await page.getByRole("button", { name: /scan for approvals/i }).click();
  await page.getByText(/^Scan (finished|incomplete|failed)$/).waitFor({ timeout: 60_000 });
  const toastText = await page.locator("body").innerText();
  const unreachable = scans.filter((s) => s >= 300).length;
  // 503 is the documented answer when a provider can't serve the scan; anything else is a bug.
  check("a provider that can't serve a scan is reported as unavailable", scans.length > 0 && scans.every((s) => s < 300 || s === 503), scans.join(","));
  check("approval scan reports networks it couldn't check", unreachable === 0 || (/couldn't be checked|couldn't check/i.test(toastText) && !/No token approvals found across/.test(toastText)), `${unreachable} of ${scans.length} networks unreachable`);
  await shot("09-approvals");

  // 9e. Swap says plainly when no provider is configured
  await page.goto(`${BASE}/swap`);
  await page.waitForLoadState("networkidle");
  check("swap page renders", (await page.locator("main").innerText()).length > 40);
  await shot("10-swap");

  // 9f. Injected markup can't run script (the policy's purpose)
  if (production) {
    const before = violations.length;
    check("no policy violations during the flows", before === 0, violations.slice(0, 3).join(" | "));
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<img src="data:," onerror="window.__injected=1">'));
    await page.waitForTimeout(800);
    check("an injected event handler is blocked", (await page.evaluate(() => window.__injected)) === undefined && violations.length > before);
  }

  // 10. Settings persist to the account
  await page.goto(`${BASE}/settings`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
  check("settings show live network status", /Network status/.test(await page.locator("main").innerText()));
  await page.getByRole("switch", { name: "Privacy Mode" }).click();
  await page.waitForTimeout(1500);
  const settings = (await apiCall("GET", "/users/me/settings")).json.data;
  check("preference change saved to the account", settings.privacyMode === true);
  await page.getByRole("switch", { name: "Privacy Mode" }).click();
  await page.waitForTimeout(1200);

  // 10b. Recovery on a new device: a fresh browser has no vault. Sign in with the password and the
  //      authenticator code, restore from the phrase; the keys attach to the existing wallet.
  if (mfa) {
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await ctx2.addInitScript(() => {
      try {
        sessionStorage.setItem("pz-intro-seen", "1");
      } catch {}
    });
    const p2 = await ctx2.newPage();
    p2.on("pageerror", (e) => consoleErrors.push(e.message));
    await p2.goto(`${BASE}/login`);
    await p2.locator("#email").fill(email);
    await p2.locator("#password").fill(accountPassword);
    await p2.getByRole("button", { name: /^sign in/i }).click();
    await p2.waitForURL(/verify-otp/, { timeout: 30_000 });
    // A code is accepted once; wait for a window the enrollment didn't use.
    while (Math.floor(Date.now() / 30_000) === mfa.window) await p2.waitForTimeout(1000);
    const otp = totp(mfa.secret);
    mfa.window = Math.floor(Date.now() / 30_000);
    // GlassOTP is one real input, drawn as six slots.
    await p2.locator('input[autocomplete="one-time-code"]').fill(otp);
    await p2.waitForURL((u) => !/verify-otp|login/.test(u.pathname), { timeout: 30_000 });
    check("a new device signs in with the password and an authenticator code", true, new URL(p2.url()).pathname);

    await p2.goto(`${BASE}/security?tab=recovery`);
    await p2.getByText(/keys not in this browser/).waitFor({ timeout: 30_000 });
    check("a browser without the vault says the keys aren't here", true);

    await p2.goto(`${BASE}/onboarding/import`);
    for (let i = 0; i < 12; i++) await p2.getByLabel(new RegExp(`Word ${i + 1}$`)).fill(words[i]);
    await p2.getByRole("button", { name: /^import wallet/i }).click();
    await p2.waitForURL(/secure/, { timeout: 30_000 });
    await p2.locator("#vault-pw").fill(walletPassword);
    await p2.locator("#vault-pw2").fill(walletPassword);
    await p2.getByRole("button", { name: /encrypt and finish/i }).click();
    await p2.waitForURL(/onboarding\/done/, { timeout: 60_000 });
    const restored = await p2.evaluate(
      () =>
        new Promise((res) => {
          const req = indexedDB.open("payzen-vault", 1);
          req.onsuccess = () => {
            const t = req.result.transaction("vaults", "readonly").objectStore("vaults").getAll();
            t.onsuccess = () => res(t.result);
          };
          req.onerror = () => res([]);
        }),
    );
    const after = (await apiCall("GET", "/wallets")).json.data;
    check(
      "restoring the phrase re-attaches the same wallet instead of creating a second one",
      after.length === 1 && after[0].id === wallets[0].id && restored.length === 1 && restored[0].address?.toLowerCase() === address.toLowerCase(),
      `${after.length} wallet(s), vault for ${restored[0]?.address ?? "none"}`,
    );
    await p2.goto(`${BASE}/security?tab=recovery`);
    await p2.getByText(/keys in this browser \(encrypted\)/).waitFor({ timeout: 30_000 });
    check("the restored browser holds the wallet's keys (encrypted)", true);
    check("no phrase in the restored browser's localStorage", !words.slice(0, 3).every((w) => JSON.stringify(restored).includes(w)) && !(await p2.evaluate(() => JSON.stringify(localStorage))).includes(words.slice(0, 3).join(" ")));
    await ctx2.close();
  }

  // 11. Expired session: the app notices on the next API call and asks to sign in again
  await ctx.clearCookies();
  await page.getByRole("button", { name: /notifications/i }).first().click().catch(() => {});
  await page.goto(`${BASE}/dashboard`);
  await page.waitForURL(/\/login/, { timeout: 30_000 });
  check("signed-out session goes back to sign-in", true, page.url());

  // 12. A wrong password signs nobody in and says so without revealing whether the account exists
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("Not-The-Password-1!");
  await page.getByRole("button", { name: /^sign in/i }).click();
  await page.getByText(/details didn't match/i).waitFor({ timeout: 30_000 });
  const session = (await ctx.cookies()).find((c) => /pz_session/.test(c.name));
  check("a wrong password is refused and no session is issued", /\/login/.test(page.url()) && !session, page.url());
  await shot("11-wrong-password");

  // 13. Deleting the account: needs the password, ends the session for good, leaves the wallet keys alone
  await page.locator("#password").fill(accountPassword);
  await page.getByRole("button", { name: /^sign in/i }).click();
  if (mfa) {
    await page.waitForURL(/verify-otp/, { timeout: 30_000 });
    while (Math.floor(Date.now() / 30_000) === mfa.window) await page.waitForTimeout(1000);
    await page.locator('input[autocomplete="one-time-code"]').fill(totp(mfa.secret));
  }
  await page.waitForURL((u) => !/verify-otp|login/.test(u.pathname), { timeout: 30_000 });
  await page.goto(`${BASE}/settings`);
  await page.getByRole("button", { name: "Delete account…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox").check();
  await dialog.getByLabel("Your password").fill("Not-The-Password-1!");
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await dialog.getByText(/password is incorrect/i).waitFor({ timeout: 30_000 });
  const still = await apiCall("GET", "/users/me");
  check("a wrong password deletes nothing and keeps you signed in", still.status === 200, `${still.status}`);
  await shot("12-delete-account");
  await dialog.getByLabel("Your password").fill(accountPassword);
  await dialog.getByRole("button", { name: "Delete my account" }).click();
  await page.waitForURL(/\/login/, { timeout: 30_000 });
  const gone = await apiCall("GET", "/users/me");
  check("deleting the account ends the session", gone.status === 401, `${gone.status}`);
  const keys = await page.evaluate(
    () =>
      new Promise((res) => {
        const req = indexedDB.open("payzen-vault", 1);
        req.onsuccess = () => {
          const t = req.result.transaction("vaults", "readonly").objectStore("vaults").count();
          t.onsuccess = () => res(t.result);
        };
        req.onerror = () => res(0);
      }),
  );
  check("the wallet keys stay in this browser", keys === 1, `${keys} vault(s)`);
  const again = await apiCall("POST", "/auth/login", { email, password: accountPassword }, { csrf: false });
  check("a deleted account can't sign in again", again.status >= 400 && again.status < 500, `${again.status} ${again.json?.error?.code}`);
} catch (e) {
  check("flow completed", false, e.message.split("\n")[0]);
  await shot("99-failure").catch(() => {});
} finally {
  check("no uncaught page errors", consoleErrors.length === 0, consoleErrors.slice(0, 2).join(" | "));
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exitCode = failed ? 1 : 0;
}
