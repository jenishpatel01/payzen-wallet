"use client";

import { useEffect, useMemo, useState } from "react";
import { BACKEND_ENABLED, errorMessage } from "@/lib/api/client";
import { portfolioApi } from "@/lib/api/endpoints";
import { historyReasonText } from "@/lib/history-reason";
import { historySeries } from "@/lib/portfolio";
import type { PricePoint, TimeRange } from "@/lib/types";

type LiveRange = "1W" | "1M" | "3M" | "1Y" | "ALL";
const toLive = (r: TimeRange): LiveRange => (r === "1D" ? "1W" : r);

export interface HistoryResult {
  series: PricePoint[] | null;
  /** Why there is no chart (live mode), e.g. "No priced holdings yet" */
  reason: string | null;
  loading: boolean;
}

/**
 * Portfolio value over time.
 * Demo mode: the generated sample series (labelled demo app-wide).
 * Live mode: the backend's history, or its reason when there isn't one. Never a made-up line.
 */
export function usePortfolioHistory(range: TimeRange, total: number, seed: number): HistoryResult {
  const demo = useMemo(() => (BACKEND_ENABLED ? null : historySeries(total, range, seed)), [total, range, seed]);
  const [live, setLive] = useState<{ key: string; series: PricePoint[] | null; reason: string | null } | null>(null);
  const key = `${toLive(range)}`;

  useEffect(() => {
    if (!BACKEND_ENABLED) return;
    let alive = true;
    portfolioApi
      .history(toLive(range))
      .then((h) => {
        if (!alive) return;
        const points = h.points.map((p) => ({ t: new Date(p.t).getTime(), value: Number(p.value) })).filter((p) => Number.isFinite(p.value));
        setLive({ key, series: h.available && points.length > 1 ? points : null, reason: h.available && points.length > 1 ? null : historyReasonText(h.reason) });
      })
      .catch((e) => alive && setLive({ key, series: null, reason: errorMessage(e, "Couldn't load history right now.") }));
    return () => {
      alive = false;
    };
  }, [range, key]);

  if (!BACKEND_ENABLED) return { series: demo, reason: null, loading: false };
  if (!live || live.key !== key) return { series: null, reason: null, loading: true };
  return { series: live.series, reason: live.reason, loading: false };
}
