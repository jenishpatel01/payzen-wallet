import { ScrollView, StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";
import { PressScale } from "./Pressable";
import { Txt } from "./Text";

/**
 * Segmented control / chip row. `variant="underline"` gives the tab-strip look used above lists.
 * `variant="chips"` scrolls sideways instead of wrapping, so filter rows stay one line on small phones.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  variant = "pill",
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  variant?: "pill" | "underline" | "chips";
  label?: string;
}) {
  const { c } = useTheme();
  const items = options.map((o) => {
    const on = o.value === value;
    return (
      <PressScale
        key={o.value}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        accessibilityLabel={o.label}
        onPress={() => {
          if (!on) {
            haptic.tap();
            onChange(o.value);
          }
        }}
        style={[
          variant === "pill" && [styles.pill, on && { backgroundColor: c.surfaceHigh }],
          variant === "underline" && [styles.under, { borderBottomColor: on ? c.text : "transparent" }],
          variant === "chips" && [styles.chip, { backgroundColor: on ? c.text : c.surface, borderColor: on ? c.text : c.border }],
        ]}
      >
        <Txt v={variant === "underline" ? "title3" : "small"} c={variant === "chips" ? (on ? "textInverse" : "textSecondary") : on ? "text" : "textTertiary"}>
          {o.label}
        </Txt>
      </PressScale>
    );
  });
  if (variant === "chips") {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" accessibilityLabel={label} contentContainerStyle={{ gap: space.sm }} style={{ flexGrow: 0 }}>
        {items}
      </ScrollView>
    );
  }
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.row, variant === "pill" && { backgroundColor: c.surface, borderRadius: radius.pill, padding: 3 }]}>
      {items}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  pill: { flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: radius.pill, minHeight: 34, justifyContent: "center" },
  under: { paddingVertical: space.sm, marginRight: space.xl, borderBottomWidth: 2 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1, minHeight: 34, justifyContent: "center" },
});
