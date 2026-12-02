/**
 * PAYZEN live-mode end-to-end check (browser → web app → real backend).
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

const email = `e2e+${Date.now()}@payzen.test`;
const accountPassword = "Payzen-E2E-2026!";
const walletPassword = "Wallet-E2E-2026#";

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
await ctx.addInitScript(() => {
  try {
    sessionStorage.setItem("pz-intro-seen", "1");
  } catch {}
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
  const apiCall = (method, p, body) =>
    page.evaluate(
      async ({ method, p, body }) => {
        const m = document.cookie.match(/(?:^|;\s*)(?:__Host-)?pz_csrf=([^;]+)/);
        const res = await fetch(`/api/v1${p}`, { method, headers: { "Content-Type": "application/json", ...(m ? { "X-CSRF-Token": decodeURIComponent(m[1]) } : {}) }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, json: await res.json().catch(() => null) };
      },
      { method, p, body },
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

  // 11. Expired session: the app notices on the next API call and asks to sign in again
  await ctx.clearCookies();
  await page.getByRole("button", { name: /notifications/i }).first().click().catch(() => {});
  await page.goto(`${BASE}/dashboard`);
  await page.waitForURL(/\/login/, { timeout: 30_000 });
  check("signed-out session goes back to sign-in", true, page.url());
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
