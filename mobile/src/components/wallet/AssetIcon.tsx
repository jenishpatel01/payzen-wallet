import { Image, StyleSheet, View } from "react-native";
import { networkLogo, tokenLogo } from "@/lib/logos";
import { fonts, useTheme } from "@/theme";
import { Txt } from "@/components/ui/Text";

/**
 * Token logo with a small network badge (bottom-right) so the chain is always visible.
 * `uri` is a market-data logo, used for coins the app does not ship a logo for.
 */
export function AssetIcon({ symbol, networkId, size = 40, showNetwork = true, uri }: { symbol: string; networkId?: string; size?: number; showNetwork?: boolean; uri?: string | null }) {
  const { c } = useTheme();
  const src = tokenLogo(symbol) ?? (uri ? { uri } : undefined);
  const net = networkId ? networkLogo(networkId) : undefined;
  const badge = Math.round(size * 0.42);
  // A coin on its own chain (ETH on Ethereum, BNB on BNB Chain) needs no badge.
  const sameAsNetwork = net !== undefined && net === tokenLogo(symbol);
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden>
      {src ? (
        <Image source={src} style={{ width: size, height: size, borderRadius: size / 2 }} />
      ) : (
        <View style={[styles.mono, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.surfaceHigh }]}>
          <Txt style={{ fontFamily: fonts.bold, fontSize: size * 0.34 }} c="textSecondary">
            {symbol.slice(0, 3)}
          </Txt>
        </View>
      )}
      {showNetwork && net && !sameAsNetwork ? (
        <View style={[styles.badge, { width: badge + 4, height: badge + 4, borderRadius: (badge + 4) / 2, backgroundColor: c.bg, right: -3, bottom: -3 }]}>
          <Image source={net} style={{ width: badge, height: badge, borderRadius: badge / 2 }} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  mono: { alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", alignItems: "center", justifyContent: "center" },
});
