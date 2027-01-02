import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance, AndroidNotificationVisibility } from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { api } from "@/lib/api/client";

/**
 * Push notifications through Expo's push service (APNs on iOS, FCM on Android).
 *
 * - The device's Expo push token is registered with PAYZEN only while signed in,
 *   and unregistered on sign-out (the server also drops it on logout and when
 *   the device is removed).
 * - The server sends lock-screen-safe text only ("Transaction update · Open
 *   PAYZEN for details."), never amounts, addresses or names. The payload carries
 *   opaque ids used to open the right screen after the app is unlocked.
 * - Needs an EAS project id (app.json → extra.eas.projectId) and, for delivery,
 *   APNs / FCM credentials in that Expo project. Without them, registration
 *   reports "not_configured" and nothing else changes.
 */
export type PushStatus = "registered" | "denied" | "not_configured" | "unsupported" | "error";
const TOKEN_KEY = "pz.push";

export const projectId = (): string | null => {
  const c = Constants.expoConfig as { extra?: { eas?: { projectId?: string } } } | null;
  return c?.extra?.eas?.projectId ?? (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId ?? null;
};

/** Foreground presentation and Android channels. Call once at startup. */
export async function configurePush() {
  if (Platform.OS === "web") return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", { name: "Activity", importance: AndroidImportance.DEFAULT, lockscreenVisibility: AndroidNotificationVisibility.PRIVATE });
    await Notifications.setNotificationChannelAsync("security", { name: "Security alerts", importance: AndroidImportance.HIGH, lockscreenVisibility: AndroidNotificationVisibility.PRIVATE });
  }
}

/** Asks for permission (once), gets the Expo push token and registers it with PAYZEN. */
export async function registerForPush(opts: { ask: boolean }): Promise<{ status: PushStatus; delivery?: string }> {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return { status: "unsupported" };
  const id = projectId();
  if (!id) return { status: "not_configured" };
  try {
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain && opts.ask) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return { status: "denied" };
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    const r = await api.post<{ registered: boolean; delivery?: string }>("/notifications/push-tokens", { token, platform: Platform.OS });
    await SecureStore.setItemAsync(TOKEN_KEY, token);
    return { status: r.registered ? "registered" : "error", delivery: r.delivery };
  } catch {
    // Emulators without Google Play services, or Expo Go on SDKs without remote push, end up here.
    return { status: "error" };
  }
}

/** Stops pushes to this phone (best effort; the server also forgets it on logout). */
export async function unregisterPush() {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return;
  const token = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
  if (!token) return;
  await api.del("/notifications/push-tokens", { token }).catch(() => undefined);
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
}

/** Removes this phone's copy of the token, for when the server has already dropped it (deleted account). */
export async function forgetPushToken() {
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
}

/** Where a tapped notification should open. Only opaque ids are read from the payload. */
export function routeForNotification(data: Record<string, unknown> | undefined): string {
  const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  const tx = uuid(data?.transactionId);
  if (tx) return `/tx/${tx}`;
  if (uuid(data?.paymentRequestId)) return "/payments";
  if (data?.kind === "security") return "/security";
  return "/notifications";
}
