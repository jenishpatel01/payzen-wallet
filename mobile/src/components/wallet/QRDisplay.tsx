import { StyleSheet, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { radius, space } from "@/theme";

/**
 * Large, high-contrast QR (dark modules on white, quiet zone kept) so it scans
 * reliably in any lighting. The centre logo uses error-correction level H.
 */
export function QRDisplay({ value, size = 232 }: { value: string; size?: number }) {
  return (
    <View style={styles.card} accessibilityLabel="QR code" accessibilityRole="image">
      <QRCode value={value} size={size} color="#101313" backgroundColor="#FFFFFF" ecl="H" logo={require("../../../assets/icon.png")} logoSize={size * 0.2} logoBorderRadius={10} logoBackgroundColor="#FFFFFF" logoMargin={2} quietZone={8} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#FFFFFF", padding: space.md, borderRadius: radius.xl, alignSelf: "center" },
});
