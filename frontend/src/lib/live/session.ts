"use client";

import { create } from "zustand";
import { BACKEND_ENABLED, errorMessage } from "@/lib/api/client";
import { authApi } from "@/lib/api/auth";
import { chainApi, notificationsApi, paymentsApi, portfolioApi, securityApi, txApi, usersApi, walletsApi } from "@/lib/api/endpoints";
import type { AssetDto, NetworkDto, PortfolioSummary, SecurityOverview, SessionDto, UserMe, WalletDto } from "@/lib/api/types";
import { useWallet } from "@/lib/store/wallet";
import { usePrefs } from "@/lib/store/prefs";
import { useProfile } from "@/lib/store/profile";
import { isPreset } from "@/lib/avatar-presets";
import { applyLiveNetworkNames, backendNetworkFor } from "./networks";
import { toast } from "@/lib/store/toast";
import type { UserSettingsDto } from "@/lib/api/types";
import { mapApp, mapApproval, mapDevice, mapNotification, mapPaymentLink, mapPaymentRequest, mapRecipient, mapRecurring, mapSecurityEvent, mapTransaction, mapWallets } from "./mappers";

/**
 * Live (backend) mode: session state and data sync.
 *
 * `sync()` loads every area in parallel; one failing area records an error
 * and leaves the others working. Results are mapped into the existing
 * stores, so screens render real data with their existing design. Nothing
 * here touches keys: wallets are public addresses, keys live in the vault.
 */

export type LiveStatus = "demo" | "checking" | "signed-out" | "ready";
type Area = "wallets" | "portfolio" | "transactions" | "payments" | "security" | "notifications" | "profile";

interface LiveState {
  status: LiveStatus;
  user: { id: string; email: string; role: string } | null;
  me: UserMe | null;
  networks: NetworkDto[];
  assets: AssetDto[];
  walletDtos: WalletDto[];
  summary: PortfolioSummary | null;
  securityOverview: SecurityOverview | null;
  sessions: SessionDto[];
  /** Areas that failed in the last sync, with a user-facing message */
  errors: Partial<Record<Area, string>>;
  syncing: boolean;
  lastSyncAt: number | null;
  bootstrap: () => Promise<LiveStatus>;
  sync: (areas?: Area[]) => Promise<void>;
  refreshBalances: () => Promise<void>;
  markSignedOut: () => void;
  signOut: (everywhere?: boolean) => Promise<void>;
}

const ALL: Area[] = ["profile", "wallets", "portfolio", "transactions", "payments", "security", "notifications"];

/** true while server values are being written into prefs, so the settings sync doesn't echo them back */
let applyingServer = false;

