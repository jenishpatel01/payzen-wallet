import { useState } from "react";
import { useCoinChart } from "@/data/hooks";
import type { ChartRange } from "@/lib/api/types";
import { price } from "@/lib/format";
import { useApp } from "@/store/app";
import { Skeleton } from "@/components/ui/Feedback";
import { PortfolioChart } from "./PortfolioChart";

const RANGES: ChartRange[] = ["1H", "1D", "1W", "1M", "1Y"];

/** A listed coin's price history. Shows why when there is none: no invented curve. */
export function CoinChart({ coinId, symbol }: { coinId: string; symbol: string }) {
  const currency = useApp((s) => s.currency);
  const [range, setRange] = useState<ChartRange>("1D");
  const chart = useCoinChart(coinId, range);
  const points = chart.data?.points ?? [];
  const available = !!chart.data?.available && points.length > 1;

  if (chart.isLoading) return <Skeleton h={220} r={16} />;
  return (
    <PortfolioChart<ChartRange>
      series={{ available, points, sample: false, reason: available ? null : "The price chart isn't available right now. Try another range or come back in a minute." }}
      range={range}
      ranges={RANGES}
      onRange={setRange}
      positive={!available || points[points.length - 1]!.v >= points[0]!.v}
      height={180}
      label={`${symbol} price chart`}
      formatValue={(v) => price(v.toFixed(12), currency)}
    />
  );
}
