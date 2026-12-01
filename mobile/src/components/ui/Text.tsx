import { Text as RNText, type TextProps, type TextStyle } from "react-native";
import { type, useTheme, type TypeVariant, type Palette } from "@/theme";

type ColorKey = keyof Pick<Palette, "text" | "textSecondary" | "textTertiary" | "accent" | "positive" | "negative" | "warning" | "onAccent" | "info" | "textInverse">;

export interface TxtProps extends TextProps {
  v?: TypeVariant;
  c?: ColorKey;
  /** Tabular figures for numbers that update in place */
  tabular?: boolean;
  center?: boolean;
  weight?: TextStyle["fontFamily"];
}

export function Txt({ v = "body", c = "text", tabular, center, style, weight, ...rest }: TxtProps) {
  const { c: p } = useTheme();
  return (
    <RNText
      allowFontScaling
      maxFontSizeMultiplier={1.6}
      style={[type[v], { color: p[c] }, tabular && { fontVariant: ["tabular-nums"] }, center && { textAlign: "center" }, weight ? { fontFamily: weight } : null, style]}
      {...rest}
    />
  );
}
