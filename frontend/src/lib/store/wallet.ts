"use client";

import { create } from "zustand";
import { BACKEND_ENABLED, errorMessage } from "@/lib/api/client";
import { notificationsApi, paymentsApi, securityApi, usersApi, walletsApi } from "@/lib/api/endpoints";
import { toast } from "@/lib/store/toast";
import {
  APPROVALS,
  CONNECTED_APPS,
  CONTACTS,
  DEVICES,
  NOTIFICATIONS,
  PAYMENT_LINKS,
  PAYMENT_REQUESTS,
  RECURRING,
  SECURITY_ALERTS,
  TRANSACTIONS,
  WALLETS,
} from "@/lib/data/account";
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

/**
 * In-memory account state for the frontend build.
 *
 * Seeded from demo data and intentionally NOT persisted. Private keys and
 * recovery phrases are never stored here or anywhere else in this app.
 * When a backend exists, these actions become thin wrappers around API calls.
 */
interface WalletState {
  wallets: Wallet[];
  transactions: Transaction[];
  contacts: Contact[];
  approvals: TokenApproval[];
  apps: ConnectedApp[];
  devices: Device[];
  alerts: SecurityAlert[];
  notifications: Notification[];
  paymentRequests: PaymentRequest[];
  recurring: RecurringPayment[];
  paymentLinks: PaymentLink[];
  username: string;

  addTransaction: (tx: Transaction) => void;
  updateTransaction: (id: string, patch: Partial<Transaction>) => void;
  revokeApproval: (id: string) => void;
  setApprovalLimit: (id: string, allowance: number) => void;
  disconnectApp: (id: string) => void;
  removeDevice: (id: string) => void;
  trustDevice: (id: string) => void;
  resolveAlert: (id: string) => void;
  markAllNotificationsRead: () => void;
  markNotificationRead: (id: string) => void;
  pushNotification: (n: Omit<Notification, "id" | "createdAt" | "read">) => void;
  addPaymentRequest: (r: PaymentRequest) => void;
  updatePaymentRequest: (id: string, patch: Partial<PaymentRequest>) => void;
  addRecurring: (r: RecurringPayment) => void;
  updateRecurring: (id: string, patch: Partial<RecurringPayment>) => void;
  removeRecurring: (id: string) => void;
  addPaymentLink: (l: PaymentLink) => void;
  togglePaymentLink: (id: string) => void;
  addContact: (c: Contact) => void;
  toggleFavorite: (id: string) => void;
  renameWallet: (id: string, name: string) => void;
  addWallet: (w: Wallet) => void;
  markBackedUp: (id: string) => void;
  setUsername: (u: string) => void;
}

/**
 * Backend mode: every mutation below also calls the API. The local update is
 * optimistic; if the API refuses, the user sees why and the affected area is
 * re-synced from the server, so the screen never keeps a change that didn't happen.
 */
type SyncArea = "wallets" | "portfolio" | "transactions" | "payments" | "security" | "notifications" | "profile";
const resync = (areas: SyncArea[]) => import("@/lib/live/session").then((m) => m.useLive.getState().sync(areas));
function persist(call: () => Promise<unknown>, areas: SyncArea[], failTitle = "Couldn't save that change") {
  if (!BACKEND_ENABLED) return;
  void call()
    .then(() => resync(areas))
    .catch((e) => {
      toast.danger(failTitle, errorMessage(e));
      void resync(areas);
    });
}
/** Turns a symbol (+ optional web network) into backend ids for create calls. */
async function liveTarget(symbol: string, web?: string) {
  const { liveIds, useLive } = await import("@/lib/live/session");
  const ids = liveIds();
  const nets = useLive.getState().networks.filter((n) => n.transactable && n.family === "evm" && (!web || n.key === web || (web === "bnb" && n.key === "bsc")));
  for (const n of nets) {
    const asset = ids.asset(n.id, symbol);
    if (asset) {
      const wallet = useLive.getState().walletDtos.find((w) => w.accounts.some((a) => a.family === "evm"));
      const account = wallet?.accounts.find((a) => a.family === "evm");
      if (!account) throw new Error("Create or import a wallet first.");
      return { networkId: n.id, assetId: asset.id, accountId: account.id };
    }
  }
  throw new Error(`${symbol} isn't available on the supported testnets.`);
}

const uid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// Backend mode starts EMPTY and is filled by lib/live/session.ts; sample data never shows next to real data.
const SEED = BACKEND_ENABLED
  ? { wallets: [], transactions: [], contacts: [], approvals: [], apps: [], devices: [], alerts: [], notifications: [], paymentRequests: [], recurring: [], paymentLinks: [], username: "" }
  : { wallets: WALLETS, transactions: TRANSACTIONS, contacts: CONTACTS, approvals: APPROVALS, apps: CONNECTED_APPS, devices: DEVICES, alerts: SECURITY_ALERTS, notifications: NOTIFICATIONS, paymentRequests: PAYMENT_REQUESTS, recurring: RECURRING, paymentLinks: PAYMENT_LINKS, username: "aarav" };

