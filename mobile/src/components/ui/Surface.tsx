import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { ChevronRight } from "lucide-react-native";
import { HIT, radius, space, useTheme } from "@/theme";
import { PressScale } from "./Pressable";
import { Txt } from "./Text";

export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const { c } = useTheme();
  return <View style={[{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }, padded && { padding: space.lg }, style]}>{children}</View>;
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { c } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: inset }} />;
}

export interface RowProps {
  title: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
  value?: string;
  onPress?: () => void;
  chevron?: boolean;
  danger?: boolean;
  accessibilityLabel?: string;
}

/** Settings/list row: 44pt+ touch target, optional icon, value and chevron. */
export function Row({ title, subtitle, left, right, value, onPress, chevron = !!onPress, danger, accessibilityLabel }: RowProps) {
  const { c } = useTheme();
  const body = (
    <View style={styles.row}>
      {left ? <View style={styles.left}>{left}</View> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="body" c={danger ? "negative" : "text"}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt v="small" c="textSecondary">
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt v="small" c="textSecondary">
          {value}
        </Txt>
      ) : null}
      {right}
      {chevron ? <ChevronRight size={18} color={c.textTertiary} /> : null}
    </View>
  );
  return onPress ? (
    <PressScale onPress={onPress} scaleTo={0.985} hapticOnPress="tap" accessibilityLabel={accessibilityLabel ?? title}>
      {body}
    </PressScale>
  ) : (
    body
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <Txt v="title3">{title}</Txt>
      {action && onAction ? (
        <PressScale onPress={onAction} hitSlop={10} accessibilityLabel={`${action}: ${title}`}>
          <Txt v="small" c="accent">
            {action}
          </Txt>
        </PressScale>
      ) : null}
    </View>
  );
}

export function Pill({ label, tone = "neutral", icon }: { label: string; tone?: "neutral" | "accent" | "warning" | "negative" | "info"; icon?: ReactNode }) {
  const { c } = useTheme();
  const map = {
    neutral: [c.surfaceHigh, "textSecondary"],
    accent: [c.accentSoft, "accent"],
    warning: [c.warningSoft, "warning"],
    negative: [c.negativeSoft, "negative"],
    info: [c.surfaceHigh, "info"],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      {icon}
      <Txt v="caption" c={fg}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: HIT + 12, paddingVertical: space.sm },
  left: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.md, marginTop: space.xs },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, alignSelf: "flex-start" },
});