export const useLive = create<LiveState>()((set, get) => ({
  status: BACKEND_ENABLED ? "checking" : "demo",
  user: null,
  me: null,
  networks: [],
  assets: [],
  walletDtos: [],
  summary: null,
  securityOverview: null,
  sessions: [],
  errors: {},
  syncing: false,
  lastSyncAt: null,

  bootstrap: async () => {
    if (!BACKEND_ENABLED) return "demo";
    try {
      const s = await authApi.session();
      if (!s.authenticated) {
        set({ status: "signed-out", user: null });
        return "signed-out";
      }
      set({ user: s.user });
      if (!get().networks.length) {
        const [networks, assets] = await Promise.all([chainApi.networks(true), chainApi.assets()]);
        applyLiveNetworkNames(networks);
        set({ networks, assets });
      }
      await get().sync();
      set({ status: "ready" });
      return "ready";
    } catch {
      // Network failure: keep "checking" so the gate can show an offline state rather than signing the user out.
      set({ errors: { ...get().errors, profile: "Can't reach PAYZEN right now. Check your connection." } });
      return "checking";
    }
  },

  sync: async (areas = ALL) => {
    if (!BACKEND_ENABLED) return;
    set({ syncing: true });
    const want = new Set(areas);
    const errors: Partial<Record<Area, string>> = { ...get().errors };
    const run = async <T>(area: Area, fn: () => Promise<T>): Promise<T | undefined> => {
      if (!want.has(area)) return undefined;
      try {
        const v = await fn();
        delete errors[area];
        return v;
      } catch (e) {
        errors[area] = errorMessage(e, "Couldn't load this right now.");
        return undefined;
      }
    };

    const [me, walletDtos, summary, txPage, requests, links, recurring, recipients, security, notifications] = await Promise.all([
      run("profile", usersApi.me),
      run("wallets", walletsApi.list),
      run("portfolio", () => portfolioApi.summary("USD")),
      run("transactions", () => txApi.list({ limit: 100 })),
      run("payments", paymentsApi.requests),
      run("payments", paymentsApi.links),
      run("payments", paymentsApi.recurring),
      run("payments", paymentsApi.recipients),
      run("security", () => Promise.all([securityApi.overview(), securityApi.approvals(), securityApi.devices(), securityApi.apps(), securityApi.events(), securityApi.sessions()])),
      run("notifications", notificationsApi.list),
    ]);

    const s = get();
    const networks = s.networks;
    const keyById = new Map(networks.map((n) => [n.id, n.key]));
    const nextWalletDtos = walletDtos ?? s.walletDtos;
    const nextSummary = summary ?? s.summary;
    const patch: Partial<ReturnType<typeof useWallet.getState>> = {};

    if (walletDtos || summary) patch.wallets = mapWallets(nextWalletDtos, nextSummary, networks);
    if (recipients) patch.contacts = recipients.map(mapRecipient);
    if (txPage) {
      const byAddr = new Map<string, string>();
      for (const w of nextWalletDtos) for (const a of w.accounts) byAddr.set(a.address.toLowerCase(), w.id);
      const contacts = patch.contacts ?? useWallet.getState().contacts;
      const labels = new Map(contacts.map((c) => [c.address.toLowerCase(), c.name]));
      patch.transactions = txPage.items.map((t) => mapTransaction(t, byAddr, labels, keyById));
    }
    if (requests) patch.paymentRequests = requests.items.map(mapPaymentRequest);
    if (links) patch.paymentLinks = links.map(mapPaymentLink);
    if (recurring) patch.recurring = recurring.map((r) => mapRecurring(r, keyById));
    if (security) {
      const [, approvals, devices, apps, events] = security;
      patch.approvals = approvals.filter((a) => a.status === "active").map((a) => mapApproval(a, keyById));
      patch.devices = devices.map(mapDevice);
      patch.apps = apps.map(mapApp);
      patch.alerts = events.items.map(mapSecurityEvent);
    }
    if (notifications) patch.notifications = notifications.items.map(mapNotification);
    if (me?.profile.username) patch.username = me.profile.username;
    useWallet.setState(patch);

    if (me) {
      useProfile.setState({ name: me.profile.displayName, email: me.email, bio: me.profile.bio ?? "", location: me.profile.location ?? me.profile.country ?? "", avatar: me.profile.avatarUrl, avatarPreset: isPreset(me.profile.avatarPreset) ? me.profile.avatarPreset : null });
      const st = me.settings;
      if (st) {
        applyingServer = true;
        usePrefs.setState({ privacyMode: st.privacyMode, hideDust: st.hideDust, safeMode: st.safeMode, copilotAutoExplain: st.copilotAutoExplain, notifications: st.notifications, testnets: st.showTestnets, currency: st.currency });
        applyingServer = false;
      }
    }

    set({
      me: me ?? s.me,
      walletDtos: nextWalletDtos,
      summary: nextSummary,
      securityOverview: security ? security[0] : s.securityOverview,
      sessions: security ? security[5] : s.sessions,
      errors,
      syncing: false,
      lastSyncAt: Date.now(),
    });
  },

  /** Re-reads on-chain balances for every wallet, then re-syncs wallets + portfolio. */
  refreshBalances: async () => {
    await Promise.allSettled(get().walletDtos.map((w) => walletsApi.refreshBalances(w.id)));
    await get().sync(["wallets", "portfolio", "transactions"]);
  },

  markSignedOut: () => set({ status: "signed-out", user: null, me: null, walletDtos: [], summary: null }),

  signOut: async (everywhere = false) => {
    await authApi.logout(everywhere).catch(() => undefined);
    get().markSignedOut();
  },
}));

/** Helpers screens use to turn their local selections into backend ids. */
export function liveIds() {
  const s = useLive.getState();
  return {
    network: (webId: string) => s.networks.find((n) => n.transactable && (n.key === webId || (webId === "bnb" && n.key === "bsc"))) ?? null,
    asset: (networkId: string, symbol: string) => s.assets.find((a) => a.networkId === networkId && a.symbol.toUpperCase() === symbol.toUpperCase()) ?? null,
    account: (walletId: string, family: "evm" | "solana" = "evm") => s.walletDtos.find((w) => w.id === walletId)?.accounts.find((a) => a.family === family) ?? null,
  };
}

type SyncedPrefs = Pick<UserSettingsDto, "privacyMode" | "hideDust" | "safeMode" | "copilotAutoExplain" | "notifications" | "currency" | "showTestnets" | "defaultNetworkId">;

function pickSettings(): SyncedPrefs {
  const p = usePrefs.getState();
  return {
    privacyMode: p.privacyMode,
    hideDust: p.hideDust,
    safeMode: p.safeMode,
    copilotAutoExplain: p.copilotAutoExplain,
    notifications: p.notifications,
    currency: p.currency,
    showTestnets: p.testnets,
    defaultNetworkId: backendNetworkFor(p.defaultNetwork, useLive.getState().networks)?.id ?? null,
  };
}

/**
 * Live mode: save preference changes to the account (debounced), so settings
 * follow the user across devices. Returns an unsubscribe function.
 */
export function startSettingsSync() {
  let last = pickSettings();
  let timer: number | undefined;
  return usePrefs.subscribe(() => {
    const next = pickSettings();
    if (applyingServer) {
      last = next;
      return;
    }
    const diff: Partial<SyncedPrefs> = {};
    for (const k of Object.keys(next) as (keyof SyncedPrefs)[]) if (JSON.stringify(next[k]) !== JSON.stringify(last[k])) Object.assign(diff, { [k]: next[k] });
    last = next;
    if (!Object.keys(diff).length) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      usersApi.updateSettings(diff).catch((e) => {
        toast.danger("Couldn't save your settings", errorMessage(e));
        void useLive.getState().sync(["profile"]);
      });
    }, 600);
  });
}
