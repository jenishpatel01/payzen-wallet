/**
 * ─────────────────────────────────────────────────────────────────────────
 *  DEVELOPMENT FIXTURES: PREVIEW MODE ONLY
 *  Sample wallets, prices and history for exploring the app without an
 *  account. Every screen fed by this file shows a "Preview · sample data"
 *  marker, and preview mode can never sign, broadcast or show a "sent"
 *  confirmation. Nothing here is live market data or belongs to a real person.
 * ─────────────────────────────────────────────────────────────────────────
 */
import { mulDecimal } from "@/lib/format";
import { TOKEN_NAMES } from "@/lib/logos";
import type { Contact, Holding, Insight, NotificationItem, Overview, PaymentLinkItem, PaymentRequestItem, Profile, Range, RecurringItem, SecurityData, Series, TxItem, WalletItem } from "./types";

const NOW = Date.now();
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
const ahead = (d: number) => new Date(NOW + d * 86_400_000).toISOString();

export const PREVIEW_PROFILE: Profile = { displayName: "Aarav Mehta", username: "aarav", email: null };

export const PREVIEW_WALLETS: WalletItem[] = [
  { id: "pw-main", name: "Main Wallet", kind: "self-custody", address: "0x7a3F9e2B41c8D05e6A1f3b92C4d8E70a5B6c19D2", accountId: "pa-main", backupConfirmed: true, accounts: [{ id: "pa-main", family: "evm", address: "0x7a3F9e2B41c8D05e6A1f3b92C4d8E70a5B6c19D2" }, { id: "pa-main-sol", family: "solana", address: "9wFFyRfZBsuAha4YcuxcXLKwMxJR43S7fPfQLusDBzvT" }, { id: "pa-main-btc", family: "bitcoin", address: "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh" }] },
  { id: "pw-vault", name: "Savings Vault", kind: "self-custody", address: "0x19D2c4E8a07B5f3e6C1d9A82b4F0e3D7c6A5b821", accountId: "pa-vault", backupConfirmed: false, accounts: [{ id: "pa-vault", family: "evm", address: "0x19D2c4E8a07B5f3e6C1d9A82b4F0e3D7c6A5b821" }, { id: "pa-vault-sol", family: "solana", address: "3Kz9Xq2m7VtR8bWfJ1nPcL5sD6hY4aE2uQ9oG7iT1rMx" }] },
];

const NET: Record<string, string> = { ethereum: "Ethereum", base: "Base", arbitrum: "Arbitrum One", polygon: "Polygon", solana: "Solana", bitcoin: "Bitcoin" };
const PRICE: Record<string, [string, string]> = {
  BTC: ["97412.30", "1.84"],
  ETH: ["3051.27", "2.36"],
  SOL: ["182.40", "-1.12"],
  USDC: ["1.00", "0.00"],
  ARB: ["0.81", "-3.05"],
  LINK: ["18.92", "4.21"],
  POL: ["0.52", "0.64"],
};
const DECIMALS: Record<string, number> = { BTC: 8, ETH: 18, SOL: 9, USDC: 6, ARB: 18, LINK: 18, POL: 18 };

const raw: [string, string, string, string][] = [
  // wallet, symbol, network, balance
  ["pw-main", "ETH", "ethereum", "6.4821"],
  ["pw-main", "BTC", "bitcoin", "0.3412"],
  ["pw-main", "USDC", "base", "8420.50"],
  ["pw-main", "ETH", "base", "1.2"],
  ["pw-main", "LINK", "ethereum", "240"],
  ["pw-main", "ARB", "arbitrum", "3150"],
  ["pw-vault", "SOL", "solana", "92.415"],
  ["pw-vault", "USDC", "solana", "12500"],
  ["pw-vault", "POL", "polygon", "4100"],
  ["pw-main", "SOL", "solana", "0.0042"],
];

