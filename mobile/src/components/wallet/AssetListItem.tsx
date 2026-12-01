import { StyleSheet, View } from "react-native";
import { Star } from "lucide-react-native";
import { fiat } from "@/lib/format";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { PressScale } from "@/components/ui/Pressable";
import { Txt } from "@/components/ui/Text";
import type { Holding } from "@/data/types";
import { AssetIcon } from "./AssetIcon";
import { Change, Money, TokenAmount } from "./Money";

/**
 * Token row. Left: icon + name, with price and 24h change underneath.
 * Right: fiat value, with token balance underneath. Values the API couldn't
 * price show the reason instead of a number.
 */
export function AssetListItem({ h, onPress, favorite }: { h: Holding; onPress?: () => void; favorite?: boolean }) {
  const { c } = useTheme();
  const currency = useApp((s) => s.currency);
  return (
    <PressScale onPress={onPress} scaleTo={0.985} hapticOnPress="tap" accessibilityLabel={`${h.name} on ${h.networkName}`} style={styles.row}>
      <AssetIcon symbol={h.symbol} networkId={h.networkId} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={styles.line}>
          <Txt v="body" numberOfLines={1} style={{ flexShrink: 1 }}>
            {h.symbol}
          </Txt>
          <View style={[styles.chip, { backgroundColor: c.surfaceHigh }]}>
            <Txt v="caption" c="textTertiary" numberOfLines={1}>
              {h.networkName}
            </Txt>
          </View>
          {favorite ? <Star size={12} color={c.warning} fill={c.warning} /> : null}
        </View>
        <View style={styles.line}>
          {h.price ? (
            <>
              <Txt v="small" c="textSecondary" tabular>
                {fiat(h.price, currency, { dp: Number(h.price) < 1 ? 4 : 2 })}
              </Txt>
              <Change value={h.change24h} />
            </>
          ) : (
            <Txt v="small" c="textTertiary" numberOfLines={1}>
              {h.unavailable ?? "No price"}
            </Txt>
          )}
        </View>
      </View>
      <View style={{ alignItems: "flex-end", gap: 3 }}>
        {h.value !== null ? <Money value={h.value} v="body" /> : <TokenAmount value={h.balance} v="body" />}
        <TokenAmount value={h.balance} symbol={h.value !== null ? h.symbol : undefined} c="textSecondary" />
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, minHeight: 64 },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm },
  chip: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, maxWidth: 110 },
});