export const useWallet = create<WalletState>()((set) => ({
  ...SEED,

  addTransaction: (tx) => set((s) => ({ transactions: [tx, ...s.transactions] })),
  updateTransaction: (id, patch) =>
    set((s) => ({ transactions: s.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
  // Live mode never "revokes" locally: revoking is an on-chain transaction signed in the Security Center.
  revokeApproval: (id) => set((s) => ({ approvals: s.approvals.filter((a) => a.id !== id) })),
  setApprovalLimit: (id, allowance) =>
    set((s) => ({
      approvals: s.approvals.map((a) =>
        a.id === id ? { ...a, allowance, risk: a.verified ? "low" : a.risk === "high" ? "medium" : a.risk } : a,
      ),
    })),
  disconnectApp: (id) => {
    set((s) => ({ apps: s.apps.filter((a) => a.id !== id) }));
    persist(() => securityApi.disconnectApp(id), ["security"]);
  },
  removeDevice: (id) => {
    set((s) => ({ devices: s.devices.filter((d) => d.id !== id) }));
    persist(() => securityApi.removeDevice(id), ["security"]);
  },
  trustDevice: (id) => {
    set((s) => ({ devices: s.devices.map((d) => (d.id === id ? { ...d, trusted: true } : d)) }));
    persist(() => securityApi.trustDevice(id), ["security"]);
  },
  resolveAlert: (id) => {
    set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, resolved: true } : a)) }));
    persist(() => securityApi.resolveEvent(id), ["security"]);
  },
  markAllNotificationsRead: () => {
    set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) }));
    persist(() => notificationsApi.readAll(), ["notifications"]);
  },
  markNotificationRead: (id) => {
    set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
    persist(() => notificationsApi.read(id), ["notifications"]);
  },
  pushNotification: (n) =>
    set((s) => ({
      notifications: [{ ...n, id: uid("n"), createdAt: new Date().toISOString(), read: false }, ...s.notifications],
    })),
  addPaymentRequest: (r) => {
    set((s) => ({ paymentRequests: [r, ...s.paymentRequests] }));
    persist(async () => {
      const t = await liveTarget(r.symbol);
      const { newIdempotencyKey } = await import("@/lib/api/client");
      return paymentsApi.createRequest({ networkId: t.networkId, assetId: t.assetId, amount: String(r.amount), receiveAccountId: t.accountId, payerUsername: r.from.startsWith("@") ? r.from.slice(1) : undefined, note: r.note || undefined }, newIdempotencyKey());
    }, ["payments"], "Couldn't create the request");
  },
  updatePaymentRequest: (id, patch) => {
    const before = useWallet.getState().paymentRequests.find((r) => r.id === id);
    set((s) => ({ paymentRequests: s.paymentRequests.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
    if (patch.status === "declined" && before) persist(() => (before.direction === "incoming" ? paymentsApi.declineRequest(id) : paymentsApi.cancelRequest(id)), ["payments"]);
  },
  addRecurring: (r) => {
    set((s) => ({ recurring: [r, ...s.recurring] }));
    persist(async () => {
      const t = await liveTarget(r.symbol, r.network);
      return paymentsApi.createRecurring({ label: r.label, accountId: t.accountId, networkId: t.networkId, assetId: t.assetId, to: r.recipientHandle ? `@${r.recipientHandle.replace(/^@/, "")}` : r.recipient, amount: String(r.amount), frequency: r.frequency.toUpperCase() as "WEEKLY", startAt: r.nextRun });
    }, ["payments"], "Couldn't schedule the payment");
  },
  updateRecurring: (id, patch) => {
    set((s) => ({ recurring: s.recurring.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
    if (patch.active !== undefined || patch.label !== undefined) persist(() => paymentsApi.updateRecurring(id, { active: patch.active, label: patch.label }), ["payments"]);
  },
  removeRecurring: (id) => {
    set((s) => ({ recurring: s.recurring.filter((r) => r.id !== id) }));
    persist(() => paymentsApi.cancelRecurring(id), ["payments"]);
  },
  addPaymentLink: (l) => {
    set((s) => ({ paymentLinks: [l, ...s.paymentLinks] }));
    persist(async () => {
      const t = await liveTarget(l.symbol);
      return paymentsApi.createLink({ label: l.label, networkId: t.networkId, assetId: t.assetId, amount: l.amount !== undefined ? String(l.amount) : undefined, receiveAccountId: t.accountId });
    }, ["payments"], "Couldn't create the link");
  },
  togglePaymentLink: (id) => {
    const link = useWallet.getState().paymentLinks.find((l) => l.id === id);
    set((s) => ({ paymentLinks: s.paymentLinks.map((l) => (l.id === id ? { ...l, active: !l.active } : l)) }));
    if (link) persist(() => paymentsApi.setLinkActive(id, !link.active), ["payments"]);
  },
  addContact: (c) => {
    set((s) => ({ contacts: [c, ...s.contacts] }));
    persist(() => paymentsApi.addRecipient({ name: c.name, family: c.network === "solana" ? "SOLANA" : "EVM", ...(c.handle ? { username: c.handle.replace(/^@/, "") } : { address: c.address }), favorite: c.favorite }), ["payments"], "Couldn't save the contact");
  },
  toggleFavorite: (id) => {
    const c = useWallet.getState().contacts.find((x) => x.id === id);
    set((s) => ({ contacts: s.contacts.map((x) => (x.id === id ? { ...x, favorite: !x.favorite } : x)) }));
    if (c) persist(() => paymentsApi.updateRecipient(id, { favorite: !c.favorite }), ["payments"]);
  },
  renameWallet: (id, name) => {
    set((s) => ({ wallets: s.wallets.map((w) => (w.id === id ? { ...w, name } : w)) }));
    persist(() => walletsApi.update(id, { name }), ["wallets"]);
  },
  addWallet: (w) => set((s) => ({ wallets: [...s.wallets, w] })),
  markBackedUp: (id) => set((s) => ({ wallets: s.wallets.map((w) => (w.id === id ? { ...w, backedUp: true } : w)) })),
  setUsername: (username) => {
    set({ username });
    persist(() => usersApi.claimUsername(username), ["profile"], "Couldn't claim that username");
  },
}));

export const newId = uid;