export const PREVIEW_HOLDINGS: Holding[] = raw.map(([walletId, symbol, networkId, balance]) => {
  const [price, change24h] = PRICE[symbol]!;
  return {
    key: `${symbol}:${networkId}:${walletId}`,
    assetId: null,
    walletId,
    accountId: walletId === "pw-main" ? "pa-main" : "pa-vault",
    symbol,
    name: TOKEN_NAMES[symbol] ?? symbol,
    networkId,
    networkName: NET[networkId]!,
    isTestnet: false,
    decimals: DECIMALS[symbol]!,
    balance,
    price,
    value: mulDecimal(balance, price, 2),
    change24h,
    unavailable: null,
  };
});

/** "12.34" | "-0.40" (2 dp) → integer hundredths */
const hundredths = (s: string) => {
  const neg = s.startsWith("-");
  const [i = "0", f = ""] = s.replace(/^-/, "").split(".");
  const n = BigInt(i + (f + "00").slice(0, 2));
  return neg ? -n : n;
};
const fromHundredths = (n: bigint) => {
  const neg = n < 0n;
  const s = (neg ? -n : n).toString().padStart(3, "0");
  return `${neg ? "-" : ""}${s.slice(0, -2)}.${s.slice(-2)}`;
};

export function previewOverview(currency: string): Overview {
  // All in integer cents: value now, and value 24h ago = now / (1 + pct/100).
  let now = 0n;
  let before = 0n;
  for (const h of PREVIEW_HOLDINGS) {
    const v = hundredths(h.value!);
    now += v;
    before += (v * 10000n) / (10000n + hundredths(h.change24h!));
  }
  const change = now - before;
  const pctHundredths = before > 0n ? (change * 10000n) / before : 0n;
  return {
    currency,
    total: fromHundredths(now),
    partial: false,
    change24hValue: fromHundredths(change),
    change24hPct: fromHundredths(pctHundredths),
    holdings: PREVIEW_HOLDINGS,
    sample: true,
    balancesAsOf: ago(2),
  };
}

/** Deterministic sample curve that ends at the current sample total (chart geometry only). */
export function previewSeries(range: Range, end: number, seed = 7): Series {
  const n = { "1D": 48, "1W": 56, "1M": 60, "1Y": 73, ALL: 90 }[range];
  const step = { "1D": 1_800_000, "1W": 10_800_000, "1M": 43_200_000, "1Y": 432_000_000, ALL: 691_200_000 }[range];
  const vol = { "1D": 0.004, "1W": 0.009, "1M": 0.014, "1Y": 0.03, ALL: 0.045 }[range];
  let x = seed * 9973 + n;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const vals = [1];
  for (let i = 1; i < n; i++) vals.push(vals[i - 1]! * (1 + (rand() - 0.47) * 2 * vol));
  const k = end / vals[vals.length - 1]!;
  return { available: true, reason: null, sample: true, points: vals.map((v, i) => ({ t: NOW - (n - 1 - i) * step, v: v * k })) };
}

let txSeq = 0;
const tx = (p: Partial<TxItem> & Pick<TxItem, "direction" | "symbol" | "amount" | "counterparty" | "networkId">, minutesAgo: number): TxItem => ({
  id: `ptx-${++txSeq}`,
  status: "confirmed",
  rawStatus: "confirmed",
  fiat: PRICE[p.symbol] ? mulDecimal(p.amount, PRICE[p.symbol]![0], 2) : null,
  counterpartyLabel: null,
  networkName: NET[p.networkId] ?? p.networkId,
  timestamp: ago(minutesAgo),
  fee: "0.00042",
  feeSymbol: "ETH",
  hash: `0x${(txSeq * 7919).toString(16).padStart(8, "0")}${"9f3c2b1a".repeat(7)}`,
  explorerUrl: null,
  confirmations: 12,
  requiredConfirmations: 12,
  failureReason: null,
  note: null,
  ...p,
});

