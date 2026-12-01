"use client";

import { useMemo } from "react";
import { Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usePrefs } from "@/lib/store/prefs";
import { formatFiat } from "@/lib/format";
import type { PricePoint, TimeRange } from "@/lib/types";

const fmtTick = (t: number, range: TimeRange) =>
  new Intl.DateTimeFormat("en-US", range === "1D" ? { hour: "2-digit", minute: "2-digit" } : range === "1W" ? { weekday: "short" } : { month: "short", day: "numeric" }).format(new Date(t));

/** Portfolio/asset performance area chart (template monochrome line + soft fill). */
export function PerformanceChart({ data, range, height = 240, positive = true }: { data: PricePoint[]; range: TimeRange; height?: number; positive?: boolean }) {
  const privacy = usePrefs((s) => s.privacyMode);
  const currency = usePrefs((s) => s.currency);
  const [min, max] = useMemo(() => {
    const v = data.map((d) => d.value);
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    const pad = (hi - lo) * 0.15 || hi * 0.02;
    return [lo - pad, hi + pad];
  }, [data]);
  const stroke = positive ? "var(--color-ink)" : "var(--color-danger)";
  return (
    <div style={{ height }} role="img" aria-label={`Performance chart, ${range}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <defs>
            <linearGradient id="pz-perf" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={positive ? "#00C987" : "#d4434a"} stopOpacity={0.22} />
              <stop offset="100%" stopColor={positive ? "#00C987" : "#d4434a"} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="t" tickFormatter={(t) => fmtTick(t, range)} tick={{ fill: "#7b8581", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={42} />
          <YAxis domain={[min, max]} hide />
          <Tooltip
            cursor={{ stroke: "var(--color-ink)", strokeOpacity: 0.2, strokeDasharray: "4 4" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as PricePoint;
              return (
                <div className="rounded-xl bg-obsidian px-3 py-2 text-[12px] text-paper shadow-lg ring-1 ring-white/10">
                  <div className="font-medium tabular">{privacy ? "••••" : formatFiat(p.value, currency)}</div>
                  <div className="text-silver">{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(p.t))}</div>
                </div>
              );
            }}
          />
          <Area type="monotone" dataKey="value" stroke={stroke} strokeWidth={2} fill="url(#pz-perf)" isAnimationActive animationDuration={700} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export const ALLOCATION_SHADES = ["var(--color-ink)", "#00C987", "#6b7571", "#8FF0C9", "#A6B0AC", "var(--color-ink-soft)", "#D6F7E9", "#7b8581", "#c9d0cd"];

/** Allocation donut. */
export function AllocationDonut({ data, size = 180 }: { data: { symbol: string; name: string; accent: string; pct: number; valueUsd: number }[]; size?: number }) {
  return (
    <div style={{ width: size, height: size }} role="img" aria-label={`Allocation: ${data.map((d) => `${d.symbol} ${d.pct.toFixed(1)}%`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="pct" nameKey="symbol" innerRadius="66%" outerRadius="100%" paddingAngle={2} stroke="none" isAnimationActive animationDuration={700}>
            {data.map((d, i) => (
              <Cell key={d.symbol} fill={ALLOCATION_SHADES[i % ALLOCATION_SHADES.length]} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Tiny inline sparkline. */
export function Sparkline({ values, width = 84, height = 28, positive }: { values: number[]; width?: number; height?: number; positive?: boolean }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * width},${height - ((v - lo) / (hi - lo || 1)) * (height - 4) - 2}`).join(" ");
  const up = positive ?? values[values.length - 1] >= values[0];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <polyline points={pts} fill="none" stroke={up ? "#00A06C" : "#d4434a"} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
