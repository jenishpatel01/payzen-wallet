import type {
  ConnectedApp,
  Contact,
  Device,
  Notification,
  PaymentLink,
  PaymentRequest,
  RecurringPayment,
  SecurityAlert,
  TokenApproval,
  Transaction,
  Wallet,
} from "@/lib/types";
import { daysAgo, daysFromNow, hex, hoursAgo, minutesAgo } from "./seed";
import { getAsset } from "./catalog";

/**
 * Demo account. Every value here is sample data for the frontend build.
 * Nothing is fetched from a chain and no address belongs to a real person.
 */

export const DEMO_USER = {
  name: "Aarav Mehta",
  handle: "aarav",
  email: "aarav@payzen.demo",
  initials: "AM",
  joinedAt: daysAgo(214),
  tier: "Zen Plus",
  country: "India",
};

const addr = (seed: number) => `0x${hex(seed, 40)}`;
const solAddr = (seed: number) => {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let s = "";
  let x = seed * 7919;
  for (let i = 0; i < 44; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    s += alphabet[x % alphabet.length];
  }
  return s;
};

export const WALLETS: Wallet[] = [
  {
    id: "w-main",
    name: "Main Wallet",
    kind: "self-custody",
    address: addr(101),
    tone: "emerald",
    createdAt: daysAgo(214),
    backedUp: true,
    holdings: [
      { symbol: "ETH", network: "ethereum", amount: 6.4821, costBasisUsd: 2_610 },
      { symbol: "ETH", network: "base", amount: 1.2, costBasisUsd: 3_050 },
      { symbol: "BTC", network: "bitcoin", amount: 0.3412, costBasisUsd: 61_200 },
      { symbol: "USDC", network: "base", amount: 8_420.5, costBasisUsd: 1 },
      { symbol: "LINK", network: "ethereum", amount: 240, costBasisUsd: 14.1 },
      { symbol: "ARB", network: "arbitrum", amount: 3_150, costBasisUsd: 1.04 },
    ],
  },
  {
    id: "w-sol",
    name: "Solana Vault",
    kind: "self-custody",
    address: solAddr(7),
    tone: "graphite",
    createdAt: daysAgo(120),
    backedUp: true,
    holdings: [
      { symbol: "SOL", network: "solana", amount: 84.25, costBasisUsd: 142 },
      { symbol: "USDC", network: "solana", amount: 2_150, costBasisUsd: 1 },
    ],
  },
  {
    id: "w-cold",
    name: "Cold Storage",
    kind: "hardware",
    address: addr(303),
    tone: "silver",
    createdAt: daysAgo(380),
    backedUp: false,
    holdings: [
      { symbol: "BTC", network: "bitcoin", amount: 0.92, costBasisUsd: 38_400 },
      { symbol: "AAVE", network: "ethereum", amount: 18.5, costBasisUsd: 168 },
      { symbol: "USDT", network: "ethereum", amount: 1_200, costBasisUsd: 1 },
    ],
  },
];

export const CONTACTS: Contact[] = [
  { id: "c1", name: "Riya Kapoor", handle: "riya", address: addr(201), network: "base", initials: "RK", tone: "#8ff0c9", lastPaidAt: daysAgo(2), favorite: true },
  { id: "c2", name: "Kabir Shah", handle: "kabir.eth", address: addr(202), network: "ethereum", initials: "KS", tone: "#9aa7ff", lastPaidAt: daysAgo(5), favorite: true },
  { id: "c3", name: "Mira Lindqvist", handle: "mira", address: solAddr(31), network: "solana", initials: "ML", tone: "#c9a6e8", lastPaidAt: daysAgo(9) },
  { id: "c4", name: "Studio Nine", handle: "studio9", address: addr(204), network: "arbitrum", initials: "S9", tone: "#e8b04b", lastPaidAt: daysAgo(14), favorite: true },
  { id: "c5", name: "Dev Patel", handle: "devp", address: addr(205), network: "polygon", initials: "DP", tone: "#7fb8d6", lastPaidAt: daysAgo(21) },
  { id: "c6", name: "Hana Sato", address: addr(206), network: "base", initials: "HS", tone: "#f0a1a5", lastPaidAt: daysAgo(33) },
];

type TxSeed = Omit<Transaction, "id" | "hash" | "usdValue"> & { usdValue?: number };

