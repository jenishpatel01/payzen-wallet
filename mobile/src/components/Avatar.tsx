import { Image, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { AVATAR_PRESETS, isPreset } from "@/lib/avatar-presets";
import { avatarSource } from "@/lib/avatar";
import { fonts, useTheme } from "@/theme";
import { Txt } from "@/components/ui";

export const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase() || "PZ";

/** The uploaded picture, a built-in avatar with initials, or initials on the accent tint. */
export function Avatar({ name, url, preset, size = 56 }: { name: string; url?: string | null; preset?: string | null; size?: number }) {
  const { c } = useTheme();
  const src = avatarSource(url ?? null);
  const p = isPreset(preset) ? AVATAR_PRESETS[preset] : null;
  const box = { width: size, height: size, borderRadius: size / 2 };
  const initials = (
    <Txt style={{ fontFamily: fonts.semibold, fontSize: size * 0.34, color: p ? p.ink : c.accent }} accessible={false}>
      {initialsOf(name)}
    </Txt>
  );
  if (src) return <Image source={{ uri: src }} style={[box, { backgroundColor: c.surfaceHigh }]} accessibilityIgnoresInvertColors accessibilityLabel={`${name} profile photo`} />;
  if (p)
    return (
      <LinearGradient colors={[p.from, p.to]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[box, styles.center]}>
        {initials}
      </LinearGradient>
    );
  return <View style={[box, styles.center, { backgroundColor: c.accentSoft }]}>{initials}</View>;
}

const styles = StyleSheet.create({ center: { alignItems: "center", justifyContent: "center" } });
