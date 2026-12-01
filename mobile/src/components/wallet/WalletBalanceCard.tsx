import { StyleSheet, View } from "react-native";
import { Eye, EyeOff } from "lucide-react-native";
import Animated, { FadeIn, FadeOut, useReducedMotion } from "react-native-reanimated";
import { fiat, isNegative, pct } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/store/app";
import { radius, space, useTheme } from "@/theme";
import { PressScale } from "@/components/ui/Pressable";
import { Skeleton } from "@/components/ui/Feedback";
import { Txt } from "@/components/ui/Text";
import type { Overview } from "@/data/types";

/** Eye button that toggles Privacy Mode everywhere (balances, values, amounts). */
export function PrivacyToggle({ size = 18 }: { size?: number }) {
  const { c } = useTheme();
  const privacy = useApp((s) => s.privacy);
  const toggle = useApp((s) => s.togglePrivacy);
  return (
    <PressScale
      onPress={() => {
        haptic.tap();
        toggle();
      }}
      hitSlop={12}
      accessibilityLabel={privacy ? "Show balances" : "Hide balances"}
      accessibilityHint="Privacy Mode hides balances and amounts across the app"
    >
      {privacy ? <EyeOff size={size} color={c.textSecondary} /> : <Eye size={size} color={c.textSecondary} />}
    </PressScale>
  );
}

/**
 * Centered total balance (wallet-app convention), with 24h change.
 * Unknown values render as "—" with the reason (e.g. testnet assets have no market value).
 */
export function WalletBalanceCard({ data, loading }: { data?: Overview; loading?: boolean }) {
  const { c } = useTheme();
  const privacy = useApp((s) => s.privacy);
  const currency = useApp((s) => s.currency);
  const reduced = useReducedMotion();
  if (loading || !data)
    return (
      <View style={styles.wrap}>
        <Skeleton w={110} h={14} />
        <Skeleton w={220} h={40} r={10} style={{ marginTop: 10 }} />
        <Skeleton w={130} h={16} style={{ marginTop: 10 }} />
      </View>
    );

  const changeNeg = isNegative(data.change24hValue);
  const noValue = data.total === null;
  const testnetOnly = noValue && data.holdings.length > 0 && data.holdings.every((h) => h.isTestnet);
  return (
    <View style={styles.wrap}>
      <View style={styles.label}>
        <Txt v="small" c="textSecondary">
          Total balance
        </Txt>
        <PrivacyToggle size={16} />
      </View>
      <Animated.View key={privacy ? "hidden" : "shown"} entering={reduced ? undefined : FadeIn.duration(180)} exiting={reduced ? undefined : FadeOut.duration(120)}>
        <Txt v="balance" tabular center accessibilityLabel={privacy ? "Balance hidden" : `Total balance ${fiat(data.total, currency)}`} adjustsFontSizeToFit numberOfLines={1}>
          {fiat(data.total, currency, { privacy })}
        </Txt>
      </Animated.View>
      {noValue ? (
        <Txt v="small" c="textSecondary" center>
          {testnetOnly ? "Testnet balances have no market value" : data.holdings.length ? "Prices unavailable right now" : "No assets yet"}
        </Txt>
      ) : (
        <View style={[styles.change, { backgroundColor: changeNeg ? c.negativeSoft : c.accentSoft }]}>
          <Txt v="small" c={changeNeg ? "negative" : "positive"} tabular>
            {privacy ? "••••" : `${changeNeg ? "−" : "+"}${fiat(data.change24hValue?.replace(/^-/, "") ?? null, currency)}`} · {pct(data.change24hPct)}
          </Txt>
          <Txt v="small" c="textSecondary">
            24h
          </Txt>
        </View>
      )}
      {data.partial && !noValue ? (
        <Txt v="caption" c="textTertiary" center>
          Some assets have no price and aren't included
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: space.xs + 2, paddingVertical: space.lg },
  label: { flexDirection: "row", alignItems: "center", gap: space.sm },
  change: { flexDirection: "row", alignItems: "center", gap: space.xs + 2, paddingHorizontal: space.md, paddingVertical: 5, borderRadius: radius.pill, marginTop: 2 },
});
