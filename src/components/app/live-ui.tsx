"use client";

import { useState } from "react";
import { LineChart, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BACKEND_ENABLED } from "@/lib/api/client";
import { useLive } from "@/lib/live/session";
import { toast } from "@/lib/store/toast";

/** Placeholder where a chart would be, explaining why there is no data (never a fake line). */
export function ChartUnavailable({ reason, loading, height = 240 }: { reason: string | null; loading: boolean; height?: number }) {
  if (loading) return <div style={{ height }} className="pz-skeleton w-full rounded-2xl" aria-hidden />;
  return (
    <div style={{ height }} className="grid place-items-center rounded-2xl bg-card/60 px-6 text-center">
      <div>
        <LineChart className="mx-auto size-6 text-ink-muted" aria-hidden />
        <p className="mt-2 text-[14px] font-medium text-ink">No history to chart yet</p>
        <p className="mt-0.5 max-w-sm text-[13px] text-ink-muted">{reason}</p>
      </div>
    </div>
  );
}

/** Re-reads on-chain balances (live mode only). */
export function RefreshBalancesButton({ size = "sm" }: { size?: "sm" | "md" }) {
  const refresh = useLive((s) => s.refreshBalances);
  const [busy, setBusy] = useState(false);
  if (!BACKEND_ENABLED) return null;
  return (
    <Button
      size={size}
      variant="soft"
      loading={busy}
      leading={<RefreshCw />}
      onClick={async () => {
        setBusy(true);
        try {
          await refresh();
          toast.success("Balances updated", "Read from the network just now.");
        } finally {
          setBusy(false);
        }
      }}
    >
      Refresh balances
    </Button>
  );
}

/** Small honest note under live totals. */
export function LiveValueNote({ partial }: { partial: boolean }) {
  if (!BACKEND_ENABLED || !partial) return null;
  return <p className="mt-2 text-[12.5px] text-ink-muted">Testnet assets have no market value, so they aren&apos;t counted in this total.</p>;
}