export const PREVIEW_TXS: TxItem[] = [
  tx({ direction: "in", symbol: "USDC", amount: "1250", counterparty: "0x4B7e…91c2", counterpartyLabel: "@riya", networkId: "base", status: "pending", rawStatus: "pending", confirmations: 1, requiredConfirmations: 3, note: "Dinner split" }, 6),
  tx({ direction: "out", symbol: "ETH", amount: "0.25", counterparty: "0x91A0…7d3E", counterpartyLabel: "@kabir.eth", networkId: "ethereum" }, 95),
  tx({ direction: "swap", symbol: "USDC", amount: "1500", toSymbol: "ETH", toAmount: "0.4891", counterparty: "PAYZEN Smart Route", networkId: "base" }, 320),
  tx({ direction: "approval", symbol: "USDC", amount: "0", counterparty: "Uniswap Permit2", networkId: "ethereum" }, 1440 + 40),
  tx({ direction: "in", symbol: "SOL", amount: "12.5", counterparty: "7xKX…gAsU", counterpartyLabel: "Payroll · Studio North", networkId: "solana" }, 1440 * 2 + 10),
  tx({ direction: "out", symbol: "USDC", amount: "49.99", counterparty: "0xC0FE…12aB", counterpartyLabel: "Figma subscription", networkId: "base", status: "failed", rawStatus: "failed", failureReason: "The network rejected the transaction because the fee was below the current minimum. No funds were sent." }, 1440 * 3 + 200),
  tx({ direction: "out", symbol: "ARB", amount: "300", counterparty: "0x2D7a…44e1", counterpartyLabel: "@meera", networkId: "arbitrum" }, 1440 * 5),
  tx({ direction: "in", symbol: "BTC", amount: "0.015", counterparty: "bc1q…k3fz", networkId: "bitcoin", fee: null, feeSymbol: null }, 1440 * 8),
];

