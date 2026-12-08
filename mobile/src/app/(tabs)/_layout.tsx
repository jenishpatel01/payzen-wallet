import { useEffect } from "react";
import { Appearance, Platform } from "react-native";
import { DarkTheme, ThemeProvider } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useTheme } from "@/theme";

// The browser build has no SF Symbols to draw, so it keeps the text.
const iconsOnly = Platform.OS !== "web";

/**
 * The system tab bar. On iOS 26 and later it is Apple's Liquid Glass bar: a floating capsule whose
 * lens swells as it moves between tabs, with search as a separate round button. Icons only; the
 * hidden labels remain the accessibility names. iOS fits four tabs beside search.
 */
export default function TabsLayout() {
  const { c, scheme } = useTheme();

  // The glass takes its light or dark look from the system, so tell it which theme the app shows.
  useEffect(() => {
    if (Platform.OS !== "web") Appearance.setColorScheme(scheme);
  }, [scheme]);

  const navigation = { ...DarkTheme, dark: scheme === "dark", colors: { ...DarkTheme.colors, background: c.bg, card: c.bg, text: c.text, primary: c.accent, border: c.border } };

  return (
    <ThemeProvider value={navigation}>
      <NativeTabs tintColor={c.text} iconColor={c.text}>
        <NativeTabs.Trigger name="index" disableAutomaticContentInsets>
          <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md="home" />
          <NativeTabs.Trigger.Label hidden={iconsOnly}>Home</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="assets" disableAutomaticContentInsets>
          <NativeTabs.Trigger.Icon sf={{ default: "wallet.pass", selected: "wallet.pass.fill" }} md="account_balance_wallet" />
          <NativeTabs.Trigger.Label hidden={iconsOnly}>Assets</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="swap" disableAutomaticContentInsets>
          <NativeTabs.Trigger.Icon sf="arrow.left.arrow.right" md="swap_horiz" />
          <NativeTabs.Trigger.Label hidden={iconsOnly}>Swap</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="activity" disableAutomaticContentInsets>
          <NativeTabs.Trigger.Icon sf={{ default: "clock", selected: "clock.fill" }} md="history" />
          <NativeTabs.Trigger.Label hidden={iconsOnly}>Activity</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="search" role="search" disableAutomaticContentInsets>
          <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
          <NativeTabs.Trigger.Label hidden={iconsOnly}>Search</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
    </ThemeProvider>
  );
}
