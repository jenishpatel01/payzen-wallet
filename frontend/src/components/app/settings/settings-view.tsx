"use client";
import { RippleAnchor, RippleLink } from "@/components/ui/ripple-button";

import { useState } from "react";
import { Bell, ChevronRight, Coins, Eye, Fingerprint, Globe2, IdCard, KeyRound, Laptop, Palette, Pencil, Plus, ShieldCheck, User, Wallet as WalletIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Field, Input, Pill, Segmented, Select, Switch } from "@/components/ui/primitives";
import { ProfileAvatar } from "@/components/app/profile-editor";
import { AccountSection } from "@/components/app/settings/account-section";
import { useProfile } from "@/lib/store/profile";
import { Sheet } from "@/components/ui/sheet";
import { Fiat } from "@/components/ui/amount";
import { usePrefs, type MotionPreference } from "@/lib/store/prefs";
import { useWallet } from "@/lib/store/wallet";
import { toast } from "@/lib/store/toast";
import { DEMO_USER } from "@/lib/data/account";
import { NETWORK_LIST } from "@/lib/data/catalog";
import { BACKEND_ENABLED } from "@/lib/api/client";
import { useLive } from "@/lib/live/session";
import { webNetworkId } from "@/lib/live/networks";
import { walletValue } from "@/lib/portfolio";
import { shortAddress, timeAgo } from "@/lib/format";
import type { FiatCurrency, NetworkId } from "@/lib/types";
import { DEMO_CURRENCIES, FIAT_CATALOGUE } from "@/lib/currencies";
import { useFx } from "@/lib/live/fx";

const SECTIONS = [
  { id: "profile", label: "Profile", icon: User },
  ...(BACKEND_ENABLED ? [{ id: "account", label: "Account", icon: IdCard }] : []),
  { id: "wallets", label: "Wallets", icon: WalletIcon },
  { id: "networks", label: "Networks", icon: Globe2 },
  { id: "currency", label: "Currency", icon: Coins },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "privacy", label: "Privacy", icon: Eye },
  { id: "devices", label: "Devices", icon: Laptop },
  { id: "appearance", label: "Appearance", icon: Palette },
];

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28">
      <Card className="p-5 sm:p-6">
        <h2 className="text-[18px] font-medium tracking-snug">{title}</h2>
        {description && <p className="mt-0.5 text-[13.5px] text-ink-muted">{description}</p>}
        <div className="mt-5">{children}</div>
      </Card>
    </section>
  );
}

