import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Bell, Check, ChevronDown, CircleUserRound, ScanLine, Settings2 } from "@/components/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { shortAddress } from "@/lib/format";
import { useApp } from "@/store/app";
import { HIT, radius, space, useTheme } from "@/theme";
import { PayzenMark } from "@/components/brand/PayzenLogo";
import { PressScale } from "@/components/ui/Pressable";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { Txt } from "@/components/ui/Text";
import { useNotifications, useWallets } from "@/data/hooks";

/**
 * Home top bar: profile + settings (left), wallet selector (centre),
 * scan + notifications (right). The wallet pill opens a switcher sheet.
 */
export function PayzenHeader() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const wallets = useWallets();
  const notifications = useNotifications();
  const active = useApp((s) => s.activeWalletId);
  const setApp = useApp((s) => s.set);
  const [open, setOpen] = useState(false);
  const list = wallets.data ?? [];
  const current = list.find((w) => w.id === active) ?? list[0];
  const unread = (notifications.data ?? []).filter((n) => !n.read).length;

  return (
    <View style={[styles.bar, { paddingTop: insets.top + 6 }]}>
      <View style={styles.side}>
        <PressScale onPress={() => router.push("/profile")} hitSlop={6} style={styles.btn} accessibilityLabel="Profile">
          <CircleUserRound size={22} color={c.text} />
        </PressScale>
        <PressScale onPress={() => router.push("/settings")} hitSlop={6} style={styles.btn} accessibilityLabel="Settings">
          <Settings2 size={21} color={c.text} />
        </PressScale>
      </View>
      <PressScale onPress={() => setOpen(true)} hapticOnPress="tap" accessibilityLabel={`Wallet: ${current?.name ?? "none"}. Switch wallet`} style={[styles.pill, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Txt v="small" numberOfLines={1} style={{ maxWidth: 150 }}>
          {current?.name ?? "No wallet"}
        </Txt>
        <ChevronDown size={14} color={c.textSecondary} />
      </PressScale>
      <View style={[styles.side, { justifyContent: "flex-end" }]}>
        <PressScale onPress={() => router.push({ pathname: "/scan", params: { target: "any" } })} hitSlop={6} style={styles.btn} accessibilityLabel="Scan QR code">
          <ScanLine size={21} color={c.text} />
        </PressScale>
        <PressScale onPress={() => router.push("/notifications")} hitSlop={6} style={styles.btn} accessibilityLabel={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell size={21} color={c.text} />
          {unread ? <View style={[styles.dot, { backgroundColor: c.accent, borderColor: c.bg }]} /> : null}
        </PressScale>
      </View>

      <Sheet visible={open} onClose={() => setOpen(false)} title="Wallets" subtitle="Keys stay on this device. PAYZEN never has them.">
        {list.map((w) => (
          <PressScale
            key={w.id}
            onPress={() => {
              setApp({ activeWalletId: w.id });
              setOpen(false);
            }}
            hapticOnPress="tap"
            style={styles.walletRow}
            accessibilityLabel={w.name}
          >
            <View style={[styles.avatar, { backgroundColor: c.surfaceHigh }]}>
              <PayzenMark size={20} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="body">{w.name}</Txt>
              <Txt v="monoSmall" c="textSecondary">
                {shortAddress(w.address, 8, 6)}
              </Txt>
            </View>
            {w.id === current?.id ? <Check size={18} color={c.accent} /> : null}
          </PressScale>
        ))}
        <Button
          label="Add or import a wallet"
          variant="secondary"
          onPress={() => {
            setOpen(false);
            router.push("/wallets");
          }}
          style={{ marginTop: space.md }}
        />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md, paddingBottom: space.xs },
  side: { flexDirection: "row", alignItems: "center", gap: 2, width: 100 },
  btn: { width: HIT, height: HIT, alignItems: "center", justifyContent: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, height: 36, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  dot: { position: "absolute", top: 10, right: 11, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
  walletRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, minHeight: 56 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
