import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { HIT, radius, space, useTheme } from "@/theme";
import { PressScale } from "./Pressable";
import { Txt } from "./Text";

type Variant = "primary" | "secondary" | "ghost" | "danger";

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  size?: "md" | "lg" | "sm";
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  block?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}

export function Button({ label, onPress, variant = "primary", size = "lg", icon, loading, disabled, block = true, style, accessibilityHint }: ButtonProps) {
  const { c } = useTheme();
  const bg = { primary: c.accent, secondary: c.surfaceHigh, ghost: "transparent", danger: c.negativeSoft }[variant];
  const fg = { primary: "onAccent", secondary: "text", ghost: "text", danger: "negative" } as const;
  const h = size === "lg" ? 54 : size === "md" ? 46 : 36;
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled || loading}
      hapticOnPress={variant === "primary" ? "press" : "tap"}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      style={[styles.base, { backgroundColor: bg, minHeight: Math.max(h, size === "sm" ? 36 : HIT), borderRadius: size === "sm" ? radius.pill : radius.lg }, block ? styles.block : styles.inline, size === "sm" && { paddingHorizontal: space.md }, style]}
    >
      {loading ? (
        <ActivityIndicator color={variant === "primary" ? c.onAccent : c.text} />
      ) : (
        <View style={styles.row}>
          {icon}
          <Txt v={size === "sm" ? "small" : "title3"} c={fg[variant]} weight={size === "sm" ? undefined : "Manrope_700Bold"}>
            {label}
          </Txt>
        </View>
      )}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center", paddingHorizontal: space.xl },
  block: { alignSelf: "stretch" },
  inline: { alignSelf: "flex-start" },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
