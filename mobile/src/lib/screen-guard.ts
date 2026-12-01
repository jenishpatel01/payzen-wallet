import { Platform } from "react-native";
import { usePreventScreenCapture } from "expo-screen-capture";

/**
 * Blocks screenshots and screen recording (iOS: hides content in recordings
 * and the app switcher capture; Android: FLAG_SECURE) while the calling screen
 * is mounted. Use on every screen that can show a recovery phrase.
 * No-op on web, where the native API doesn't exist (web is a QA preview only).
 */
export const useScreenGuard: (key: string) => void = Platform.OS === "web" ? () => {} : usePreventScreenCapture;
