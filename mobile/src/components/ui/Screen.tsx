import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { router } from "expo-router";
import { ChevronLeft, X } from "@/components/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HIT, space, useTheme } from "@/theme";
import { useApp } from "@/store/app";
import { useTabBarSpace } from "./tabBarSpace";
import { PressScale } from "./Pressable";
import { Txt } from "./Text";

export interface ScreenProps {
  children: ReactNode;
  /** Title shown in the stack header (omit for tab roots that render their own header) */
  title?: string;
  /** Back = chevron (push), close = X (modal flows) */
  nav?: "back" | "close" | "none";
  onBack?: () => void;
  right?: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Sticky footer (primary action), kept above the keyboard and home indicator */
  footer?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  /** Tab roots: leave room for the floating tab bar */
  tabRoot?: boolean;
}

export function Screen({ children, title, nav = "back", onBack, right, scroll = true, refreshing, onRefresh, footer, contentStyle, tabRoot }: ScreenProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarSpace = useTabBarSpace();
  const back = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/(tabs)")));
  const header =
    title !== undefined || nav !== "none" ? (
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <View style={styles.side}>
          {nav !== "none" ? (
            <PressScale onPress={back} hitSlop={8} accessibilityLabel={nav === "close" ? "Close" : "Back"} style={styles.navBtn}>
              {nav === "close" ? <X size={22} color={c.text} /> : <ChevronLeft size={26} color={c.text} />}
            </PressScale>
          ) : null}
        </View>
        <Txt v="title3" numberOfLines={1} style={{ flex: 1, textAlign: "center" }} accessibilityRole="header">
          {title ?? ""}
        </Txt>
        <View style={[styles.side, { alignItems: "flex-end" }]}>{right}</View>
      </View>
    ) : null;

  const pad = { paddingHorizontal: space.xl, paddingBottom: (footer ? space.lg : tabRoot ? tabBarSpace : insets.bottom + space.xxl) };
  const body = scroll ? (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[pad, { paddingTop: header ? space.sm : insets.top + space.sm }, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.accent} colors={[c.accent]} progressBackgroundColor={c.surfaceRaised} /> : undefined}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, pad, { paddingTop: header ? space.sm : insets.top }, contentStyle]}>{children}</View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <PreviewStrip />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {body}
        {footer ? <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.lg), borderTopColor: c.border, backgroundColor: c.bg }]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </View>
  );
}

/** Thin, persistent marker on every screen fed by sample data. */
export function PreviewStrip() {
  const mode = useApp((s) => s.mode);
  const { c } = useTheme();
  if (mode !== "preview") return null;
  return (
    <View style={[styles.preview, { backgroundColor: c.warningSoft }]} accessibilityRole="text" accessibilityLabel="Preview mode. Sample data. Nothing can be sent.">
      <Txt v="micro" c="warning">
        PREVIEW · SAMPLE DATA · NOTHING CAN BE SENT
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.md, paddingBottom: space.sm },
  side: { width: 72, flexDirection: "row", alignItems: "center" },
  navBtn: { width: HIT, height: HIT, alignItems: "center", justifyContent: "center", marginLeft: -4 },
  footer: { paddingHorizontal: space.xl, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, gap: space.sm },
  preview: { alignItems: "center", paddingVertical: 3 },
});