const txSeeds: TxSeed[] = [
  { walletId: "w-main", direction: "in", status: "pending", network: "base", symbol: "USDC", amount: 1_250, counterparty: addr(207), counterpartyLabel: "@riya", feeUsd: 0.02, timestamp: minutesAgo(4), note: "Dinner split", category: "Transfers" },
  { walletId: "w-main", direction: "out", status: "confirmed", network: "ethereum", symbol: "ETH", amount: 0.35, counterparty: addr(202), counterpartyLabel: "@kabir.eth", feeUsd: 1.84, timestamp: hoursAgo(3), note: "Studio rent share", category: "Payments" },
  { walletId: "w-main", direction: "swap", status: "confirmed", network: "arbitrum", symbol: "USDC", amount: 1_500, toSymbol: "ARB", toAmount: 1_812.4, counterparty: "PAYZEN Router", feeUsd: 0.31, timestamp: hoursAgo(9), category: "DeFi" },
  { walletId: "w-sol", direction: "in", status: "confirmed", network: "solana", symbol: "SOL", amount: 12.5, counterparty: solAddr(31), counterpartyLabel: "@mira", feeUsd: 0.0004, timestamp: hoursAgo(20), category: "Transfers" },
  { walletId: "w-main", direction: "approval", status: "confirmed", network: "ethereum", symbol: "USDC", amount: 0, counterparty: "Uniswap Permit2", feeUsd: 0.96, timestamp: daysAgo(1), category: "DeFi" },
  { walletId: "w-main", direction: "out", status: "failed", network: "base", symbol: "USDC", amount: 420, counterparty: addr(204), counterpartyLabel: "@studio9", feeUsd: 0.01, timestamp: daysAgo(1.4), note: "Logo retainer", category: "Payments" },
  { walletId: "w-main", direction: "out", status: "confirmed", network: "base", symbol: "USDC", amount: 14.99, counterparty: "Nimbus Cloud", feeUsd: 0.01, timestamp: daysAgo(2), note: "Monthly plan", category: "Subscriptions" },
  { walletId: "w-cold", direction: "in", status: "confirmed", network: "bitcoin", symbol: "BTC", amount: 0.12, counterparty: "bc1q" + hex(55, 36), feeUsd: 2.4, timestamp: daysAgo(3), category: "Transfers" },
  { walletId: "w-main", direction: "contract", status: "confirmed", network: "ethereum", symbol: "ETH", amount: 0.02, counterparty: "Aave V3 Pool", feeUsd: 3.1, timestamp: daysAgo(4), note: "Supply collateral", category: "DeFi" },
  { walletId: "w-main", direction: "out", status: "confirmed", network: "polygon", symbol: "USDC", amount: 86.4, counterparty: addr(205), counterpartyLabel: "@devp", feeUsd: 0.004, timestamp: daysAgo(5), note: "Concert tickets", category: "Shopping" },
  { walletId: "w-main", direction: "in", status: "confirmed", network: "base", symbol: "USDC", amount: 4_200, counterparty: "Lumen Labs", feeUsd: 0.01, timestamp: daysAgo(6), note: "November payroll", category: "Payroll" },
  { walletId: "w-sol", direction: "swap", status: "confirmed", network: "solana", symbol: "USDC", amount: 500, toSymbol: "SOL", toAmount: 2.66, counterparty: "PAYZEN Router", feeUsd: 0.002, timestamp: daysAgo(7), category: "DeFi" },
  { walletId: "w-main", direction: "out", status: "confirmed", network: "base", symbol: "USDC", amount: 14.99, counterparty: "Nimbus Cloud", feeUsd: 0.01, timestamp: daysAgo(32), note: "Monthly plan", category: "Subscriptions" },
  { walletId: "w-main", direction: "out", status: "confirmed", network: "ethereum", symbol: "ETH", amount: 0.18, counterparty: addr(206), counterpartyLabel: "Hana Sato", feeUsd: 2.2, timestamp: daysAgo(12), category: "Transfers" },
  { walletId: "w-main", direction: "out", status: "confirmed", network: "arbitrum", symbol: "USDC", amount: 240, counterparty: addr(204), counterpartyLabel: "@studio9", feeUsd: 0.12, timestamp: daysAgo(15), note: "Brand assets", category: "Payments" },
  { walletId: "w-main", direction: "out", status: "confirmed", network: "base", symbol: "USDC", amount: 62.1, counterparty: "Atlas Market", feeUsd: 0.01, timestamp: daysAgo(18), category: "Shopping" },
  { walletId: "w-main", direction: "in", status: "confirmed", network: "base", symbol: "USDC", amount: 4_200, counterparty: "Lumen Labs", feeUsd: 0.01, timestamp: daysAgo(36), note: "October payroll", category: "Payroll" },
  { walletId: "w-cold", direction: "out", status: "confirmed", network: "ethereum", symbol: "USDT", amount: 300, counterparty: addr(208), feeUsd: 1.9, timestamp: daysAgo(40), category: "Other" },
];

