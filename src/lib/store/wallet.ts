"use client";

import { create } from "zustand";
import { BACKEND_ENABLED } from "@/lib/api/client";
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
  revokeApproval: (id) => set((s) => ({ approvals: s.approvals.filter((a) => a.id !== id) })),
  setApprovalLimit: (id, allowance) =>
    set((s) => ({
      approvals: s.approvals.map((a) =>
        a.id === id ? { ...a, allowance, risk: a.verified ? "low" : a.risk === "high" ? "medium" : a.risk } : a,
      ),
    })),
  disconnectApp: (id) => set((s) => ({ apps: s.apps.filter((a) => a.id !== id) })),
  removeDevice: (id) => set((s) => ({ devices: s.devices.filter((d) => d.id !== id) })),
  trustDevice: (id) => set((s) => ({ devices: s.devices.map((d) => (d.id === id ? { ...d, trusted: true } : d)) })),
  resolveAlert: (id) => set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, resolved: true } : a)) })),
  markAllNotificationsRead: () => set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) })),
  markNotificationRead: (id) =>
    set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) })),
  pushNotification: (n) =>
    set((s) => ({
      notifications: [{ ...n, id: uid("n"), createdAt: new Date().toISOString(), read: false }, ...s.notifications],
    })),
  addPaymentRequest: (r) => set((s) => ({ paymentRequests: [r, ...s.paymentRequests] })),
  updatePaymentRequest: (id, patch) =>
    set((s) => ({ paymentRequests: s.paymentRequests.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
  addRecurring: (r) => set((s) => ({ recurring: [r, ...s.recurring] })),
  updateRecurring: (id, patch) =>
    set((s) => ({ recurring: s.recurring.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
  removeRecurring: (id) => set((s) => ({ recurring: s.recurring.filter((r) => r.id !== id) })),
  addPaymentLink: (l) => set((s) => ({ paymentLinks: [l, ...s.paymentLinks] })),
  togglePaymentLink: (id) =>
    set((s) => ({ paymentLinks: s.paymentLinks.map((l) => (l.id === id ? { ...l, active: !l.active } : l)) })),
  addContact: (c) => set((s) => ({ contacts: [c, ...s.contacts] })),
  toggleFavorite: (id) =>
    set((s) => ({ contacts: s.contacts.map((c) => (c.id === id ? { ...c, favorite: !c.favorite } : c)) })),
  renameWallet: (id, name) => set((s) => ({ wallets: s.wallets.map((w) => (w.id === id ? { ...w, name } : w)) })),
  addWallet: (w) => set((s) => ({ wallets: [...s.wallets, w] })),
  markBackedUp: (id) => set((s) => ({ wallets: s.wallets.map((w) => (w.id === id ? { ...w, backedUp: true } : w)) })),
  setUsername: (username) => set({ username }),
}));

export const newId = uid;
