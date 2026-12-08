import type { ToastTone } from "@/lib/store/toast";

export interface ScanSummary {
  tone: ToastTone;
  title: string;
  description: string;
}

/**
 * What to say after scanning each testnet for approvals. A network that couldn't be read is
 * never counted as checked: "no approvals" there is unknown, not clean.
 */
export function scanSummary(found: number, total: number, unchecked: string[]): ScanSummary {
  const checked = total - unchecked.length;
  if (checked <= 0)
    return { tone: "danger", title: "Scan failed", description: total ? "None of the testnets could be checked. Try again shortly." : "No testnet is available to scan right now." };
  const result = found ? `${found} approval${found > 1 ? "s" : ""} found` : "No token approvals found";
  if (unchecked.length) return { tone: "warning", title: "Scan incomplete", description: `${result} on ${checked} of ${total} testnets. Couldn't check ${unchecked.join(", ")}.` };
  return { tone: "info", title: "Scan finished", description: `${result} across ${total} testnets.` };
}
