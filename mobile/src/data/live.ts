import * as E from "@/lib/api/endpoints";
import type * as T from "@/lib/api/types";
import { TOKEN_NAMES } from "@/lib/logos";
import type { AppItem, ApprovalItem, CheckItem, Contact, DeviceItem, Holding, NetworkItem, NotificationItem, Overview, PaymentLinkItem, PaymentRequestItem, Profile, Range, RecurringItem, SecurityData, Series, TxItem, WalletItem } from "./types";

/** Live data from the PAYZEN backend. No fallbacks to sample data: unknown stays unknown. */

const REASON: Record<string, string> = {
  TESTNET_NO_MARKET_VALUE: "Testnet asset · no market value",
  PRICE_UNAVAILABLE: "Price unavailable right now",
  PROVIDER_NOT_CONFIGURED: "No price provider configured",
  BALANCE_NOT_LOADED: "Balance not loaded yet",
  NO_PRICE_SOURCE: "No price source for this asset",
};

let networkCache: T.Network[] | null = null;
async function networks(signal?: AbortSignal) {
  if (!networkCache) networkCache = await E.chain.networks({ signal });
  return networkCache;
}
const netName = (list: T.Network[], id: string) => list.find((n) => n.id === id)?.name ?? id;

export const live = {
  async overview(currency: string, signal?: AbortSignal): Promise<Overview> {
    const [summary, nets, wallets] = await Promise.all([E.portfolio.summary(currency, { signal }), networks(signal), E.wallets.list({ signal })]);
    // Token decimals per holding (USDC has 6, ETH 18…): amount inputs and signing checks depend on them.
    const decimals = new Map<string, number>();
    for (const w of wallets) for (const a of w.accounts) for (const as of a.assets ?? []) decimals.set(`${as.assetId}:${a.id}`, as.decimals);
    const nativeDecimals = (networkId: string) => nets.find((n) => n.id === networkId)?.nativeDecimals ?? 18;
    const holdings: Holding[] = summary.holdings.map((h) => ({
      key: `${h.assetId}:${h.accountId}`,
      assetId: h.assetId,
      walletId: h.walletId,
      accountId: h.accountId,
      symbol: h.symbol,
      marketId: h.marketId ?? null,
      name: TOKEN_NAMES[h.symbol] ?? h.symbol,
      networkId: h.networkId,
      networkName: netName(nets, h.networkId),
      isTestnet: h.isTestnet,
      decimals: decimals.get(`${h.assetId}:${h.accountId}`) ?? nativeDecimals(h.networkId),
      balance: h.balance?.formatted ?? null,
      price: h.price?.value ?? null,
      value: h.value,
      change24h: h.price?.change24hPct ?? null,
      unavailable: h.valueUnavailableReason ? (REASON[h.valueUnavailableReason] ?? h.valueUnavailableReason) : null,
    }));
    const anyValue = holdings.some((h) => h.value !== null);
    const fetched = summary.holdings.map((h) => h.balance?.fetchedAt).filter((x): x is string => !!x).sort();
    return {
      currency: summary.currency,
      total: anyValue ? summary.total : null,
      partial: summary.partial,
      change24hValue: anyValue ? summary.change24h.value : null,
      change24hPct: anyValue ? summary.change24h.pct : null,
      holdings,
      sample: false,
      balancesAsOf: fetched[0] ?? null,
    };
  },

  async history(currency: string, range: Range, signal?: AbortSignal): Promise<Series> {
    const r = await E.portfolio.history(currency, range === "1D" ? "1W" : range, { signal });
    return {
      available: r.available,
      reason: r.available ? null : "Your chart fills in from daily snapshots. PAYZEN doesn't reconstruct past performance.",
      points: r.points.map((p) => ({ t: new Date(p.t).getTime(), v: Number(p.value) })),
      sample: false,
    };
  },

  async assetHistory(): Promise<Series> {
    return { available: false, reason: "Price history isn't available from the PAYZEN API yet.", points: [], sample: false };
  },

  async wallets(signal?: AbortSignal): Promise<WalletItem[]> {
    const list = await E.wallets.list({ signal });
    return list.map((w) => {
      const acc = w.accounts.find((a) => a.family === "evm") ?? w.accounts[0];
      return { id: w.id, name: w.name, kind: w.kind, address: acc?.address ?? "", accountId: acc?.id ?? "", backupConfirmed: w.backupConfirmed, accounts: w.accounts.map((a) => ({ id: a.id, family: a.family, address: a.address })) };
    });
  },

  async refreshBalances(walletIds: string[]) {
    const results = await Promise.allSettled(walletIds.map((id) => E.wallets.refresh(id)));
    return results.flatMap((r) => (r.status === "fulfilled" ? r.value.results : []));
  },

  async activity(cursor?: string, signal?: AbortSignal) {
    const page = await E.txs.list({ cursor, limit: 30 }, { signal });
    return { items: page.items.map(mapTx), nextCursor: page.nextCursor };
  },

  async tx(id: string, signal?: AbortSignal) {
    return mapTx(await E.txs.get(id, { signal }));
  },

  async notifications(signal?: AbortSignal): Promise<NotificationItem[]> {
    return (await E.notifications.list({ signal })).items;
  },

  async contacts(signal?: AbortSignal): Promise<Contact[]> {
    return (await E.payments.recipients({ signal })).map((r) => ({ id: r.id, name: r.name, username: r.username, address: r.address, favorite: r.favorite, lastPaidAt: r.lastPaidAt }));
  },

  async requests(signal?: AbortSignal): Promise<PaymentRequestItem[]> {
    return (await E.payments.requests({ signal })).items.map((r) => ({
      id: r.id,
      reference: r.reference,
      direction: r.direction,
      status: r.status,
      counterparty: r.direction === "incoming" ? (r.requester.username ? `@${r.requester.username}` : r.requester.displayName) : r.payer ? (r.payer.username ? `@${r.payer.username}` : r.payer.displayName) : "Anyone with the QR",
      amount: r.amount.formatted,
      symbol: r.asset.symbol,
      networkName: r.network.name,
      note: r.note,
      createdAt: r.createdAt,
      qrUri: r.qr.uri,
    }));
  },

  async links(signal?: AbortSignal): Promise<PaymentLinkItem[]> {
    return (await E.payments.links({ signal })).map((l) => ({ id: l.id, label: l.label, url: l.url, amount: l.amount?.formatted ?? null, symbol: l.asset.symbol, active: l.active, views: l.views }));
  },

  async recurring(signal?: AbortSignal): Promise<RecurringItem[]> {
    return (await E.payments.recurring({ signal })).map((r) => ({
      id: r.id,
      label: r.label,
      recipient: r.recipient.name ?? r.recipient.address,
      amount: r.amount.formatted,
      symbol: r.asset.symbol,
      networkName: r.network.name,
      frequency: r.frequency,
      nextRunAt: r.nextRunAt,
      active: r.active,
      awaitingApproval: r.executions.filter((e) => e.status === "awaiting_approval").length,
    }));
  },

  async security(signal?: AbortSignal): Promise<SecurityData> {
    const [overview, approvals, devices, apps] = await Promise.all([
      E.security.overview({ signal }),
      E.security.approvals({ signal }),
      E.security.devices({ signal }),
      E.security.apps({ signal }),
    ]);
    const TITLES: Record<string, string> = {
      email_verified: "Email verified",
      new_device_check: "New-device sign-in check",
      backup_confirmed: "Recovery phrase backed up",
      unlimited_approvals: "No unlimited approvals",
      addresses_verified: "Addresses verified by signature",
    };
    const ACTIONS: Record<string, CheckItem["action"]> = {
      backup_confirmed: { label: "Back up", href: "/security/backup" },
      unlimited_approvals: { label: "Review", href: "/security/approvals" },
    };
    return {
      sample: false,
      checklist: overview.checklist.map((c) => ({ id: c.id, title: TITLES[c.id] ?? c.id, ok: c.ok, basis: c.basis, detail: c.detail, action: c.ok ? undefined : ACTIONS[c.id] })),
      approvals: approvals.map(
        (a): ApprovalItem => ({
          id: a.id,
          token: a.token.symbol ?? a.token.address,
          tokenAddress: a.token.address,
          kind: a.kind ?? "erc20",
          networkId: a.networkId,
          spender: a.spender.label ?? "Unrecognised spender",
          spenderAddress: a.spender.address,
          networkName: a.networkId,
          allowance:
            a.kind === "nft_operator"
              ? "Every NFT in this collection"
              : a.allowance
                ? (a.allowance.unlimited ? "Unlimited" : `${a.allowance.formatted} ${a.token.symbol ?? ""}`.trim()) + (a.kind === "permit2" ? " via Permit2" : "")
                : "Not checked yet",
          unlimited: a.allowance?.unlimited ?? false,
          status: a.status,
          notes: a.riskIndicators,
        }),
      ),
      devices: devices.map((d): DeviceItem => ({ id: d.id, name: d.name, platform: d.platform, current: d.current, trusted: d.trusted, lastActiveAt: d.lastActiveAt })),
      apps: apps.map((a): AppItem => ({ id: a.id, name: a.name, domain: a.domain, permissions: a.permissions, connectedAt: a.connectedAt })),
    };
  },

  async profile(signal?: AbortSignal): Promise<Profile> {
    const me = await E.users.me({ signal });
    return { displayName: me.profile.displayName, username: me.profile.username, email: me.email, avatarUrl: me.profile.avatarUrl, avatarPreset: me.profile.avatarPreset ?? null };
  },

  async networks(signal?: AbortSignal): Promise<NetworkItem[]> {
    return (await networks(signal)).map((n) => ({ id: n.id, name: n.name, family: n.family, isTestnet: n.isTestnet, transactable: n.transactable, nativeSymbol: n.nativeSymbol, supportLevel: n.supportLevel }));
  },
};

export function mapTx(t: T.TransactionDto): TxItem {
  return {
    id: t.id,
    direction: t.direction,
    status: t.uiStatus,
    rawStatus: t.status,
    symbol: t.asset.symbol,
    amount: t.amount.formatted,
    fiat: null,
    counterparty: t.direction === "in" ? t.from : t.to,
    counterpartyLabel: null,
    networkId: t.networkId,
    networkName: t.networkName,
    timestamp: t.submittedAt,
    fee: t.fee?.formatted ?? null,
    feeSymbol: t.fee?.symbol ?? null,
    hash: t.hash,
    explorerUrl: t.explorerUrl,
    confirmations: t.confirmations,
    requiredConfirmations: t.requiredConfirmations,
    failureReason: t.failure?.reason ?? null,
    note: t.note,
  };
}

export const resetLiveCache = () => {
  networkCache = null;
};
