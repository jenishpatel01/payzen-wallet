import { StyleSheet, View } from "react-native";
import { ChevronRight, ShieldAlert, ShieldCheck } from "lucide-react-native";
import { radius, space, useTheme } from "@/theme";
import { PressScale } from "@/components/ui/Pressable";
import { Txt } from "@/components/ui/Text";
import type { CheckItem } from "@/data/types";

/**
 * Wallet Health summary: counts the checks that need attention. There is
 * deliberately no score: PAYZEN reports what it checked, not a safety grade.
 */
export function SecurityStatusCard({ checklist, onPress }: { checklist: CheckItem[]; onPress: () => void }) {
  const { c } = useTheme();
  const open = checklist.filter((x) => !x.ok);
  const ok = open.length === 0;
  return (
    <PressScale onPress={onPress} scaleTo={0.985} hapticOnPress="tap" accessibilityLabel={ok ? "Wallet health: all checks passed" : `Wallet health: ${open.length} items need attention`} style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={[styles.icon, { backgroundColor: ok ? c.accentSoft : c.warningSoft }]}>{ok ? <ShieldCheck size={20} color={c.accent} /> : <ShieldAlert size={20} color={c.warning} />}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="body">{ok ? "All checks passed" : `${open.length} ${open.length === 1 ? "thing needs" : "things need"} attention`}</Txt>
        <Txt v="small" c="textSecondary" numberOfLines={2}>
          {ok ? `${checklist.length} checks run on your wallet and account.` : open.map((x) => x.title).join(" · ")}
        </Txt>
      </View>
      <ChevronRight size={18} color={c.textTertiary} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
