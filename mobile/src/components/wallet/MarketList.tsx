import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import Svg, { Polyline } from "react-native-svg";
import type { UseQueryResult } from "@tanstack/react-query";
import { Search } from "@/components/icons";
import type { MarketList as MarketData } from "@/lib/api/types";
import { price } from "@/lib/format";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { EmptyState, ErrorState, ListSkeleton } from "@/components/ui/Feedback";
import { Field } from "@/components/ui/Field";
import { PressScale } from "@/components/ui/Pressable";
import { Segmented } from "@/components/ui/Segmented";
import { Txt } from "@/components/ui/Text";
import { AssetIcon } from "./AssetIcon";
import { Change } from "./Money";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "meme", label: "Meme" },
  { value: "layer1", label: "Layer 1" },
  { value: "layer2", label: "Layer 2" },
  { value: "defi", label: "DeFi" },
  { value: "stablecoin", label: "Stablecoins" },
  { value: "bnb-ecosystem", label: "BNB Chain" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

/** Live market prices. Information only: listing a coin does not mean this wallet can hold it. */
export function MarketList({ query, autoFocus }: { query: UseQueryResult<MarketData>; autoFocus?: boolean }) {
  const { c } = useTheme();
  const currency = useApp((s) => s.currency);
  const preview = useApp((s) => s.mode === "preview");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const data = query.data;
  const coins = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.coins ?? [])
      .filter((x) => filter === "all" || x.categories.includes(filter))
      .filter((x) => !s || x.symbol.toLowerCase().includes(s) || x.name.toLowerCase().includes(s))
      .sort((a, b) => (a.marketCapRank ?? Infinity) - (b.marketCapRank ?? Infinity));
  }, [data, q, filter]);

  if (query.error && !data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!data) return <ListSkeleton rows={7} />;
  if (!data.available)
    return (
      <EmptyState
        title="Market prices unavailable"
        body={data.reason === "PROVIDER_NOT_CONFIGURED" ? "This PAYZEN server has no market data key yet." : "The price provider didn't answer. Pull down to try again."}
      />
    );

  return (
    <View>
      <Field value={q} onChangeText={setQ} autoFocus={autoFocus} placeholder="Search coins" autoCapitalize="none" autoCorrect={false} right={<Search size={16} color={c.textTertiary} />} />
      <View style={{ marginTop: space.md, marginBottom: space.sm }}>
        <Segmented variant="chips" value={filter} onChange={setFilter} label="Market category" options={[...FILTERS]} />
      </View>
      <Txt v="caption" c={data.stale ? "warning" : "textTertiary"}>
        {data.stale ? "Delayed prices" : "Live prices"} from CoinGecko · {new Date(data.asOf).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        {preview ? " · real, not sample data" : ""}
      </Txt>

      {coins.map((coin) => (
        <PressScale key={coin.id} onPress={() => router.push({ pathname: "/coin/[id]", params: { id: coin.id } })} scaleTo={0.985} hapticOnPress="tap" style={styles.row} accessibilityLabel={`${coin.name}, ${price(coin.price, currency)}`}>
          <AssetIcon symbol={coin.symbol} uri={coin.image} showNetwork={false} />
          <View style={{ flex: 1, gap: 3 }}>
            <Txt v="body" numberOfLines={1}>
              {coin.name}
            </Txt>
            <Txt v="small" c="textSecondary">
              {coin.symbol}
            </Txt>
          </View>
          <Sparkline points={coin.sparkline} color={weekDown(coin.sparkline) ? c.negative : c.positive} />
          <View style={styles.numbers}>
            <Txt v="body" tabular numberOfLines={1}>
              {price(coin.price, currency)}
            </Txt>
            <Change value={coin.change24hPct} />
          </View>
        </PressScale>
      ))}
      {coins.length === 0 ? <EmptyState title="No matching coins" body="Try another name or category." /> : null}

    </View>
  );
}

const weekDown = (p: number[]) => p.length > 1 && p[p.length - 1]! < p[0]!;

function Sparkline({ points, color }: { points: number[]; color: string }) {
  const W = 56;
  const H = 28;
  if (points.length < 2) return <View style={{ width: W }} />;
  const min = Math.min(...points);
  const span = Math.max(...points) - min || 1;
  const d = points.map((v, i) => `${((i / (points.length - 1)) * W).toFixed(1)},${(H - 2 - ((v - min) / span) * (H - 4)).toFixed(1)}`).join(" ");
  return (
    <Svg width={W} height={H} accessibilityElementsHidden>
      <Polyline points={d} fill="none" stroke={color} strokeWidth={1.4} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, minHeight: 64 },
  numbers: { minWidth: 96, alignItems: "flex-end", gap: 3 },
});