export const TRANSACTIONS: Transaction[] = txSeeds.map((t, i) => ({
  ...t,
  id: `tx-${i + 1}`,
  hash: `0x${hex(900 + i, 64)}`,
  usdValue: t.usdValue ?? t.amount * getAsset(t.symbol).priceUsd,
}));

export const APPROVALS: TokenApproval[] = [
  { id: "a1", spender: "Uniswap Permit2", spenderAddress: addr(401), symbol: "USDC", network: "ethereum", allowance: null, approvedAt: daysAgo(1), lastUsedAt: daysAgo(1), risk: "medium", verified: true, reason: "Unlimited allowance. Verified contract, but unlimited approvals are a standing risk." },
  { id: "a2", spender: "Aave V3 Pool", spenderAddress: addr(402), symbol: "ETH", network: "ethereum", allowance: 2, approvedAt: daysAgo(4), lastUsedAt: daysAgo(4), risk: "low", verified: true },
  { id: "a3", spender: "0x7f3a…c21e", spenderAddress: addr(403), symbol: "USDT", network: "polygon", allowance: null, approvedAt: daysAgo(96), risk: "high", verified: false, reason: "Unverified contract with unlimited spending. Not used in 96 days." },
  { id: "a4", spender: "Jupiter Aggregator", spenderAddress: solAddr(44), symbol: "USDC", network: "solana", allowance: 1_000, approvedAt: daysAgo(7), lastUsedAt: daysAgo(7), risk: "low", verified: true },
  { id: "a5", spender: "Mintpad Drops", spenderAddress: addr(405), symbol: "ARB", network: "arbitrum", allowance: 5_000, approvedAt: daysAgo(48), risk: "medium", verified: false, reason: "Unverified NFT minting contract. Allowance exceeds your balance." },
];

export const CONNECTED_APPS: ConnectedApp[] = [
  { id: "app1", name: "Uniswap", domain: "app.uniswap.org", network: "ethereum", permissions: ["View address", "Request signatures"], connectedAt: daysAgo(40), lastActiveAt: daysAgo(1), risk: "low" },
  { id: "app2", name: "Aave", domain: "app.aave.com", network: "ethereum", permissions: ["View address", "Request signatures"], connectedAt: daysAgo(60), lastActiveAt: daysAgo(4), risk: "low" },
  { id: "app3", name: "Mintpad", domain: "mintpad-drops.xyz", network: "arbitrum", permissions: ["View address", "Request signatures", "Suggest networks"], connectedAt: daysAgo(48), lastActiveAt: daysAgo(48), risk: "high" },
  { id: "app4", name: "Jupiter", domain: "jup.ag", network: "solana", permissions: ["View address", "Request signatures"], connectedAt: daysAgo(20), lastActiveAt: daysAgo(7), risk: "low" },
];

export const DEVICES: Device[] = [
  { id: "d1", name: "Windows · Chrome", platform: "windows", location: "Mumbai, IN", lastActiveAt: minutesAgo(1), current: true, trusted: true },
  { id: "d2", name: "iPhone 16 Pro", platform: "ios", location: "Mumbai, IN", lastActiveAt: hoursAgo(5), trusted: true },
  { id: "d3", name: "MacBook Air", platform: "macos", location: "Pune, IN", lastActiveAt: daysAgo(6), trusted: true },
  { id: "d4", name: "Unknown · Firefox", platform: "web", location: "Frankfurt, DE", lastActiveAt: daysAgo(2), trusted: false },
];

