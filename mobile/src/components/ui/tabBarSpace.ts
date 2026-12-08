import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Room a tab screen leaves at the bottom. iOS draws content under its tab bar; Android and web don't. */
export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  return Platform.OS === "ios" ? insets.bottom + 72 : 32;
}
