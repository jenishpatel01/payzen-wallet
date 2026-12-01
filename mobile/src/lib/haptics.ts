import * as Haptics from "expo-haptics";
import { Platform } from "react-native";
import { useApp } from "@/store/app";

const enabled = () => Platform.OS !== "web" && useApp.getState().haptics;

/** Haptics for meaningful moments only (selection, confirmation, errors). */
export const haptic = {
  tap: () => enabled() && void Haptics.selectionAsync().catch(() => undefined),
  press: () => enabled() && void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined),
  success: () => enabled() && void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
  warning: () => enabled() && void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined),
  error: () => enabled() && void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined),
};
