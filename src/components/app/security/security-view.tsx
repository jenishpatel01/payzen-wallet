"use client";
import { RippleLink } from "@/components/ui/ripple-button";
import { RippleButton } from "@/components/ui/ripple-button";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertOctagon,
  AppWindow,
  BadgeCheck,
  Check,
  ChevronRight,
  KeyRound,
  Laptop,
  MonitorSmartphone,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState, Field, Input, Pill, RiskBadge, Segmented, Switch } from "@/components/ui/primitives";
import { Sheet } from "@/components/ui/sheet";
import { TokenBadge } from "@/components/ui/token-badge";
import { usePrefs } from "@/lib/store/prefs";
import { useWallet } from "@/lib/store/wallet";
import { toast } from "@/lib/store/toast";
import { walletHealth } from "@/lib/security";
import { analyzeApproval } from "@/lib/services/copilot";
import { getNetwork } from "@/lib/data/catalog";
import { formatAmount, shortAddress, timeAgo } from "@/lib/format";
import type { Device, TokenApproval } from "@/lib/types";
import { cn } from "@/lib/utils";
import { BACKEND_ENABLED } from "@/lib/api/client";
import { LiveApprovals, LiveOverview, LiveRecovery } from "./live-security";

type Tab = "overview" | "approvals" | "apps" | "devices" | "alerts" | "recovery";
const TABS: { value: Tab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "approvals", label: "Approvals" },
  { value: "apps", label: "Connected apps" },
  { value: "devices", label: "Devices" },
  { value: "alerts", label: "Alerts" },
  { value: "recovery", label: "Recovery" },
];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Overview({ go }: { go: (t: Tab) => void }) {
  const s = useWallet();
  const safeMode = usePrefs((p) => p.safeMode);
  const setSafeMode = usePrefs((p) => p.setSafeMode);
  const prefs = usePrefs();
  const health = walletHealth({ wallets: s.wallets, approvals: s.approvals, alerts: s.alerts, devices: s.devices, apps: s.apps, safeMode });
  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <Card tone="dark" className="pz-dots p-6">
        <p className="relative text-[13px] text-silver">Wallet Health</p>
        <div className="relative mt-4 flex items-center gap-5">
          <div className="grid size-28 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(#00C987 0 ${health.score}%, rgb(245 247 246 / 0.1) ${health.score}% 100%)` }}>
            <span className="grid size-[5.6rem] place-items-center rounded-full bg-graphite text-[34px] font-medium tracking-display">{health.score}</span>
          </div>
          <div>
            <p className="text-[20px] font-medium tracking-snug">{health.grade}</p>
            <p className="mt-1 text-[12.5px] text-silver">Every point is explained in the checklist. Nothing is hidden.</p>
          </div>
        </div>
        <div className="relative mt-6 rounded-2xl bg-white/[0.06] p-4">
          <Switch
            checked={safeMode}
            onChange={(v) => {
              setSafeMode(v);
              toast.success(v ? "Safe Mode on" : "Safe Mode off", v ? "Large and first-time transfers now need extra confirmation." : undefined);
            }}
            label="Safe Mode"
            description="Extra confirmation for large, first-time or risky transactions."
            tone="dark"
          />
        </div>
      </Card>
      <Card className="p-5">
        <CardHeader title="Security checklist" subtitle={`${health.items.filter((i) => i.done).length} of ${health.items.length} complete`} />
        <ul className="mt-3 space-y-2">
          {health.items.map((i) => (
            <li key={i.id}>
              <RippleLink href={i.href} className="flex items-center gap-3 rounded-2xl bg-card p-3.5 shadow-sm transition-colors hover:bg-card/70">
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", i.done ? "bg-emerald/12 text-emerald-deep" : "bg-warning/12 text-warning")}>
                  {i.done ? <Check className="size-4" /> : <TriangleAlert className="size-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium text-ink">{i.label}</span>
                  <span className="block text-[12.5px] text-ink-muted">{i.detail}</span>
                </span>
                {!i.done && <Pill tone="warning">−{i.impact}</Pill>}
                <ChevronRight className="size-4 text-ink-muted" />
              </RippleLink>
            </li>
          ))}
        </ul>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <RippleButton type="button" onClick={() => go("alerts")} className="flex items-center justify-between rounded-2xl bg-obsidian px-4 py-3 text-left text-[13.5px] text-paper">
            <span className="flex items-center gap-2"><ShieldAlert className="size-4 text-mint" /> {health.openAlerts.length} open alert{health.openAlerts.length === 1 ? "" : "s"}</span>
            <ChevronRight className="size-4 text-silver" />
          </RippleButton>
          <RippleButton type="button" onClick={() => go("approvals")} className="flex items-center justify-between rounded-2xl bg-card px-4 py-3 text-left text-[13.5px] shadow-sm">
            <span className="flex items-center gap-2"><KeyRound className="size-4" /> {s.approvals.length} active approvals</span>
            <ChevronRight className="size-4 text-ink-muted" />
          </RippleButton>
        </div>
      </Card>
      <Card className="p-5 lg:col-span-2">
        <CardHeader title="Transaction warnings" subtitle="What PAYZEN checks before you sign" />
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Switch checked={prefs.copilotAutoExplain} onChange={prefs.setCopilotAutoExplain} label="Explain every transaction" description="Copilot analysis appears automatically on the review screen." />
          <Switch checked disabled label="Address-poisoning detection" description="Always on. Warns when an address only resembles a saved contact." onChange={() => undefined} />
          <Switch checked disabled label="Unlimited approval warnings" description="Always on. Flags requests to spend an unlimited amount of a token." onChange={() => undefined} />
          <Switch checked={prefs.hideDust} onChange={prefs.setHideDust} label="Hide dust and spam tokens" description="Hides balances under $1, often used in scams." />
        </div>
      </Card>
    </div>
  );
}

