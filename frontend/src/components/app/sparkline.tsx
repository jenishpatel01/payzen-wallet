/**
 * Tiny inline sparkline: a plain SVG polyline. Kept apart from the recharts charts so pages that
 * only show sparklines (Markets) don't download the charting library.
 */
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
