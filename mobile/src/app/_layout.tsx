import "@/lib/polyfills";
import { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Stack, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { useFonts } from "expo-font";
// Per-weight imports: the package index would bundle every weight (~1.6 MB of unused fonts).
import { Manrope_400Regular } from "@expo-google-fonts/manrope/400Regular";
import { Manrope_500Medium } from "@expo-google-fonts/manrope/500Medium";
import { Manrope_600SemiBold } from "@expo-google-fonts/manrope/600SemiBold";
import { Manrope_700Bold } from "@expo-google-fonts/manrope/700Bold";
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono/400Regular";
import { GeistMono_500Medium } from "@expo-google-fonts/geist-mono/500Medium";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Lock } from "lucide-react-native";
import { ThemeProvider, space, useTheme } from "@/theme";
import { useApp } from "@/store/app";
import { useSession } from "@/store/session";
import { ApiError, apiConfigured, onSessionExpired } from "@/lib/api/client";
import { auth } from "@/lib/api/endpoints";
import { confirmWithDevice } from "@/lib/wallet/biometrics";
import { PayzenMark } from "@/components/brand/PayzenLogo";
import { Button, Txt } from "@/components/ui";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (n, err) => n < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
      staleTime: 15_000,
      refetchOnWindowFocus: true,
    },
  },
});

// React Query: refetch when the app returns to the foreground.
AppState.addEventListener("change", (s) => focusManager.setFocused(s === "active"));
onlineManager.setOnline(true);

export default function RootLayout() {
  const [loaded, error] = useFonts({ Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, GeistMono_400Regular, GeistMono_500Medium });
  const hydrated = useApp((s) => s.hydrated);
  const ready = (loaded || !!error) && hydrated;

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <AppStack />
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function AppStack() {
  const { c, scheme } = useTheme();
  useLiveSession();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg }, animation: "slide_from_right", gestureEnabled: true }}>
        <Stack.Screen name="index" options={{ animation: "fade" }} />
        <Stack.Screen name="welcome" options={{ animation: "fade" }} />
        <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
        <Stack.Screen name="scan" options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
        <Stack.Screen name="send" options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
        <Stack.Screen name="receive" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
      </Stack>
      <AppLock />
    </View>
  );
}

/** Live mode: restore the backend session (and CSRF token) and react to expiry. */
function useLiveSession() {
  const mode = useApp((s) => s.mode);
  const { setSignedIn, setSignedOut } = useSession();
  useEffect(() => {
    if (mode !== "live" || !apiConfigured) return;
    const ctrl = new AbortController();
    auth
      .session({ signal: ctrl.signal })
      .then((s) => (s.authenticated ? setSignedIn(s.user.email) : (setSignedOut(), router.replace("/account/sign-in?reason=expired"))))
      .catch(() => undefined); // offline: screens show their own network errors
    const off = onSessionExpired(() => {
      setSignedOut();
      queryClient.clear();
      router.replace("/account/sign-in?reason=expired");
    });
    return () => {
      ctrl.abort();
      off();
    };
  }, [mode, setSignedIn, setSignedOut]);
}

const RELOCK_AFTER_MS = 60_000;

/** Biometric app lock (Settings → Security). Locks on launch and after 60 s in the background. */
function AppLock() {
  const { c } = useTheme();
  const enabled = useApp((s) => s.biometricLock && s.mode === "live");
  const [locked, setLocked] = useState(enabled);
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") backgroundedAt.current = Date.now();
      if (s === "active" && backgroundedAt.current && Date.now() - backgroundedAt.current > RELOCK_AFTER_MS && useApp.getState().biometricLock) setLocked(true);
    });
    return () => sub.remove();
  }, []);

  const unlock = () => confirmWithDevice("Unlock PAYZEN").then((r) => r.ok && setLocked(false));
  useEffect(() => {
    if (!locked || !enabled) return;
    let alive = true;
    void confirmWithDevice("Unlock PAYZEN").then((r) => alive && r.ok && setLocked(false));
    return () => {
      alive = false;
    };
  }, [locked, enabled]);

  if (!locked || !enabled) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, alignItems: "center", justifyContent: "center", gap: space.lg, padding: space.xxl }]}>
      <PayzenMark size={56} />
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Lock size={16} color={c.textSecondary} />
        <Txt v="body" c="textSecondary">
          PAYZEN is locked
        </Txt>
      </View>
      <Button label="Unlock" onPress={unlock} block={false} style={{ alignSelf: "center", minWidth: 180 }} />
    </View>
  );
}