export function SettingsView() {
  const prefs = usePrefs();
  const wallets = useWallet((s) => s.wallets);
  const devices = useWallet((s) => s.devices);
  const username = useWallet((s) => s.username);
  const rename = useWallet((s) => s.renameWallet);
  const profile = useProfile();
  const me = useLive((s) => s.me);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [biometrics, setBiometrics] = useState(true);
  const [autoLock, setAutoLock] = useState("5");
  const [analytics, setAnalytics] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [pin, setPin] = useState({ current: "", next: "", confirm: "" });

  const pinError = pin.next && !/^\d{6}$/.test(pin.next) ? "Use exactly 6 digits." : pin.confirm && pin.confirm !== pin.next ? "PINs don't match." : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
      <nav aria-label="Settings sections" className="lg:sticky lg:top-24 lg:self-start">
        <h1 className="mb-3 text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Settings</h1>
        <ul className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] lg:flex-col lg:overflow-visible">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <RippleAnchor href={`#${s.id}`} className="flex h-10 items-center gap-2.5 whitespace-nowrap rounded-full px-3.5 text-[14px] font-medium text-ink-soft transition-colors hover:bg-mist hover:text-ink">
                <s.icon className="size-4" /> {s.label}
              </RippleAnchor>
            </li>
          ))}
        </ul>
      </nav>

      <div className="space-y-4">
        <Section id="profile" title="Personal profile" description={BACKEND_ENABLED ? "Your name, photo and details. Saved to your PAYZEN account." : "Your name, photo and details. Saved on this device."}>
          <div className="flex flex-wrap items-start gap-5">
            <ProfileAvatar size={88} className="ring-4 ring-white" />
            <div className="min-w-0 flex-1">
              <p className="text-[20px] font-medium tracking-snug">{profile.name}</p>
              <p className="text-[13px] text-ink-muted" suppressHydrationWarning>
                {BACKEND_ENABLED
                  ? `${me?.profile.username ? `@${me.profile.username}` : "No username yet"}${me ? ` · member since ${timeAgo(me.createdAt)}` : ""}`
                  : `@${username} · ${DEMO_USER.tier} · member since ${timeAgo(DEMO_USER.joinedAt)}`}
              </p>
              {profile.bio && <p className="mt-2 max-w-lg text-[14px] leading-relaxed text-ink-soft">{profile.bio}</p>}
              <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-ink-soft">
                <div className="flex gap-1.5">
                  <dt className="text-ink-muted">Email</dt>
                  <dd>{profile.email}</dd>
                </div>
                {profile.location && (
                  <div className="flex gap-1.5">
                    <dt className="text-ink-muted">Location</dt>
                    <dd>{profile.location}</dd>
                  </div>
                )}
              </dl>
            </div>
            <div className="flex gap-2">
              <Button size="sm" leading={<Pencil />} onClick={profile.openEditor}>
                Edit profile
              </Button>
              <Button href={BACKEND_ENABLED ? "#account" : "/payments?tab=identity"} variant="soft" size="sm">
                Edit @username
              </Button>
            </div>
          </div>
        </Section>

        {BACKEND_ENABLED && (
          <Section id="account" title="Account" description="Your name, @username, email, phone and password. Saved to your PAYZEN account.">
            <AccountSection />
          </Section>
        )}

        <Section id="wallets" title="Wallet management" description="Self-custody wallets live on your device. PAYZEN never holds your keys.">
          <ul className="space-y-2">
            {wallets.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-card p-3.5 shadow-sm">
                <span className="pz-tile grid size-10 place-items-center rounded-xl">
                  <WalletIcon className="size-4 text-mint" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-[14.5px] font-medium">
                    {w.name} <Pill tone={w.kind === "hardware" ? "info" : "neutral"}>{w.kind === "hardware" ? "Hardware" : "Self-custody"}</Pill>
                    {!w.backedUp && <Pill tone="warning">Not backed up</Pill>}
                  </p>
                  <p className="font-mono text-[12px] text-ink-muted">{shortAddress(w.address)}</p>
                </div>
                <Fiat usd={walletValue(w)} className="text-[14px] font-medium" />
                <Button size="icon" variant="ghost" aria-label={`Rename ${w.name}`} onClick={() => setEditing({ id: w.id, name: w.name })}>
                  <Pencil />
                </Button>
                {!w.backedUp && (
                  <Button size="sm" href={`/onboarding/backup?wallet=${w.id}`}>
                    Back up
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" leading={<Plus />} href="/onboarding/create">
              Create a new wallet
            </Button>
            <Button size="sm" variant="soft" leading={<KeyRound />} href="/onboarding/import">
              Import a wallet
            </Button>
          </div>
        </Section>

        <Section id="networks" title="Network preferences">
          {BACKEND_ENABLED && <LiveNetworkStatus />}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Default network for sending" htmlFor="def-net">
              <Select id="def-net" value={prefs.defaultNetwork} onChange={(e) => prefs.setDefaultNetwork(e.target.value as NetworkId)}>
                {pickableNetworks().map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Show balances from" htmlFor="act-net">
              <Select id="act-net" value={prefs.activeNetwork} onChange={(e) => prefs.setActiveNetwork(e.target.value as NetworkId | "all")}>
                <option value="all">All networks</option>
                {pickableNetworks().map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-5">
            <Switch checked={prefs.testnets} onChange={prefs.setTestnets} label="Show test networks" description="For developers. Testnet tokens have no value." />
          </div>
        </Section>

        <Section id="currency" title="Currency preferences" description="Every balance and fee is shown in this currency. Your holdings keep their own currency; only the display changes.">
          <div className="max-w-xs">
            <Field label="Display currency" htmlFor="fiat">
              <Select id="fiat" value={prefs.currency} onChange={(e) => prefs.setCurrency(e.target.value as FiatCurrency)}>
                {FIAT_CATALOGUE.filter((c) => BACKEND_ENABLED || DEMO_CURRENCIES.includes(c.code)).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <CurrencyRateNote currency={prefs.currency} />
        </Section>

        <Section id="security" title="Security settings">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[15px] font-medium">App PIN</p>
                <p className="text-[13px] text-ink-muted">Six digits, required to open PAYZEN and approve transfers.</p>
              </div>
              <Button size="sm" variant="soft" onClick={() => setPinOpen(true)}>
                Change PIN
              </Button>
            </div>
            <Switch checked={biometrics} onChange={(v) => { setBiometrics(v); toast.success(v ? "Biometric unlock on" : "Biometric unlock off"); }} label="Biometric unlock" description="Use Face ID, Touch ID or Windows Hello instead of your PIN." />
            <Switch checked={prefs.safeMode} onChange={prefs.setSafeMode} label="Safe Mode" description="Extra confirmation for large, first-time or risky transfers." />
            <Field label="Auto-lock after" htmlFor="autolock">
              <Select id="autolock" value={autoLock} onChange={(e) => setAutoLock(e.target.value)} className="max-w-xs">
                <option value="1">1 minute</option>
                <option value="5">5 minutes</option>
                <option value="15">15 minutes</option>
                <option value="60">1 hour</option>
              </Select>
            </Field>
            <RippleLink href="/security" className="flex items-center justify-between rounded-2xl bg-card px-4 py-3 text-[14px] font-medium shadow-sm">
              <span className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-emerald-deep" /> Open the Security Center
              </span>
              <ChevronRight className="size-4 text-ink-muted" />
            </RippleLink>
          </div>
        </Section>

        <Section id="notifications" title="Notification settings">
          <div className="space-y-5">
            <Switch checked={prefs.notifications.transactions} onChange={(v) => prefs.setNotification("transactions", v)} label="Transactions" description="Incoming funds, confirmations and failures." />
            <Switch checked={prefs.notifications.security} onChange={(v) => prefs.setNotification("security", v)} label="Security alerts" description="New sign-ins, risky approvals and suspicious activity. Recommended." />
            <Switch checked={prefs.notifications.payments} onChange={(v) => prefs.setNotification("payments", v)} label="Payments" description="Requests, links and recurring payment reminders." />
            <Switch checked={prefs.notifications.market} onChange={(v) => prefs.setNotification("market", v)} label="Market moves" description="Large price changes in assets you hold." />
            <Switch checked={prefs.notifications.productNews} onChange={(v) => prefs.setNotification("productNews", v)} label="Product news" description="New features and improvements." />
          </div>
        </Section>

        <Section id="privacy" title="Privacy settings">
          <div className="space-y-5">
            <Switch checked={prefs.privacyMode} onChange={prefs.setPrivacyMode} label="Privacy Mode" description="Hide balances, asset values and amounts on screen. Toggle anytime with the eye in the top bar." />
            <Switch checked={prefs.hideDust} onChange={prefs.setHideDust} label="Hide small balances" description="Hide assets worth less than $1." />
            <Switch checked={analytics} onChange={setAnalytics} label="Share anonymous usage data" description="Off by default. Never includes addresses or balances." />
          </div>
        </Section>

        <Section id="devices" title="Connected devices">
          <ul className="space-y-2">
            {devices.map((d) => (
              <li key={d.id} className="flex items-center gap-3 rounded-2xl bg-card p-3 shadow-sm">
                <Laptop className="size-4 text-ink-muted" />
                <span className="flex-1 text-[14px]">
                  {d.name} <span className="text-ink-muted">· {d.location}</span>
                </span>
                {d.current ? <Pill tone="emerald">This device</Pill> : !d.trusted ? <Pill tone="danger">Unrecognised</Pill> : null}
              </li>
            ))}
          </ul>
          <Button href="/security?tab=devices" size="sm" variant="soft" className="mt-3">
            Manage sessions
          </Button>
        </Section>

        <Section id="appearance" title="Appearance">
          <p className="mb-2 text-[13px] font-medium text-ink-soft">Motion</p>
          <Segmented<MotionPreference>
            label="Motion"
            value={prefs.motion}
            onChange={prefs.setMotion}
            options={[
              { value: "system", label: "Match system" },
              { value: "reduced", label: "Reduced" },
              { value: "full", label: "Full" },
            ]}
          />
          <p className="mt-2 text-[12.5px] text-ink-muted">Reduced motion replaces movement with simple fades and pauses decorative animation.</p>
        </Section>
      </div>

      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Rename wallet" size="sm" footer={<Button block disabled={!editing?.name.trim()} onClick={() => { if (editing) { rename(editing.id, editing.name.trim()); toast.success("Wallet renamed"); } setEditing(null); }}>Save</Button>}>
        <Field label="Wallet name" htmlFor="wname">
          <Input id="wname" value={editing?.name ?? ""} onChange={(e) => editing && setEditing({ ...editing, name: e.target.value })} maxLength={24} />
        </Field>
      </Sheet>

      <Sheet
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title="Change PIN"
        size="sm"
        footer={
          <Button
            block
            disabled={pin.current.length !== 6 || !!pinError || !pin.confirm}
            onClick={() => {
              setPinOpen(false);
              setPin({ current: "", next: "", confirm: "" });
              toast.success("PIN updated");
            }}
          >
            Update PIN
          </Button>
        }
      >
        <div className="space-y-3">
          {(["current", "next", "confirm"] as const).map((k) => (
            <Field key={k} label={k === "current" ? "Current PIN" : k === "next" ? "New PIN" : "Confirm new PIN"} htmlFor={`pin-${k}`} error={k === "confirm" ? pinError ?? undefined : undefined}>
              <Input id={`pin-${k}`} type="password" inputMode="numeric" maxLength={6} autoComplete="off" value={pin[k]} onChange={(e) => setPin({ ...pin, [k]: e.target.value.replace(/\D/g, "") })} />
            </Field>
          ))}
          <p className="flex items-center gap-1.5 text-[12px] text-ink-muted">
            <Fingerprint className="size-3.5" /> Demo: PINs aren&apos;t stored anywhere.
          </p>
        </div>
      </Sheet>
    </div>
  );
}

/** Demo: every catalogue network. Live: only networks the backend can transact on (by their testnet names). */
function pickableNetworks() {
  if (!BACKEND_ENABLED) return NETWORK_LIST;
  const live = new Set(useLive.getState().networks.filter((n) => n.transactable).map((n) => webNetworkId(n.key)));
  return NETWORK_LIST.filter((n) => live.has(n.id));
}

/** Live network status straight from the backend: nothing is called supported unless it is. */
function LiveNetworkStatus() {
  const networks = useLive((s) => s.networks);
  const rows = [...networks].sort((a, b) => Number(b.transactable) - Number(a.transactable) || a.name.localeCompare(b.name));
  return (
    <div className="mb-5 rounded-2xl bg-card p-4 shadow-sm">
      <p className="text-[14px] font-medium text-ink">Network status</p>
      <p className="text-[12.5px] text-ink-muted">Live from PAYZEN. Mainnets stay off until the security audit; EVM signing works in this browser, Solana signing isn&apos;t available on the web yet.</p>
      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {rows.map((n) => (
          <li key={n.id} className="flex items-center justify-between gap-2 rounded-xl bg-mist px-3 py-2 text-[13px]">
            <span className="truncate text-ink">{n.name}</span>
            <Pill tone={n.transactable && n.family === "evm" ? "emerald" : n.transactable ? "info" : "neutral"}>
              {n.transactable && n.family === "evm" ? "Send & receive" : n.transactable ? "Receive only (web)" : n.isTestnet ? "Unavailable" : "Off (mainnet)"}
            </Pill>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Where the display rate comes from, or why there is none (values then stay in USD). */
function CurrencyRateNote({ currency }: { currency: FiatCurrency }) {
  const rate = useFx((s) => s.rates[currency]);
  const status = useFx((s) => s.status);
  if (!BACKEND_ENABLED) return <p className="mt-2 text-[12.5px] text-ink-muted">Demo mode uses illustrative rates. Signed in, rates come from the market-data provider.</p>;
  if (currency === "USD") return <p className="mt-2 text-[12.5px] text-ink-muted">Values are priced in USD directly.</p>;
  if (!rate)
    return (
      <p className="mt-2 text-[12.5px] text-warning" role="status">
        {status === "loading" ? "Loading the exchange rate…" : `No ${currency} rate is available right now, so values are shown in USD.`}
      </p>
    );
  return (
    <p className="mt-2 text-[12.5px] text-ink-muted">
      1 USD = {rate.rate.replace(/(\.\d{4})\d+$/, "$1")} {currency} · {rate.source} · updated {timeAgo(rate.asOf)}
      {rate.stale && <span className="ml-1 text-warning">(stale: the provider has not updated it recently)</span>}
    </p>
  );
}
