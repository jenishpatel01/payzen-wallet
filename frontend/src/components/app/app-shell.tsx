"use client";
import { RippleLink } from "@/components/ui/ripple-button";
import { RippleButton } from "@/components/ui/ripple-button";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, ChevronDown, Eye, EyeOff, Plus, ShieldAlert, X, Zap } from "lucide-react";
import { PayzenLockup, PayzenMark } from "@/components/brand/payzen-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { GooeyMenu } from "@/components/ui/gooey-menu";
import { Pill } from "@/components/ui/primitives";
import { APP_NAV, MOBILE_MORE, MOBILE_NAV, QUICK_ACTIONS } from "./nav-config";
import { NotificationsPanel } from "./notifications-panel";
import { LiveGate } from "./live-gate";
import { usePrefs } from "@/lib/store/prefs";
import { useWallet } from "@/lib/store/wallet";
import { NETWORK_LIST as ALL_NETWORKS } from "@/lib/data/catalog";
import { webNetworkId } from "@/lib/live/networks";
import { ProfileAvatar, ProfileEditorSheet } from "./profile-editor";
import { useProfile } from "@/lib/store/profile";
import { cn } from "@/lib/utils";
import { BACKEND_ENABLED } from "@/lib/api/client";
import { useLive } from "@/lib/live/session";

/** Mode banner: honest about what this build is. */
function DemoStrip() {
  return (
    <aside aria-label="About this build" className="bg-obsidian px-4 py-1.5 text-center text-[11.5px] tracking-snug text-paper/75">
      {BACKEND_ENABLED
        ? "Live wallet on testnets only: test tokens have no value. Mainnet is switched off."
        : "Demo build: sample data and simulated transactions. No real funds move."}
    </aside>
  );
}

function WalletSelector() {
  const wallets = useWallet((s) => s.wallets);
  const active = usePrefs((s) => s.activeWalletId);
  const setActive = usePrefs((s) => s.setActiveWallet);
  const options = ["All wallets", ...wallets.map((w) => w.name)];
  const current = active === "all" ? "All wallets" : (wallets.find((w) => w.id === active)?.name ?? "All wallets");
  return (
    <GooeyMenu
      options={options}
      value={current}
      width={220}
      onSelect={(label) => setActive(label === "All wallets" ? "all" : (wallets.find((w) => w.name === label)?.id ?? "all"))}
      trigger={
        <span className="flex items-center gap-2 text-[13.5px] font-medium text-paper">
          <PayzenMark theme="dark" className="size-4" />
          <span className="max-w-[9rem] truncate">{current}</span>
          <ChevronDown className="size-3.5 text-silver" />
        </span>
      }
      triggerLabel={`${current} (choose wallet)`}
      triggerClassName="h-10 rounded-full px-3.5"
    />
  );
}

function NetworkSelector() {
  const active = usePrefs((s) => s.activeNetwork);
  const setActive = usePrefs((s) => s.setActiveNetwork);
  // Live mode lists only networks the backend can transact on (named by their testnet names).
  const liveNets = useLive((s) => s.networks);
  const liveIds = new Set(liveNets.filter((n) => n.transactable).map((n) => webNetworkId(n.key)));
  const NETWORK_LIST = BACKEND_ENABLED ? ALL_NETWORKS.filter((n) => liveIds.has(n.id)) : ALL_NETWORKS;
  const options = ["All networks", ...NETWORK_LIST.map((n) => n.name)];
  const current = active === "all" ? "All networks" : (NETWORK_LIST.find((n) => n.id === active)?.name ?? "All networks");
  const accent = active === "all" ? "#00C987" : NETWORK_LIST.find((n) => n.id === active)?.accent;
  return (
    <GooeyMenu
      options={options}
      value={current}
      width={210}
      onSelect={(label) => setActive(label === "All networks" ? "all" : (NETWORK_LIST.find((n) => n.name === label)?.id ?? "all"))}
      trigger={
        <span className="flex items-center gap-2 text-[13.5px] font-medium text-paper">
          <span className="size-2.5 rounded-full" style={{ background: accent }} />
          <span className="max-w-[8rem] truncate">{current}</span>
          <ChevronDown className="size-3.5 text-silver" />
        </span>
      }
      triggerLabel={`${current} (choose network)`}
      triggerClassName="h-10 rounded-full px-3.5"
    />
  );
}

function QuickActions() {
  const router = useRouter();
  return (
    <GooeyMenu
      options={QUICK_ACTIONS.map((a) => a.label)}
      width={200}
      align="end"
      onSelect={(label) => {
        const a = QUICK_ACTIONS.find((q) => q.label === label);
        if (a) router.push(a.href);
      }}
      trigger={
        <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-paper">
          <Zap className="size-4 text-mint" /> <span className="hidden xl:inline">Quick actions</span>
        </span>
      }
      triggerLabel="Quick actions"
      triggerClassName="h-10 rounded-full px-3.5"
    />
  );
}

