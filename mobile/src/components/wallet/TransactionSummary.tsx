import { StyleSheet, View } from "react-native";
import { radius, space, useTheme } from "@/theme";
import { Txt } from "@/components/ui/Text";

export interface SummaryRow {
  label: string;
  value: string;
  sub?: string;
  mono?: boolean;
  emphasis?: boolean;
}

/** Label/value rows for review screens (amount, recipient, network, fee, total). */
export function TransactionSummary({ rows }: { rows: SummaryRow[] }) {
  const { c } = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: c.surface, borderColor: c.border }]}>
      {rows.map((r, i) => (
        <View key={r.label} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}>
          <Txt v="small" c="textSecondary" style={{ width: 104 }}>
            {r.label}
          </Txt>
          <View style={{ flex: 1, alignItems: "flex-end", gap: 2 }}>
            <Txt v={r.mono ? "mono" : r.emphasis ? "title3" : "body"} style={{ textAlign: "right" }} selectable={r.mono}>
              {r.value}
            </Txt>
            {r.sub ? (
              <Txt v="caption" c="textTertiary" style={{ textAlign: "right" }}>
                {r.sub}
              </Txt>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.lg },
  row: { flexDirection: "row", alignItems: "flex-start", paddingVertical: space.md, gap: space.md },
});