function Approvals() {
  const approvals = useWallet((s) => s.approvals);
  const revoke = useWallet((s) => s.revokeApproval);
  const setLimit = useWallet((s) => s.setApprovalLimit);
  const addTx = useWallet((s) => s.addTransaction);
  const resolveAlert = useWallet((s) => s.resolveAlert);
  const [active, setActive] = useState<TokenApproval | null>(null);
  const [mode, setMode] = useState<"revoke" | "limit">("revoke");
  const [limit, setLimitValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"all" | "risky">("all");
  const list = filter === "risky" ? approvals.filter((a) => a.risk !== "low") : approvals;
  const analysis = active ? analyzeApproval(active) : null;

  const confirm = async () => {
    if (!active) return;
    setBusy(true);
    await wait(1400);
    if (mode === "revoke") {
      revoke(active.id);
      addTx({
        id: `tx-rv-${Date.now().toString(36)}`,
        hash: `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join("")}`,
        walletId: "w-main",
        direction: "approval",
        status: "confirmed",
        network: active.network,
        symbol: active.symbol,
        amount: 0,
        counterparty: `Revoked: ${active.spender}`,
        feeUsd: active.network === "ethereum" ? 0.94 : 0.01,
        usdValue: 0,
        timestamp: new Date().toISOString(),
        category: "DeFi",
      });
      if (active.risk === "high") resolveAlert("s2");
      toast.success("Approval revoked", `${active.spender} can no longer spend your ${active.symbol}.`);
    } else {
      setLimit(active.id, Number(limit));
      toast.success("Limit updated", `${active.spender} can spend up to ${formatAmount(Number(limit), active.symbol)}.`);
    }
    setBusy(false);
    setActive(null);
  };

  return (
    <div className="space-y-4">
      <Card className="relative overflow-hidden p-5">
        <div aria-hidden className="absolute inset-0 bg-[linear-gradient(120deg,#e9fbf3,#f5f7f6_50%,#d6f7e9)] dark:bg-[linear-gradient(120deg,#0f2f25,#141a18_50%,#0f3a2b)]" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-[17px] font-medium tracking-snug"><ShieldCheck className="size-5 text-emerald-deep" /> Approval Firewall</p>
            <p className="mt-1 max-w-xl text-[13.5px] text-ink-soft">Approvals let apps spend your tokens without asking each time. Review spending limits and revoke anything you don&apos;t use.</p>
          </div>
          <Segmented label="Filter" size="sm" value={filter} onChange={setFilter} options={[{ value: "all", label: `All (${approvals.length})` }, { value: "risky", label: `Needs review (${approvals.filter((a) => a.risk !== "low").length})` }]} />
        </div>
      </Card>
      {list.length === 0 ? (
        <Card>
          <EmptyState icon={ShieldCheck} title="Nothing to review" body="No approvals match this filter." />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((a) => (
            <Card key={a.id} tone="white" className={cn("p-4", a.risk === "high" && "ring-1 ring-danger/30")}>
              <div className="flex items-start gap-3">
                <TokenBadge symbol={a.symbol} size={40} network={a.network} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-[14.5px] font-medium text-ink">
                    {a.spender} {a.verified && <BadgeCheck className="size-4 text-emerald-deep" aria-label="Verified contract" />}
                  </p>
                  <p className="font-mono text-[11.5px] text-ink-muted">{shortAddress(a.spenderAddress)} · {getNetwork(a.network).name}</p>
                </div>
                <RiskBadge risk={a.risk} />
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-[12px]">
                <div className="rounded-xl bg-mist p-2">
                  <dt className="text-ink-muted">Spending limit</dt>
                  <dd className={cn("mt-0.5 font-medium", a.allowance === null && "text-danger")}>{a.allowance === null ? "Unlimited" : formatAmount(a.allowance, a.symbol)}</dd>
                </div>
                <div className="rounded-xl bg-mist p-2">
                  <dt className="text-ink-muted">Approved</dt>
                  <dd className="mt-0.5 font-medium" suppressHydrationWarning>{timeAgo(a.approvedAt)}</dd>
                </div>
                <div className="rounded-xl bg-mist p-2">
                  <dt className="text-ink-muted">Last used</dt>
                  <dd className="mt-0.5 font-medium" suppressHydrationWarning>{a.lastUsedAt ? timeAgo(a.lastUsedAt) : "Never"}</dd>
                </div>
              </dl>
              {a.reason && <p className="mt-3 text-[12.5px] text-ink-soft">{a.reason}</p>}
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="destructive" onClick={() => { setMode("revoke"); setActive(a); }}>
                  Revoke
                </Button>
                <Button size="sm" variant="soft" onClick={() => { setMode("limit"); setLimitValue(a.allowance ? String(a.allowance) : "250"); setActive(a); }}>
                  Set a limit
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Sheet
        open={!!active}
        onClose={() => !busy && setActive(null)}
        dismissible={!busy}
        title={mode === "revoke" ? "Revoke approval" : "Set a spending limit"}
        description={active ? `${active.spender} · ${active.symbol} on ${getNetwork(active.network).name}` : undefined}
        footer={
          <div className="flex gap-2">
            <Button variant="soft" onClick={() => setActive(null)} disabled={busy}>Cancel</Button>
            <Button className="flex-1" variant={mode === "revoke" ? "destructive" : "primary"} loading={busy} disabled={mode === "limit" && !(Number(limit) > 0)} onClick={confirm}>
              {mode === "revoke" ? "Revoke approval" : "Update limit"}
            </Button>
          </div>
        }
      >
        {analysis && (
          <div className="space-y-4">
            <section className="rounded-[1.5rem] bg-obsidian p-4 text-paper" aria-label="Copilot">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[13px] font-medium"><Sparkles className="size-4 text-mint" /> Copilot</span>
                <RiskBadge risk={analysis.risk} />
              </div>
              <p className="mt-2 text-[14px] leading-relaxed">{analysis.summary}</p>
              <ul className="mt-2 space-y-1 text-[12.5px] text-paper/80">
                {analysis.riskReasons.map((r) => <li key={r}>• {r}</li>)}
              </ul>
              <p className="mt-2 text-[12.5px] text-mint">{analysis.recommendation}</p>
            </section>
            {mode === "limit" && active && (
              <Field label={`New limit in ${active.symbol}`} htmlFor="limit" hint="Set it to what you expect to spend with this app.">
                <Input id="limit" inputMode="decimal" value={limit} onChange={(e) => setLimitValue(e.target.value.replace(/[^0-9.]/g, ""))} />
              </Field>
            )}
            <p className="text-[12.5px] text-ink-muted">{analysis.feeExplanation} Simulated in this demo.</p>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function Apps() {
  const apps = useWallet((s) => s.apps);
  const disconnect = useWallet((s) => s.disconnectApp);
  if (!apps.length) return <Card><EmptyState icon={AppWindow} title="No connected apps" body="Apps you connect to will appear here." /></Card>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {apps.map((a) => (
        <Card key={a.id} tone="white" className="p-4">
          <div className="flex items-start gap-3">
            <span className="pz-tile grid size-11 place-items-center rounded-2xl text-[15px] font-semibold text-paper">{a.name[0]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-medium">{a.name}</p>
              <p className="text-[12.5px] text-ink-muted">{a.domain} · {getNetwork(a.network).name}</p>
            </div>
            <RiskBadge risk={a.risk} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {a.permissions.map((p) => <Pill key={p}>{p}</Pill>)}
          </div>
          <p className="mt-3 text-[12px] text-ink-muted" suppressHydrationWarning>Connected {timeAgo(a.connectedAt)} · last active {timeAgo(a.lastActiveAt)}</p>
          <Button size="sm" variant={a.risk === "high" ? "destructive" : "soft"} className="mt-3" onClick={() => { disconnect(a.id); toast.success(`Disconnected ${a.name}`, "It can no longer see your address or request signatures."); }}>
            Disconnect
          </Button>
        </Card>
      ))}
    </div>
  );
}

const DEVICE_ICON: Record<Device["platform"], typeof Laptop> = { ios: Smartphone, android: Smartphone, macos: Laptop, windows: Laptop, web: MonitorSmartphone };

function Devices() {
  const devices = useWallet((s) => s.devices);
  const remove = useWallet((s) => s.removeDevice);
  const trust = useWallet((s) => s.trustDevice);
  const resolveAlert = useWallet((s) => s.resolveAlert);
  return (
    <Card className="p-2 sm:p-3">
      <ul className="divide-y divide-line">
        {devices.map((d) => {
          const Icon = DEVICE_ICON[d.platform];
          return (
            <li key={d.id} className="flex flex-wrap items-center gap-3 p-3">
              <span className={cn("grid size-11 place-items-center rounded-2xl", d.trusted ? "pz-tile text-paper" : "bg-danger/10 text-danger")}>
                <Icon className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[14.5px] font-medium">
                  {d.name} {d.current && <Pill tone="emerald">This device</Pill>} {!d.trusted && <Pill tone="danger">Unrecognised</Pill>}
                </p>
                <p className="text-[12.5px] text-ink-muted" suppressHydrationWarning>{d.location} · active {timeAgo(d.lastActiveAt)}</p>
              </div>
              {!d.current && (
                <div className="flex gap-2">
                  {!d.trusted && <Button size="sm" variant="soft" onClick={() => { trust(d.id); resolveAlert("s1"); toast.success("Device marked as yours"); }}>It&apos;s me</Button>}
                  <Button size="sm" variant={d.trusted ? "soft" : "destructive"} onClick={() => { remove(d.id); if (!d.trusted) resolveAlert("s1"); toast.success("Session ended", `${d.name} has been signed out.`); }}>
                    End session
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Alerts() {
  const alerts = useWallet((s) => s.alerts);
  const resolve = useWallet((s) => s.resolveAlert);
  const sorted = useMemo(() => [...alerts].sort((a, b) => Number(a.resolved) - Number(b.resolved)), [alerts]);
  return (
    <div className="space-y-2">
      {sorted.map((a) => (
        <Card key={a.id} tone={a.resolved ? "mist" : "white"} className={cn("flex flex-wrap items-start gap-3 p-4", a.resolved && "opacity-70")}>
          <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", a.resolved ? "bg-emerald/12 text-emerald-deep" : a.severity === "high" ? "bg-danger/10 text-danger" : a.severity === "medium" ? "bg-warning/12 text-warning" : "bg-info/10 text-info")}>
            {a.resolved ? <Check className="size-4" /> : <AlertOctagon className="size-4" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-medium">
              {a.title} {a.resolved ? <Pill tone="emerald">Resolved</Pill> : <RiskBadge risk={a.severity} />}
            </p>
            <p className="mt-0.5 text-[13px] text-ink-soft">{a.detail}</p>
            <p className="mt-1 text-[12px] text-ink-muted" suppressHydrationWarning>{timeAgo(a.createdAt)}</p>
          </div>
          {!a.resolved && (
            <Button size="sm" variant="soft" onClick={() => { resolve(a.id); toast.success("Alert resolved"); }}>
              Mark resolved
            </Button>
          )}
        </Card>
      ))}
    </div>
  );
}

function Recovery() {
  const wallets = useWallet((s) => s.wallets);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <Card className="p-5">
        <CardHeader title="Backup status" subtitle="Recovery phrases are never stored by PAYZEN" />
        <ul className="mt-3 space-y-2">
          {wallets.map((w) => (
            <li key={w.id} className="flex items-center gap-3 rounded-2xl bg-card p-3.5 shadow-sm">
              <span className={cn("grid size-9 place-items-center rounded-full", w.backedUp ? "bg-emerald/12 text-emerald-deep" : "bg-warning/12 text-warning")}>
                {w.backedUp ? <Check className="size-4" /> : <TriangleAlert className="size-4" />}
              </span>
              <span className="flex-1">
                <span className="block text-[14px] font-medium">{w.name}</span>
                <span className="text-[12.5px] text-ink-muted">{w.kind === "hardware" ? "Hardware wallet" : "Self-custody"} · {w.backedUp ? "Backed up" : "Not backed up"}</span>
              </span>
              {!w.backedUp && <Button size="sm" href={`/onboarding/backup?wallet=${w.id}`}>Back up</Button>}
            </li>
          ))}
        </ul>
      </Card>
      <Card tone="dark" className="pz-dots p-5">
        <p className="relative flex items-center gap-2 text-[17px] font-medium"><KeyRound className="size-5 text-mint" /> How recovery works</p>
        <ul className="relative mt-4 space-y-3 text-[13.5px] text-paper/85">
          <li>• Your recovery phrase is the master key to your wallet. Anyone with it controls your funds.</li>
          <li>• PAYZEN never sees, stores or asks for it. Support will never ask for it either.</li>
          <li>• Keep it offline: written down, in two safe places. Never in screenshots, email or cloud notes.</li>
          <li>• Lost device? Install PAYZEN on a new one and restore with the phrase, then end the old session from Devices.</li>
        </ul>
      </Card>
    </div>
  );
}

export function SecurityView() {
  const params = useSearchParams();
  const router = useRouter();
  const initial = (params.get("tab") as Tab) ?? "overview";
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.value === initial) ? initial : "overview");
  const go = (t: Tab) => {
    setTab(t);
    router.replace(`/security?tab=${t}`, { scroll: false });
  };
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-medium tracking-display text-ink">Security Center</h1>
        <p className="text-[14px] text-ink-muted">Complete visibility. Intelligent control.</p>
      </div>
      <div className="max-w-full overflow-x-auto pb-1 [scrollbar-width:none]">
        <Segmented label="Security section" value={tab} onChange={go} options={TABS} />
      </div>
      {tab === "overview" && (BACKEND_ENABLED ? <LiveOverview /> : <Overview go={go} />)}
      {tab === "approvals" && (BACKEND_ENABLED ? <LiveApprovals /> : <Approvals />)}
      {tab === "apps" && <Apps />}
      {tab === "devices" && <Devices />}
      {tab === "alerts" && <Alerts />}
      {tab === "recovery" && (BACKEND_ENABLED ? <LiveRecovery /> : <Recovery />)}
      <span className="sr-only" aria-live="polite">{tab}</span>
    </div>
  );
}
