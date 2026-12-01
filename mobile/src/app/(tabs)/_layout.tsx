import { Tabs } from "expo-router";
import { StyleSheet, View } from "react-native";
import type { BottomTabBarProps } from "expo-router/tabs";
import { ArrowLeftRight, CircleUserRound, History, House, WalletCards } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";
import { PressScale, Txt } from "@/components/ui";

const ICONS = { index: House, assets: WalletCards, swap: ArrowLeftRight, activity: History, profile: CircleUserRound } as const;
const LABELS = { index: "Home", assets: "Assets", swap: "Swap", activity: "Activity", profile: "Profile" } as const;

/** Five-tab navigation. State is preserved per tab (no remount on switch). */
export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false, animation: "fade", lazy: true }} tabBar={(p) => <TabBar {...p} />}>
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="assets" options={{ title: "Assets" }} />
      <Tabs.Screen name="swap" options={{ title: "Swap" }} />
      <Tabs.Screen name="activity" options={{ title: "Activity" }} />
      <Tabs.Screen name="profile" options={{ title: "Profile" }} />
    </Tabs>
  );
}

function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { backgroundColor: c.tabBar, borderTopColor: c.border, paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
      {state.routes.map((route, i) => {
        const name = route.name as keyof typeof ICONS;
        const Icon = ICONS[name] ?? House;
        const focused = state.index === i;
        return (
          <PressScale
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={LABELS[name]}
            scaleTo={0.92}
            onPress={() => {
              const e = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
              if (!focused && !e.defaultPrevented) {
                haptic.tap();
                navigateToTab(route.key);
              }
            }}
            style={styles.item}
          >
            <View style={[styles.iconWrap, focused && { backgroundColor: c.accentSoft }]}>
              <Icon size={22} color={focused ? c.accent : c.textTertiary} strokeWidth={focused ? 2.3 : 1.9} />
            </View>
            <Txt v="micro" c={focused ? "text" : "textTertiary"} style={{ letterSpacing: 0.2 }}>
              {LABELS[name]}
            </Txt>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  item: { flex: 1, alignItems: "center", gap: 3, minHeight: 48, justifyContent: "center" },
  iconWrap: { width: 52, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", marginBottom: space.xxs },
});
