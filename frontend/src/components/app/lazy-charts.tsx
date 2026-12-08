"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { AllocationDonut as Donut, PerformanceChart as Performance } from "./charts";
import type { PriceChart as Price } from "../markets/price-chart";

/**
 * The recharts charts (≈ 125 KB gzipped) load in their own chunk once the page is interactive,
 * instead of with the page. They can't render on the server anyway (ResponsiveContainer measures
 * the DOM), so the first paint is unchanged: each wrapper reserves the chart's exact size, and the
 * chart draws in with its usual animation when the chunk arrives.
 */
const PerformanceChartChunk = dynamic(() => import("./charts").then((m) => m.PerformanceChart), { ssr: false });
const AllocationDonutChunk = dynamic(() => import("./charts").then((m) => m.AllocationDonut), { ssr: false });
const PriceChartChunk = dynamic(() => import("../markets/price-chart").then((m) => m.PriceChart), { ssr: false });

export function PerformanceChart(props: ComponentProps<typeof Performance>) {
  return (
    <div style={{ minHeight: props.height ?? 240 }}>
      <PerformanceChartChunk {...props} />
    </div>
  );
}

export function AllocationDonut(props: ComponentProps<typeof Donut>) {
  const size = props.size ?? 180;
  return (
    <div style={{ width: size, height: size }}>
      <AllocationDonutChunk {...props} />
    </div>
  );
}

export function PriceChart(props: ComponentProps<typeof Price>) {
  return (
    <div style={{ minHeight: props.height ?? 300 }}>
      <PriceChartChunk {...props} />
    </div>
  );
}
