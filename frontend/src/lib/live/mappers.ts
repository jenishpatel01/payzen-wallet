import type {
  ApprovalDto,
  ConnectedAppDto,
  DeviceDto,
  NetworkDto,
  NotificationDto,
  PaymentLinkDto,
  PaymentRequestDto,
  PortfolioSummary,
  RecipientDto,
  RecurringDto,
  SecurityEventDto,
  TransactionDto,
  WalletDto,
} from "@/lib/api/types";
import type {
  ConnectedApp,
  Contact,
  Device,
  Holding,
  Notification,
  PaymentLink,
  PaymentRequest,
  RecurringPayment,
  RiskLevel,
  SecurityAlert,
  TokenApproval,
  Transaction,
  TxDirection,
  Wallet,
} from "@/lib/types";
import { webNetworkId } from "./networks";

/**
 * Backend DTOs → the view models every existing screen already renders.
 * Pure functions (unit-tested). Rules:
 * - Amounts stay exact in `live.amountExact`; the JS number is for display only.
 * - No value is invented: unknown prices/fees are flagged, not zero-filled silently.
 */

const num = (s: string | null | undefined) => {
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};
const nullableNum = (s: string | null | undefined) => (s === null || s === undefined || s === "" || !Number.isFinite(Number(s)) ? null : Number(s));

const TONES = new Set(["emerald", "graphite", "silver"]);

function shortName(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase() || "?";
}

export function mapWallets(wallets: WalletDto[], summary: PortfolioSummary | null, networks: NetworkDto[]): Wallet[] {
  const netById = new Map(networks.map((n) => [n.id, n]));
  const valued = new Map((summary?.holdings ?? []).map((h) => [`${h.accountId}:${h.assetId}`, h]));
  return wallets.map((w) => {
    const evm = w.accounts.find((a) => a.family === "evm") ?? w.accounts[0];
    const holdings: Holding[] = [];
    for (const acc of w.accounts)
      for (const a of acc.assets) {
        const net = netById.get(a.networkId);
        const web = net ? webNetworkId(net.key) : null;
        if (!web || !a.balance) continue;
        const v = valued.get(`${acc.id}:${a.assetId}`);
        holdings.push({
          symbol: a.symbol,
          network: web,
          amount: num(a.balance.formatted),
          costBasisUsd: 0,
          live: {
            assetId: a.assetId,
            accountId: acc.id,
            walletId: w.id,
            networkId: a.networkId,
            isTestnet: net?.isTestnet ?? true,
            decimals: a.decimals,
            amountExact: a.balance.formatted,
            priceUsd: nullableNum(v?.price?.value),
            change24h: nullableNum(v?.price?.change24hPct),
            valueUsd: nullableNum(v?.value),
            valueReason: v?.valueUnavailableReason ?? (net?.isTestnet ? "Testnet asset: no market value" : null),
            fetchedAt: a.balance.fetchedAt,
          },
        });
      }
    return {
      id: w.id,
      name: w.name,
      kind: w.kind === "WATCH_ONLY" || w.kind === "watch_only" ? "watch-only" : w.kind?.toLowerCase().includes("hardware") ? "hardware" : "self-custody",
      address: evm?.address ?? "",
      tone: (TONES.has(w.tone) ? w.tone : "emerald") as Wallet["tone"],
      holdings,
      createdAt: w.createdAt,
      backedUp: w.backupConfirmed,
      accounts: w.accounts.map((a) => ({ id: a.id, family: a.family, address: a.address })),
    };
  });
}

const DIRECTION: Record<TransactionDto["direction"], TxDirection> = { out: "out", in: "in", self: "out", swap: "swap", approval: "approval", contract: "contract" };

export function mapTransaction(t: TransactionDto, walletIdByAddress: Map<string, string>, labels: Map<string, string>, networkKeyById: Map<string, string>): Transaction {
  const incoming = t.direction === "in";
  const counterparty = incoming ? t.from : t.to;
  const own = (incoming ? t.to : t.from).toLowerCase();
  return {
    id: t.id,
    hash: t.hash,
    walletId: walletIdByAddress.get(own) ?? "",
    direction: DIRECTION[t.direction],
    status: t.uiStatus,
    network: webNetworkId(networkKeyById.get(t.networkId) ?? "") ?? "ethereum",
    symbol: t.asset.symbol,
    amount: num(t.amount.formatted),
    counterparty,
    counterpartyLabel: labels.get(counterparty.toLowerCase()) ?? (t.direction === "self" ? "Your own account" : undefined),
    feeUsd: 0,
    usdValue: 0,
    timestamp: t.submittedAt,
    note: t.note ?? undefined,
    category: t.direction === "swap" ? "DeFi" : "Transfers",
    explorerUrl: t.explorerUrl,
    valueKnown: false,
    feeLabel: t.fee ? `${t.fee.formatted} ${t.fee.symbol}` : null,
    confirmations: t.confirmations,
    requiredConfirmations: t.requiredConfirmations,
    failureReason: t.failure?.reason ?? t.failure?.code ?? null,
  };
}

const TINTS = ["#8ff0c9", "#9aa7ff", "#c9a6e8", "#e8b04b", "#7fb8d6"];

export function mapRecipient(r: RecipientDto): Contact {
  const tint = TINTS[[...r.id].reduce((s, c) => s + c.charCodeAt(0), 0) % TINTS.length]!;
  return {
    id: r.id,
    name: r.name,
    handle: r.username ?? undefined,
    address: r.address,
    network: r.family === "solana" ? "solana" : "ethereum",
    initials: shortName(r.name),
    tone: tint,
    lastPaidAt: r.lastPaidAt ?? undefined,
    favorite: r.favorite,
  };
}

