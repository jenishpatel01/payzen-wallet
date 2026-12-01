import { View } from "react-native";
import { space, useTheme } from "@/theme";
import { Txt } from "@/components/ui/Text";

const LABELS = ["Asset", "Recipient", "Amount", "Review"];

/** Compact step indicator for the send flow. */
export function Steps({ current }: { current: 1 | 2 | 3 | 4 }) {
  const { c } = useTheme();
  return (
    <View accessibilityLabel={`Step ${current} of 4: ${LABELS[current - 1]}`} style={{ gap: space.sm, marginBottom: space.xl }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {LABELS.map((l, i) => (
          <View key={l} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: i < current ? c.accent : c.surfaceHigh }} />
        ))}
      </View>
      <Txt v="caption" c="textSecondary">
        Step {current} of 4 · {LABELS[current - 1]}
      </Txt>
    </View>
  );
}
