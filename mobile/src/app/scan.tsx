import { useRef, useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { haptic } from "@/lib/haptics";
import { parsePaymentQr } from "@/lib/qr";
import { pair } from "@/lib/walletconnect/client";
import { isPairingUri } from "@/lib/walletconnect/policy";
import { useSend } from "@/store/session";
import { HIT, radius, space, useTheme } from "@/theme";
import { Button, PressScale, Txt } from "@/components/ui";

/** QR scanner (full-screen modal). Camera is unmounted when the screen loses focus. */
export default function Scan() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { target } = useLocalSearchParams<{ target?: string }>();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [bad, setBad] = useState<string | null>(null);
  const handled = useRef(false);
  const patch = useSend((s) => s.patch);

  const onScan = ({ data }: { data: string }) => {
    if (handled.current) return;
    // WalletConnect pairing code: connect (the app's request then opens for approval).
    if (isPairingUri(data)) {
      handled.current = true;
      haptic.success();
      pair(data).catch(() => undefined);
      router.replace("/walletconnect");
      return;
    }
    const parsed = parsePaymentQr(data);
    if (!parsed) {
      setBad("That QR code doesn't contain a wallet address.");
      return;
    }
    handled.current = true;
    haptic.success();
    patch({ to: parsed.address, ...(parsed.amount ? { amount: parsed.amount } : {}) });
    // From the recipient step: go back to it (it picks up the scanned address). From Home: start a send.
    if (target === "send") router.back();
    else router.replace("/send");
  };

  const close = (
    <PressScale onPress={() => router.back()} accessibilityLabel="Close scanner" style={[styles.close, { top: insets.top + 8 }]}>
      <X size={24} color="#fff" />
    </PressScale>
  );

  if (Platform.OS === "web" || !permission) {
    return (
      <View style={[styles.center, { backgroundColor: c.bg }]}>
        {close}
        <Txt v="body" c="textSecondary" center>
          {Platform.OS === "web" ? "QR scanning works in the iOS and Android app." : "Checking camera access…"}
        </Txt>
      </View>
    );
  }
  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: c.bg, gap: space.lg, padding: space.xxl }]}>
        {close}
        <Txt v="title2" center>
          Camera access
        </Txt>
        <Txt v="body" c="textSecondary" center>
          PAYZEN uses the camera only to scan address and payment QR codes. Nothing is recorded.
        </Txt>
        {permission.canAskAgain ? <Button label="Allow camera" onPress={requestPermission} /> : <Button label="Open Settings" onPress={() => Linking.openSettings()} />}
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      {focused ? <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={onScan} /> : null}
      <View style={styles.frameWrap} pointerEvents="none">
        <View style={[styles.frame, { borderColor: c.accent }]} />
        <Txt v="body" style={{ color: "#fff", marginTop: space.xl }} center>
          {bad ?? "Point at a wallet or payment QR code"}
        </Txt>
      </View>
      {close}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  close: { position: "absolute", left: space.lg, width: HIT, height: HIT, borderRadius: HIT / 2, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" },
  frameWrap: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  frame: { width: 250, height: 250, borderRadius: radius.xl, borderWidth: 3 },
});
