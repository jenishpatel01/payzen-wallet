import { StyleSheet, Switch, View } from "react-native";
import { router } from "expo-router";
import { AppWindow, CheckCircle2, CircleAlert, KeyRound, ShieldCheck, Smartphone, Stamp } from "lucide-react-native";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Button, Card, Divider, ErrorState, ListSkeleton, Row, Screen, Txt } from "@/components/ui";
import { useSecurity } from "@/data/hooks";

const BASIS: Record<string, string> = { verified: "Checked by PAYZEN", verified_onchain: "Read from the blockchain", self_reported: "Your confirmation", device: "This device" };

/** Security Center: what PAYZEN checked, what needs attention, and the tools to fix it. No invented score. */
export default function SecurityCenter() {
  const { c } = useTheme();
  const q = useSecurity();
  const { safeMode, set } = useApp();
  const data = q.data;
  const open = data?.checklist.filter((x) => !x.ok) ?? [];

  return (
    <Screen title="Security Center" refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !data ? (
        <ListSkeleton rows={5} />
      ) : (
        <>
          <View style={{ alignItems: "center", gap: space.sm, paddingVertical: space.lg }}>
            <ShieldCheck size={40} color={open.length ? c.warning : c.accent} />
            <Txt v="title2" center>
              {open.length ? `${open.length} ${open.length === 1 ? "item needs" : "items need"} attention` : "All checks passed"}
            </Txt>
            <Txt v="small" c="textSecondary" center style={{ maxWidth: 320 }}>
              These are the checks PAYZEN ran. They don't guarantee your wallet is safe.
            </Txt>
          </View>

          <Card padded={false} style={{ paddingHorizontal: space.lg }}>
            {data.checklist.map((item, i) => (
              <View key={item.id}>
                {i ? <Divider inset={36} /> : null}
                <View style={styles.check}>
                  {item.ok ? <CheckCircle2 size={20} color={c.accent} /> : <CircleAlert size={20} color={c.warning} />}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt v="body">{item.title}</Txt>
                    <Txt v="small" c="textSecondary">
                      {item.detail}
                    </Txt>
                    <Txt v="caption" c="textTertiary">
                      {BASIS[item.basis] ?? item.basis}
                    </Txt>
                  </View>
                  {item.action ? <Button label={item.action.label} size="sm" block={false} variant="secondary" onPress={() => router.push(item.action!.href as never)} /> : null}
                </View>
              </View>
            ))}
          </Card>

          <Txt v="micro" c="textTertiary" style={{ marginTop: space.xl, marginBottom: space.sm }}>
            TOOLS
          </Txt>
          <Card padded={false} style={{ paddingHorizontal: space.lg }}>
            <Row title="Approval Firewall" subtitle={`${data.approvals.filter((a) => a.status === "active").length} active · ${data.approvals.filter((a) => a.unlimited && a.status === "active").length} unlimited`} left={<Stamp size={20} color={c.textSecondary} />} onPress={() => router.push("/security/approvals")} />
            <Divider inset={48} />
            <Row title="Devices & sessions" subtitle={`${data.devices.length} signed in`} left={<Smartphone size={20} color={c.textSecondary} />} onPress={() => router.push("/security/devices")} />
            <Divider inset={48} />
            <Row title="Connected apps" subtitle={`${data.apps.length} connected`} left={<AppWindow size={20} color={c.textSecondary} />} onPress={() => router.push("/security/apps")} />
            <Divider inset={48} />
            <Row title="Recovery phrase" subtitle="Backup status and recovery guidance" left={<KeyRound size={20} color={c.textSecondary} />} onPress={() => router.push("/security/backup")} />
            <Divider inset={48} />
            <Row
              title="Safe Mode"
              subtitle="Extra confirmation when Copilot flags a risk"
              left={<ShieldCheck size={20} color={c.textSecondary} />}
              right={<Switch value={safeMode} onValueChange={(v) => set({ safeMode: v })} trackColor={{ true: c.accent, false: c.surfaceHigh }} thumbColor="#fff" accessibilityLabel="Safe Mode" />}
            />
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  check: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingVertical: space.md },
});