function ProfileMenu() {
  const router = useRouter();
  const openEditor = useProfile((s) => s.openEditor);
  const options = ["Edit profile", "Profile & settings", "Security Center", "Notifications", "Help & support", "Sign out"];
  return (
    <GooeyMenu
      options={options}
      width={210}
      align="end"
      onSelect={(o) => {
        if (o === "Edit profile") return openEditor();
        const to: Record<string, string> = {
          "Profile & settings": "/settings",
          "Security Center": "/security",
          Notifications: "/notifications",
          "Help & support": "/support",
          "Sign out": "/login",
        };
        // Backend mode: revoke the session server-side before leaving (best effort; cookies are cleared by the API).
        if (o === "Sign out" && BACKEND_ENABLED) return void useLive.getState().signOut().finally(() => router.push("/login"));
        router.push(to[o]);
      }}
      optionClassName={(o) => (o === "Sign out" ? "!text-[#f0848a]" : undefined)}
      trigger={<ProfileAvatar size={34} />}
      triggerLabel="Account menu"
      triggerClassName="h-10 rounded-full pl-0.5 pr-0.5"
    />
  );
}

function PrivacyToggle({ className }: { className?: string }) {
  const privacy = usePrefs((s) => s.privacyMode);
  const toggle = usePrefs((s) => s.togglePrivacy);
  return (
    <RippleButton
      type="button"
      onClick={toggle}
      aria-pressed={privacy}
      aria-label={privacy ? "Show balances" : "Hide balances (Privacy Mode)"}
      title="Privacy Mode"
      className={cn(
        "grid size-10 place-items-center rounded-full transition-colors",
        privacy ? "bg-emerald text-obsidian" : "bg-card text-ink ring-1 ring-ink/10 hover:bg-mist",
        className,
      )}
    >
      {privacy ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
    </RippleButton>
  );
}

function BellButton({ onClick }: { onClick: () => void }) {
  const unread = useWallet((s) => s.notifications.filter((n) => !n.read).length);
  return (
    <RippleButton
      type="button"
      onClick={onClick}
      aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
      className="relative grid size-10 place-items-center rounded-full bg-card text-ink ring-1 ring-ink/10 hover:bg-mist"
    >
      <Bell className="size-[18px]" />
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-emerald px-1 text-[10px] font-semibold text-obsidian ring-2 ring-canvas">
          {unread}
        </span>
      )}
    </RippleButton>
  );
}

