"use client";

import { useMemo } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/currencies";
import { usePrefs } from "@/lib/store/prefs";
import type { ValueRange } from "@/lib/api/portfolio";

const tick = (t: number, range: ValueRange) =>
  new Intl.DateTimeFormat("en-US", range === "24H" ? { hour: "2-digit", minute: "2-digit" } : range === "7D" ? { weekday: "short" } : { month: "short", day: "numeric" }).format(new Date(t));

/**
 * Recorded portfolio value. Points are exact decimal strings; they become numbers only to place
 * the line, and the tooltip shows the exact recorded value.
 */
export function ValueChart({ points, currency, range, height = 260 }: { points: { t: string; value: string; partial: boolean }[]; currency: string; range: ValueRange; height?: number }) {
  const privacy = usePrefs((s) => s.privacyMode);
  const data = useMemo(() => points.map((p) => ({ t: new Date(p.t).getTime(), v: Number(p.value), exact: p.value, partial: p.partial })), [points]);
  const positive = data.length < 2 || data.at(-1)!.v >= data[0]!.v;
  const [lo, hi] = useMemo(() => {
    const v = data.map((d) => d.v);
    const min = Math.min(...v);
    const max = Math.max(...v);
    const pad = (max - min) * 0.18 || max * 0.02 || 1;
    return [min - pad, max + pad];
  }, [data]);
  const tone = positive ? "#00C987" : "#d4434a";
  return (
    <div style={{ height }} role="img" aria-label={`Recorded portfolio value, ${range}, ${data.length} points`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 4, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="pz-mp-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={tone} stopOpacity={0.28} />
              <stop offset="70%" stopColor={tone} stopOpacity={0.06} />
              <stop offset="100%" stopColor={tone} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={(t) => tick(t, range)} tick={{ fill: "#7b8581", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={48} />
          <YAxis domain={[lo, hi]} hide />
          <Tooltip
            cursor={{ stroke: "var(--color-ink)", strokeOpacity: 0.18, strokeDasharray: "4 4" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0]!.payload as (typeof data)[number];
              return (
                <div className="rounded-xl bg-obsidian/95 px-3 py-2 text-[12px] text-paper shadow-lg ring-1 ring-white/10 backdrop-blur">
                  <div className="font-medium tabular">{privacy ? "••••" : formatMoney(p.exact, currency)}</div>
                  <div className="text-silver">{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(p.t))}</div>
                  {p.partial && <div className="mt-0.5 text-[11px] text-mint">Some holdings had no price</div>}
                </div>
              );
            }}
          />
          <Area type="monotone" dataKey="v" stroke={positive ? "var(--color-ink)" : "var(--color-danger)"} strokeWidth={2} fill="url(#pz-mp-fill)" isAnimationActive animationDuration={650} animationEasing="ease-out" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
