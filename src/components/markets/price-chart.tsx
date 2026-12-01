"use client";

import { useMemo } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatPrice } from "@/lib/market/format";
import type { ChartPoint, ChartRange, TradeCurrency } from "@/lib/market/types";

const tickFmt: Record<ChartRange, Intl.DateTimeFormatOptions> = {
  "1H": { hour: "2-digit", minute: "2-digit" },
  "24H": { hour: "2-digit", minute: "2-digit" },
  "7D": { weekday: "short", day: "numeric" },
  "1M": { month: "short", day: "numeric" },
  "1Y": { month: "short", year: "2-digit" },
  ALL: { year: "numeric" },
};

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Tick spacing per range, so labels never repeat (e.g. one per day on 7D). */
const TICK_STEP: Record<ChartRange, number> = { "1H": HOUR / 6, "24H": 4 * HOUR, "7D": DAY, "1M": 5 * DAY, "1Y": 60 * DAY, ALL: 365 * DAY };

function makeTicks(data: ChartPoint[], range: ChartRange) {
  if (data.length < 2) return undefined;
  const step = TICK_STEP[range];
  const first = data[0].t;
  const last = data[data.length - 1].t;
  const ticks: number[] = [];
  // Align to local midnight for day-based steps so labels sit on day boundaries
  const start = new Date(first);
  if (step >= DAY) start.setHours(0, 0, 0, 0);
  else start.setMinutes(0, 0, 0);
  for (let t = start.getTime() + step; t < last; t += step) if (t > first) ticks.push(t);
  return ticks.length > 1 ? ticks : undefined;
}

/** Interactive historical price chart with crosshair tooltip. Colour follows the range's direction. */
export function PriceChart({ data, range, currency, height = 300 }: { data: ChartPoint[]; range: ChartRange; currency: TradeCurrency; height?: number }) {
  const up = data.length > 1 ? data[data.length - 1].price >= data[0].price : true;
  const [min, max] = useMemo(() => {
    const v = data.map((d) => d.price);
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    const pad = (hi - lo) * 0.12 || hi * 0.02;
    return [Math.max(0, lo - pad), hi + pad];
  }, [data]);
  const color = up ? "#00C987" : "#d4434a";
  const ticks = useMemo(() => makeTicks(data, range), [data, range]);
  return (
    <div style={{ height }} role="img" aria-label={`Price chart, ${range}. ${up ? "Up" : "Down"} over the period.`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`pz-price-${up ? "u" : "d"}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.24} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" ticks={ticks} tickFormatter={(t) => new Intl.DateTimeFormat("en-US", tickFmt[range]).format(new Date(t))} tick={{ fill: "#7b8581", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={48} />
          <YAxis domain={[min, max]} orientation="right" tickFormatter={(v) => formatPrice(v, currency)} tick={{ fill: "#7b8581", fontSize: 11 }} axisLine={false} tickLine={false} width={92} />
          <Tooltip
            cursor={{ stroke: "var(--color-ink)", strokeOpacity: 0.25, strokeDasharray: "4 4" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as ChartPoint;
              return (
                <div className="rounded-xl bg-obsidian px-3 py-2 text-[12px] text-paper shadow-lg ring-1 ring-white/10">
                  <div className="tabular font-medium">{formatPrice(p.price, currency)}</div>
                  <div className="text-silver">{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: range === "ALL" || range === "1Y" ? "numeric" : undefined, hour: range === "1H" || range === "24H" || range === "7D" ? "2-digit" : undefined, minute: range === "1H" || range === "24H" ? "2-digit" : undefined }).format(new Date(p.t))}</div>
                </div>
              );
            }}
          />
          <Area type="monotone" dataKey="price" stroke={color} strokeWidth={2} fill={`url(#pz-price-${up ? "u" : "d"})`} isAnimationActive animationDuration={600} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