function SafeModeChip() {
  const safe = usePrefs((s) => s.safeMode);
  if (!safe) return null;
  return (
    <Link href="/security" className="hidden md:block">
      <Pill tone="dark" className="h-7 px-2.5">
        <ShieldAlert className="size-3.5 text-mint" /> Safe Mode on
      </Pill>
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [notifOpen, setNotifOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const isActive = (href: string) => pathname === href || (href !== "/dashboard" && pathname.startsWith(href));
  const title = APP_NAV.find((n) => isActive(n.href))?.label ?? "PAYZEN";

  return (
    <div className="min-h-dvh bg-canvas">
      <DemoStrip />
      <div className="mx-auto flex max-w-[1500px] gap-6 px-3 sm:px-5 lg:px-6">
        {/* Sidebar (desktop) */}
        <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col py-5 lg:flex" aria-label="App">
          <Link href="/" className="px-3 py-2" aria-label="PAYZEN Wallet home">
            <PayzenLockup />
          </Link>
          <nav className="mt-6 flex-1 space-y-0.5" aria-label="Primary">
            {APP_NAV.map((item) => {
              const active = isActive(item.href);
              return (
                <RippleLink
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex h-11 items-center gap-3 rounded-full px-4 text-[14.5px] font-medium tracking-snug transition-colors",
                    active ? "text-canvas" : "text-ink-soft hover:bg-mist hover:text-ink",
                  )}
                >
                  {active && <motion.span layoutId="side-active" className="absolute inset-0 rounded-full bg-ink" transition={{ type: "spring", stiffness: 420, damping: 38 }} />}
                  <item.icon className={cn("relative size-[18px]", active && "text-mint dark:text-[#007a52]")} strokeWidth={1.9} />
                  <span className="relative">{item.label}</span>
                </RippleLink>
              );
            })}
          </nav>
          <SidebarAlert />
        </aside>

        <div className="min-w-0 flex-1 pb-28 lg:pb-10">
          {/* Top bar */}
          <header className="sticky top-0 z-30 -mx-3 flex items-center gap-2 bg-canvas/80 px-3 py-3 backdrop-blur-xl sm:-mx-5 sm:px-5 lg:mx-0 lg:px-0 lg:py-5">
            <Link href="/dashboard" className="lg:hidden" aria-label="Dashboard">
              <PayzenMark className="size-8" />
            </Link>
            <h1 className="ml-1 text-[17px] font-medium tracking-snug text-ink lg:hidden">{title}</h1>
            <div className="hidden items-center gap-1.5 rounded-full bg-obsidian p-1 md:flex">
              <WalletSelector />
              <span className="h-5 w-px bg-white/10" aria-hidden />
              <NetworkSelector />
            </div>
            <SafeModeChip />
            <div className="ml-auto flex items-center gap-2">
              <div className="hidden rounded-full bg-obsidian p-1 md:block">
                <QuickActions />
              </div>
              <ThemeToggle />
              <PrivacyToggle />
              <BellButton onClick={() => setNotifOpen(true)} />
              <div className="rounded-full bg-obsidian p-0.5">
                <ProfileMenu />
              </div>
            </div>
          </header>
          {/* Mobile selectors */}
          <div className="mb-3 flex items-center gap-1.5 overflow-visible md:hidden">
            <div className="flex items-center gap-1 rounded-full bg-obsidian p-1">
              <WalletSelector />
              <span className="h-5 w-px bg-white/10" aria-hidden />
              <NetworkSelector />
            </div>
          </div>

          <main id="main">
            <LiveGate>{children}</LiveGate>
          </main>
        </div>
      </div>

      {/* Bottom navigation (mobile) */}
      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex w-full max-w-md items-center justify-between rounded-full bg-obsidian/95 p-1.5 shadow-[0_20px_40px_-16px_rgb(16_19_19/0.6)] backdrop-blur-xl">
          {MOBILE_NAV.slice(0, 2).map((item) => (
            <MobileTab key={item.href} {...item} active={isActive(item.href)} />
          ))}
          <RippleButton
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="Pay, send, receive or swap"
            className="mx-1 grid size-12 place-items-center rounded-full bg-emerald text-obsidian shadow-[0_0_24px_rgb(0_201_135/0.45)]"
          >
            <Plus className="size-6" strokeWidth={2.4} />
          </RippleButton>
          {MOBILE_NAV.slice(2).map((item) => (
            <MobileTab key={item.href} {...item} active={isActive(item.href)} />
          ))}
        </div>
      </nav>

      <AnimatePresence>
        {moreOpen && (
          <motion.div className="fixed inset-0 z-50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button type="button" aria-label="Close" className="absolute inset-0 bg-obsidian/40 backdrop-blur-sm" onClick={() => setMoreOpen(false)} />
            <motion.div
              initial={{ y: 40 }}
              animate={{ y: 0 }}
              exit={{ y: 40 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
              className="absolute inset-x-3 bottom-24 rounded-[2rem] bg-obsidian p-3 text-paper"
              role="dialog"
              aria-label="Actions"
            >
              <div className="grid grid-cols-3 gap-2">
                {[...QUICK_ACTIONS, ...MOBILE_MORE].map((a) => (
                  <RippleLink
                    key={a.label}
                    href={a.href}
                    onClick={() => setMoreOpen(false)}
                    className="flex flex-col items-center gap-2 rounded-2xl bg-white/[0.06] px-2 py-4 text-center text-[12.5px] font-medium"
                  >
                    <a.icon className="size-5 text-mint" />
                    {a.label}
                  </RippleLink>
                ))}
              </div>
              <RippleButton type="button" onClick={() => setMoreOpen(false)} className="mx-auto mt-3 flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] text-silver">
                <X className="size-4" /> Close
              </RippleButton>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} />
      <ProfileEditorSheet />
    </div>
  );
}

function SidebarAlert() {
  // Select the stable array, derive outside the selector (zustand 5 requires stable selector output).
  const alerts = useWallet((s) => s.alerts);
  const open = alerts.filter((a) => !a.resolved && a.severity !== "low");
  if (open.length === 0) {
    return (
      <div className="pz-tile pz-dots mt-4 rounded-[1.5rem] p-4 text-paper">
        <p className="flex items-center gap-1.5 text-[13px] font-medium">
          <ShieldAlert className="size-4 text-mint" /> All clear
        </p>
        <p className="mt-1 text-[12px] text-silver">No open security alerts.</p>
      </div>
    );
  }
  return (
    <div className="pz-tile pz-dots mt-4 rounded-[1.5rem] p-4 text-paper">
      <p className="flex items-center gap-1.5 text-[13px] font-medium">
        <ShieldAlert className="size-4 text-mint" /> {open.length} security alert{open.length > 1 ? "s" : ""}
      </p>
      <p className="mt-1 line-clamp-2 text-[12px] text-silver">{open[0].title}</p>
      <RippleLink href="/security" className="relative mt-3 inline-flex h-8 items-center rounded-full bg-paper px-3 text-[12.5px] font-medium text-obsidian">
        Review now
      </RippleLink>
    </div>
  );
}

function MobileTab({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Bell; active: boolean }) {
  return (
    <RippleLink
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn("flex h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-medium", active ? "text-paper" : "text-silver")}
    >
      <Icon className={cn("size-5", active && "text-mint")} strokeWidth={1.9} />
      {label}
    </RippleLink>
  );
}
