import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Download, Eye, Plus } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";
import { apiConfigured } from "@/lib/api/client";
import { useApp } from "@/store/app";
import { useSession } from "@/store/session";
import { radius, space, useTheme } from "@/theme";
import { PayzenMark } from "@/components/brand/PayzenLogo";
import { Button, PressScale, Txt } from "@/components/ui";

/** Welcome: create, import, watch, or explore with clearly-labelled sample data. */
export default function Welcome() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const setMode = useApp((s) => s.setMode);
  const signedIn = useSession((s) => s.status === "signed-in");
  const needAccount = (next: string) => router.push(signedIn ? (next as never) : { pathname: "/account/sign-up", params: { next } });
  const enter = (d: number) => (reduced ? undefined : FadeInDown.delay(d).duration(420));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.lg, paddingHorizontal: space.xl }}>
      <Animated.View entering={enter(0)} style={{ alignItems: "center", gap: space.lg, marginTop: space.huge }}>
        <PayzenMark size={72} />
        <Txt v="title1" center>
          Your Money.{"\n"}
          <Txt v="title1" c="accent">
            Your Control.
          </Txt>
        </Txt>
        <Txt v="bodyRegular" c="textSecondary" center style={{ maxWidth: 300 }}>
          A self-custody wallet for your crypto and payments. Your keys are created and kept on this phone. PAYZEN never sees them.
        </Txt>
      </Animated.View>

      <View style={{ flex: 1 }} />

      <Animated.View entering={enter(120)} style={{ gap: space.md }}>
        <Button label="Create a new wallet" icon={<Plus size={18} color={c.onAccent} />} onPress={() => needAccount("/onboarding/create")} disabled={!apiConfigured} />
        <Button label="I already have a wallet" variant="secondary" icon={<Download size={18} color={c.text} />} onPress={() => needAccount("/onboarding/import")} disabled={!apiConfigured} />
        <PressScale
          onPress={() => {
            setMode("preview");
            router.replace("/(tabs)");
          }}
          style={[styles.preview, { borderColor: c.border }]}
          accessibilityLabel="Explore with sample data"
          accessibilityHint="Preview mode uses sample data and cannot send anything"
        >
          <Eye size={16} color={c.textSecondary} />
          <Txt v="small" c="textSecondary">
            Explore with sample data
          </Txt>
        </PressScale>
        {!apiConfigured ? (
          <Txt v="caption" c="warning" center>
            This build has no PAYZEN server configured (EXPO_PUBLIC_API_URL), so only the preview is available.
          </Txt>
        ) : (
          <PressScale onPress={() => router.push("/account/sign-in")} accessibilityLabel="Sign in to an existing PAYZEN account" style={{ alignSelf: "center", padding: space.sm }}>
            <Txt v="small" c="textSecondary">
              Have a PAYZEN account?{" "}
              <Txt v="small" c="accent">
                Sign in
              </Txt>
            </Txt>
          </PressScale>
        )}
        <Txt v="caption" c="textTertiary" center>
          By continuing you agree to the Terms and Privacy Policy.
        </Txt>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 48, borderRadius: radius.lg, borderWidth: 1, borderStyle: "dashed" },
});
