import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { space, useTheme } from "@/theme";
import { PressScale } from "@/components/ui/Pressable";
import { Txt } from "@/components/ui/Text";

/** Round action button with a label underneath (Send · Receive · Swap · Pay). */
export function QuickActionButton({ icon, label, onPress, primary, disabled }: { icon: ReactNode; label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} hapticOnPress="press" disabled={disabled} accessibilityLabel={label} style={styles.wrap} scaleTo={0.94}>
      <View style={[styles.circle, { backgroundColor: primary ? c.accent : c.surfaceRaised, borderColor: primary ? c.accent : c.border }]}>{icon}</View>
      <Txt v="caption" c="textSecondary">
        {label}
      </Txt>
    </PressScale>
  );
}

export function QuickActions({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-around", paddingHorizontal: space.sm, paddingBottom: space.lg },
  wrap: { alignItems: "center", gap: space.sm, minWidth: 64 },
  circle: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth },
});