export const PREVIEW_CONTACTS: Contact[] = [
  { id: "pc1", name: "Riya Kapoor", username: "riya", address: "0x4B7e5a91d2C3f0e8A6b1c94D7e2F3a8B5c6d91c2", favorite: true, lastPaidAt: ago(60 * 26) },
  { id: "pc2", name: "Kabir Shah", username: "kabir.eth", address: "0x91A0c4e2B7d5F8a3E6c1b9D2f4A7e0C3b5D87d3E", favorite: true, lastPaidAt: ago(95) },
  { id: "pc3", name: "Meera Iyer", username: "meera", address: "0x2D7a9c1E4b8F3d6A0e5C2b7F9a4D1c8E3b6044e1", favorite: false, lastPaidAt: ago(1440 * 5) },
  { id: "pc4", name: "Studio North", username: null, address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", favorite: false, lastPaidAt: null },
];

export const PREVIEW_REQUESTS: PaymentRequestItem[] = [
  { id: "pr1", reference: "PZ-7Q4K-2M9D", direction: "incoming", status: "open", counterparty: "@meera", amount: "42.50", symbol: "USDC", networkName: "Base", note: "Concert tickets", createdAt: ago(180), qrUri: null },
  { id: "pr2", reference: "PZ-3H8N-T1VX", direction: "outgoing", status: "open", counterparty: "@kabir.eth", amount: "0.05", symbol: "ETH", networkName: "Ethereum", note: "Shared cab", createdAt: ago(1440), qrUri: null },
  { id: "pr3", reference: "PZ-K2P9-88QA", direction: "outgoing", status: "paid", counterparty: "@riya", amount: "1250", symbol: "USDC", networkName: "Base", note: "Dinner split", createdAt: ago(1440 * 2), qrUri: null },
];

export const PREVIEW_LINKS: PaymentLinkItem[] = [
  { id: "pl1", label: "Freelance invoice #014", url: "https://payzen.app/pay/f7Kq2LmZ8xR4Tn1A", amount: "1200", symbol: "USDC", active: true, views: 14 },
  { id: "pl2", label: "Tip jar", url: "https://payzen.app/pay/Qm9Z1xV7cP3eL0sW", amount: null, symbol: "ETH", active: true, views: 63 },
];

export const PREVIEW_RECURRING: RecurringItem[] = [
  { id: "prc1", label: "Rent share", recipient: "@riya", amount: "650", symbol: "USDC", networkName: "Base", frequency: "monthly", nextRunAt: ahead(4), active: true, awaitingApproval: 0 },
  { id: "prc2", label: "Design tools", recipient: "Studio North", amount: "49.99", symbol: "USDC", networkName: "Base", frequency: "monthly", nextRunAt: ahead(-1), active: true, awaitingApproval: 1 },
];

export const PREVIEW_NOTIFICATIONS: NotificationItem[] = [
  { id: "pn1", kind: "payment", title: "Incoming payment pending", body: "1,250 USDC on Base from @riya is waiting for confirmations.", read: false, createdAt: ago(6) },
  { id: "pn2", kind: "security", title: "Unlimited approval found", body: "Uniswap Permit2 can spend all of your USDC on Ethereum.", read: false, createdAt: ago(60 * 5) },
  { id: "pn3", kind: "payment", title: "Scheduled payment ready", body: "\"Design tools\" is due. Review and approve it; nothing is sent without your signature.", read: false, createdAt: ago(60 * 20) },
  { id: "pn4", kind: "transaction", title: "Transaction confirmed", body: "0.25 ETH to @kabir.eth is confirmed.", read: true, createdAt: ago(95) },
];

export const PREVIEW_SECURITY: SecurityData = {
  sample: true,
  checklist: [
    { id: "backup", title: "Recovery phrase backed up", ok: false, basis: "self_reported", detail: "Savings Vault hasn't been backed up. PAYZEN can't check backups because it never sees your phrase.", action: { label: "Back up", href: "/security/backup" } },
    { id: "approvals", title: "No unlimited approvals", ok: false, basis: "verified_onchain", detail: "1 unlimited token allowance found by the last on-chain check.", action: { label: "Review", href: "/security/approvals" } },
    { id: "biometrics", title: "Biometric unlock", ok: true, basis: "device", detail: "Signing requires Face ID or your device passcode." },
    { id: "device", title: "New-device sign-in check", ok: true, basis: "verified", detail: "Sign-ins from unrecognised devices need an emailed code." },
    { id: "apps", title: "Connected apps reviewed", ok: true, basis: "verified", detail: "2 apps connected; none flagged." },
  ],
  approvals: [
    { id: "pa1", token: "USDC", tokenAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", kind: "erc20", networkId: "ethereum", spender: "Uniswap Permit2", spenderAddress: "0x000000000022D473030F116dDEE9F6B43aC78BA3", networkName: "Ethereum", allowance: "Unlimited", unlimited: true, status: "active", notes: [{ code: "UNLIMITED", basis: "verified", message: "Unlimited allowance: the spender can move all of this token until revoked." }] },
    { id: "pa2", token: "ARB", tokenAddress: "0x912CE59144191C1204E64559FE8253a0e49E6548", kind: "erc20", networkId: "arbitrum", spender: "Unknown contract", spenderAddress: "0x9a3C5e71d0B24f8E6a1c7D3b5F2e09A4c8B61F77", networkName: "Arbitrum One", allowance: "500 ARB", unlimited: false, status: "active", notes: [{ code: "UNLABELLED_SPENDER", basis: "heuristic", message: "PAYZEN doesn't recognise this spender." }] },
  ],
  devices: [
    { id: "pd1", name: "iPhone 16 Pro", platform: "ios", current: true, trusted: true, lastActiveAt: ago(1) },
    { id: "pd2", name: "Chrome on macOS", platform: "macos", current: false, trusted: true, lastActiveAt: ago(60 * 30) },
  ],
  apps: [
    { id: "app1", name: "Uniswap", domain: "app.uniswap.org", permissions: ["View address", "Request signatures"], connectedAt: ago(1440 * 12) },
    { id: "app2", name: "Aave", domain: "app.aave.com", permissions: ["View address"], connectedAt: ago(1440 * 40) },
  ],
};

export const PREVIEW_INSIGHTS: Insight[] = [
  { id: "i1", title: "Stablecoins are 13% of your portfolio", body: "Enough to cover about 3 months of your recent outgoing payments.", tone: "neutral" },
  { id: "i2", title: "Fees this month: $4.18", body: "Most were on Ethereum. The same transfers on Base would have cost under $0.10.", tone: "positive" },
  { id: "i3", title: "One payment is waiting for you", body: "\"Design tools\" is due and needs your approval.", tone: "warning" },
];
