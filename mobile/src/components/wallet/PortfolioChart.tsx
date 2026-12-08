import { useMemo, useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from "react-native-svg";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";
import { Segmented } from "@/components/ui/Segmented";
import { Txt } from "@/components/ui/Text";
import type { Range, Series } from "@/data/types";

const RANGES: Range[] = ["1D", "1W", "1M", "1Y", "ALL"];

/** Builds a smooth-ish line path (geometry only; values are display numbers, not money maths). */
function buildPath(points: { t: number; v: number }[], w: number, h: number) {
  if (points.length < 2 || w <= 0) return { line: "", area: "", xy: [] as [number, number][] };
  const vs = points.map((p) => p.v);
  const min = Math.min(...vs);
  const max = Math.max(...vs);
  const span = max - min || 1;
  const pad = 6;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * w, pad + (1 - (p.v - min) / span) * (h - pad * 2)] as [number, number]);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return { line, area: `${line} L${w} ${h} L0 ${h} Z`, xy };
}

/**
 * Compact line chart with range switch and touch scrubbing.
 * Unavailable history shows the backend's reason instead of a made-up curve.
 */
export function PortfolioChart<R extends string = Range>({
  series,
  range,
  onRange,
  height = 150,
  formatValue,
  positive = true,
  ranges = RANGES as unknown as R[],
  label = "Portfolio value chart",
}: {
  series?: Series;
  range: R;
  onRange: (r: R) => void;
  height?: number;
  formatValue: (v: number) => string;
  positive?: boolean;
  ranges?: R[];
  label?: string;
}) {
  const { c } = useTheme();
  const reduced = useReducedMotion();
  const [w, setW] = useState(0);
  const [scrub, setScrub] = useState<number | null>(null);
  const pts = useMemo(() => series?.points ?? [], [series]);
  const { line, area, xy } = useMemo(() => buildPath(pts, w, height), [pts, w, height]);
  const color = positive ? c.positive : c.negative;

  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width);
  const pick = (x: number) => {
    if (!xy.length) return;
    const i = Math.max(0, Math.min(xy.length - 1, Math.round((x / w) * (xy.length - 1))));
    if (i !== scrub) haptic.tap();
    setScrub(i);
  };
  const active = scrub !== null ? pts[scrub] : null;

  return (
    <View style={{ gap: space.md }}>
      <View style={{ height: 18, alignItems: "center" }}>
        {active ? (
          <Txt v="caption" c="textSecondary" tabular>
            {formatValue(active.v)} · {new Date(active.t).toLocaleString(undefined, { day: "numeric", month: "short", hour: range === "1D" || range === "1H" ? "2-digit" : undefined, minute: range === "1D" || range === "1H" ? "2-digit" : undefined })}
          </Txt>
        ) : series?.sample ? (
          <Txt v="caption" c="warning">
            Sample curve (preview)
          </Txt>
        ) : null}
      </View>
      <View
        onLayout={onLayout}
        style={{ height }}
        onStartShouldSetResponder={() => xy.length > 0}
        onMoveShouldSetResponder={() => xy.length > 0}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
        onResponderRelease={() => setScrub(null)}
        onResponderTerminate={() => setScrub(null)}
        accessibilityLabel={label}
        accessibilityHint="Drag to see values over time"
      >
        {series && !series.available ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xl }}>
            <Txt v="small" c="textSecondary" center>
              {series.reason ?? "History isn't available yet."}
            </Txt>
          </View>
        ) : line ? (
          <Animated.View key={`${range}-${pts.length}`} entering={reduced ? undefined : FadeIn.duration(260)} style={{ flex: 1 }}>
            <Svg width={w} height={height}>
              <Defs>
                <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={color} stopOpacity={0.22} />
                  <Stop offset="1" stopColor={color} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Path d={area} fill="url(#fill)" />
              <Path d={line} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
              {scrub !== null && xy[scrub] ? (
                <>
                  <Line x1={xy[scrub]![0]} x2={xy[scrub]![0]} y1={0} y2={height} stroke={c.borderStrong} strokeWidth={1} />
                  <Circle cx={xy[scrub]![0]} cy={xy[scrub]![1]} r={5} fill={c.bg} stroke={color} strokeWidth={2.5} />
                </>
              ) : null}
            </Svg>
          </Animated.View>
        ) : null}
      </View>
      <Segmented options={ranges.map((r) => ({ value: r, label: r }))} value={range} onChange={onRange} label="Chart range" />
    </View>
  );
}
