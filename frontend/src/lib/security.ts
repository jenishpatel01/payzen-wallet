import type { ConnectedApp, Device, SecurityAlert, TokenApproval, Wallet } from "@/lib/types";

export interface HealthItem {
  id: string;
  label: string;
  detail: string;
  impact: number;
  href: string;
  done: boolean;
}

/**
 * Wallet Health score (0–100) and the checklist behind it.
 * Transparent on purpose: every deduction is listed so the score is explainable.
 */
export function walletHealth(input: {
  wallets: Wallet[];
  approvals: TokenApproval[];
  alerts: SecurityAlert[];
  devices: Device[];
  apps: ConnectedApp[];
  safeMode: boolean;
}) {
  const items: HealthItem[] = [];
  const notBacked = input.wallets.filter((w) => !w.backedUp);
  items.push({
    id: "backup",
    label: notBacked.length ? `Back up ${notBacked.map((w) => w.name).join(", ")}` : "All wallets backed up",
    detail: "Your recovery phrase is the only way to restore a self-custody wallet.",
    impact: notBacked.length * 12,
    href: "/settings#wallets",
    done: notBacked.length === 0,
  });
  const highApprovals = input.approvals.filter((a) => a.risk === "high").length;
  const medApprovals = input.approvals.filter((a) => a.risk === "medium").length;
  items.push({
    id: "approvals",
    label: highApprovals + medApprovals ? `Review ${highApprovals + medApprovals} risky approval${highApprovals + medApprovals > 1 ? "s" : ""}` : "No risky approvals",
    detail: "Unlimited or unverified approvals can let a contract move your tokens.",
    impact: highApprovals * 10 + medApprovals * 4,
    href: "/security?tab=approvals",
    done: highApprovals + medApprovals === 0,
  });
  const untrusted = input.devices.filter((d) => !d.trusted).length;
  items.push({
    id: "devices",
    label: untrusted ? `${untrusted} unrecognised device${untrusted > 1 ? "s" : ""}` : "All devices recognised",
    detail: "End sessions you don't recognise.",
    impact: untrusted * 12,
    href: "/security?tab=devices",
    done: untrusted === 0,
  });
  const riskyApps = input.apps.filter((a) => a.risk === "high").length;
  items.push({
    id: "apps",
    label: riskyApps ? `Disconnect ${riskyApps} risky app${riskyApps > 1 ? "s" : ""}` : "Connected apps look safe",
    detail: "Apps you no longer use shouldn't keep access to your address.",
    impact: riskyApps * 6,
    href: "/security?tab=apps",
    done: riskyApps === 0,
  });
  items.push({
    id: "safe",
    label: input.safeMode ? "Safe Mode is on" : "Turn on Safe Mode",
    detail: "Adds confirmations for large and first-time transfers.",
    impact: input.safeMode ? 0 : 5,
    href: "/security",
    done: input.safeMode,
  });
  // Alerts describe the same issues as the checklist (devices, approvals, backups),
  // so they are listed but not deducted twice.
  const openAlerts = input.alerts.filter((a) => !a.resolved);
  const score = Math.max(0, Math.min(100, 100 - items.reduce((s, i) => s + i.impact, 0)));
  const grade = score >= 85 ? "Strong" : score >= 65 ? "Good" : score >= 45 ? "Needs attention" : "At risk";
  return { score, grade, items, openAlerts };
}