const riskOf = (a: ApprovalDto): RiskLevel => (a.allowance?.unlimited || a.riskIndicators.some((r) => /unverified|unknown|unlimited/i.test(r.code)) ? (a.allowance?.unlimited && !a.spender.label ? "high" : "medium") : "low");

export function mapApproval(a: ApprovalDto, networkKeyById: Map<string, string>): TokenApproval {
  return {
    id: a.id,
    spender: a.spender.label ?? "Unknown spender",
    spenderAddress: a.spender.address,
    symbol: a.token.symbol ?? "Token",
    network: webNetworkId(networkKeyById.get(a.networkId) ?? "") ?? "ethereum",
    allowance: a.allowance ? (a.allowance.unlimited ? null : num(a.allowance.formatted)) : 0,
    approvedAt: a.lastCheckedAt ?? new Date(0).toISOString(),
    lastUsedAt: undefined,
    risk: riskOf(a),
    verified: !!a.spender.label,
    reason: a.riskIndicators.map((r) => r.message).join(" ") || undefined,
    tokenAddress: a.token.address,
    kind: a.kind ?? "erc20",
    liveNetworkId: a.networkId,
  };
}

export function mapDevice(d: DeviceDto): Device {
  const p = d.platform.toLowerCase();
  const platform: Device["platform"] = p === "ios" || p === "android" || p === "macos" || p === "windows" ? p : "web";
  return { id: d.id, name: d.name, platform, location: "Location not stored", lastActiveAt: d.lastActiveAt, current: d.current, trusted: d.trusted };
}

export function mapApp(a: ConnectedAppDto): ConnectedApp {
  return { id: a.id, name: a.name, domain: a.domain, network: "ethereum", permissions: a.permissions, connectedAt: a.connectedAt, lastActiveAt: a.lastActiveAt, risk: "low" };
}

const EVENT_TITLE: Record<string, string> = {
  LOGIN_NEW_DEVICE: "Sign-in from a new device",
  LOGIN_NEW_NETWORK: "Sign-in from a network you haven't used recently",
  LOGIN_FAILED: "Failed sign-in attempts",
  ACCOUNT_LOCKED: "Account temporarily locked",
  PASSWORD_CHANGED: "Password changed",
  PASSWORD_RESET: "Password reset",
  HIGH_RISK_TRANSACTION_SUBMITTED: "A submitted transaction didn't match its review",
  APPROVAL_REVOKE_PREPARED: "Approval revoke prepared",
  SESSION_TOKEN_REUSED: "An old session token was reused, so that session was signed out",
  SESSION_LIMIT_REACHED: "Oldest session signed out (session limit)",
  MFA_ENABLED: "Two-step verification turned on",
  MFA_DISABLED: "Two-step verification turned off",
  MFA_FAILED: "Wrong two-step verification code",
  MFA_LOCKED: "Two-step verification paused after wrong codes",
  MFA_BACKUP_CODE_USED: "Backup code used",
  MFA_BACKUP_CODES_REGENERATED: "Backup codes replaced",
  REAUTHENTICATION_FAILED: "Wrong password when confirming a change",
  CHALLENGE_LIMIT_REACHED: "Too many emailed codes requested",
};

export function mapSecurityEvent(e: SecurityEventDto): SecurityAlert {
  const severity: RiskLevel = e.severity === "high" ? "high" : e.severity === "medium" ? "medium" : "low";
  return {
    id: e.id,
    title: EVENT_TITLE[e.type] ?? e.type.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()),
    detail: [e.userAgent, e.ipPrefix ? `network ${e.ipPrefix}` : null].filter(Boolean).join(" · ") || "Recorded by PAYZEN security monitoring",
    severity,
    createdAt: e.createdAt,
    resolved: e.resolved,
  };
}

export const mapNotification = (n: NotificationDto): Notification => ({ id: n.id, title: n.title, body: n.body, kind: n.kind, createdAt: n.createdAt, read: n.read });

export function mapPaymentRequest(r: PaymentRequestDto): PaymentRequest {
  const who = r.direction === "incoming" ? (r.requester.username ? `@${r.requester.username}` : r.requester.displayName) : r.payer ? (r.payer.username ? `@${r.payer.username}` : r.payer.displayName) : "Anyone with the link";
  return {
    id: r.id,
    from: who,
    amount: num(r.amount.formatted),
    symbol: r.asset.symbol,
    note: r.note ?? "",
    status: r.status === "cancelled" ? "declined" : r.status,
    createdAt: r.createdAt,
    direction: r.direction,
  };
}

export function mapPaymentLink(l: PaymentLinkDto): PaymentLink {
  return { id: l.id, label: l.label, amount: l.amount ? num(l.amount.formatted) : undefined, symbol: l.asset.symbol, url: l.url, uses: l.views, createdAt: l.createdAt ?? new Date().toISOString(), active: l.active };
}

export function mapRecurring(r: RecurringDto, networkKeyById: Map<string, string>): RecurringPayment {
  return {
    id: r.id,
    recipient: r.recipient.name ?? r.recipient.address,
    recipientHandle: undefined,
    amount: num(r.amount.formatted),
    symbol: r.asset.symbol,
    network: webNetworkId(networkKeyById.get(r.network.id) ?? "") ?? "ethereum",
    frequency: r.frequency,
    nextRun: r.nextRunAt,
    startedAt: r.createdAt ?? r.nextRunAt,
    active: r.active,
    label: r.label,
  };
}