export const SECURITY_ALERTS: SecurityAlert[] = [
  { id: "s1", title: "New sign-in from Frankfurt, DE", detail: "Firefox on an unrecognised device signed in 2 days ago. If this wasn't you, end the session and change your PIN.", severity: "high", createdAt: daysAgo(2), resolved: false },
  { id: "s2", title: "Unlimited approval on an unverified contract", detail: "0x7f3a…c21e can spend all of your USDT on Polygon. Consider revoking it.", severity: "high", createdAt: daysAgo(3), resolved: false },
  { id: "s3", title: "Cold Storage is not backed up", detail: "Record the recovery phrase for Cold Storage and store it offline.", severity: "medium", createdAt: daysAgo(10), resolved: false },
  { id: "s4", title: "Address poisoning attempt blocked", detail: "A zero-value transfer from a look-alike address was hidden from your activity.", severity: "low", createdAt: daysAgo(12), resolved: true },
];

export const NOTIFICATIONS: Notification[] = [
  { id: "n1", title: "Incoming 1,250 USDC", body: "@riya sent you 1,250 USDC on Base. Waiting for confirmation.", kind: "transaction", createdAt: minutesAgo(4), read: false },
  { id: "n2", title: "New sign-in detected", body: "Firefox in Frankfurt, DE. Review it in the Security Center.", kind: "security", createdAt: daysAgo(2), read: false },
  { id: "n3", title: "Payment request from @kabir.eth", body: "0.12 ETH for “Weekend cabin”.", kind: "payment", createdAt: hoursAgo(7), read: false },
  { id: "n4", title: "ETH is up 2.6% today", body: "Your ETH position gained $612 in the last 24 hours.", kind: "market", createdAt: hoursAgo(10), read: true },
  { id: "n5", title: "Nimbus Cloud renews in 3 days", body: "Recurring payment of 14.99 USDC scheduled.", kind: "payment", createdAt: daysAgo(1), read: true },
];

export const PAYMENT_REQUESTS: PaymentRequest[] = [
  { id: "pr1", from: "@kabir.eth", amount: 0.12, symbol: "ETH", note: "Weekend cabin", status: "open", createdAt: hoursAgo(7), direction: "incoming" },
  { id: "pr2", from: "@mira", amount: 45, symbol: "USDC", note: "Book club tickets", status: "open", createdAt: daysAgo(1), direction: "outgoing" },
  { id: "pr3", from: "@studio9", amount: 420, symbol: "USDC", note: "Logo retainer", status: "paid", createdAt: daysAgo(6), direction: "incoming" },
  { id: "pr4", from: "@devp", amount: 30, symbol: "USDC", note: "Cab share", status: "expired", createdAt: daysAgo(20), direction: "outgoing" },
];

export const RECURRING: RecurringPayment[] = [
  { id: "r1", recipient: "Nimbus Cloud", amount: 14.99, symbol: "USDC", network: "base", frequency: "monthly", nextRun: daysFromNow(3), startedAt: daysAgo(120), active: true, label: "Cloud storage" },
  { id: "r2", recipient: "Riya Kapoor", recipientHandle: "@riya", amount: 300, symbol: "USDC", network: "base", frequency: "monthly", nextRun: daysFromNow(11), startedAt: daysAgo(60), active: true, label: "Flat rent share" },
  { id: "r3", recipient: "Studio Nine", recipientHandle: "@studio9", amount: 0.05, symbol: "ETH", network: "arbitrum", frequency: "quarterly", nextRun: daysFromNow(42), startedAt: daysAgo(30), active: false, label: "Design retainer" },
];

export const PAYMENT_LINKS: PaymentLink[] = [
  { id: "l1", label: "Freelance invoice", amount: 600, symbol: "USDC", url: "pay.payzen.demo/aarav/inv-0042", uses: 1, createdAt: daysAgo(3), active: true },
  { id: "l2", label: "Tip jar", symbol: "USDC", url: "pay.payzen.demo/aarav/tips", uses: 18, createdAt: daysAgo(44), active: true },
];

export const SPENDING_BY_MONTH = [
  { month: "Jun", spent: 1840, received: 4200 },
  { month: "Jul", spent: 2310, received: 4200 },
  { month: "Aug", spent: 1620, received: 4650 },
  { month: "Sep", spent: 2980, received: 4200 },
  { month: "Oct", spent: 2140, received: 4420 },
  { month: "Nov", spent: 1460, received: 5450 },
];
