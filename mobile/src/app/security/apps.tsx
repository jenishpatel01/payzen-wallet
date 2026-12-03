import { View } from "react-native";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AppWindow } from "lucide-react-native";
import { security } from "@/lib/api/endpoints";
import { timeAgo } from "@/lib/format";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Button, Card, EmptyState, ErrorState, ListSkeleton, Notice, Screen, Txt } from "@/components/ui";
import { useSecurity } from "@/data/hooks";

/** dApps connected to this wallet (as recorded by PAYZEN). */
export default function ConnectedApps() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const mode = useApp((s) => s.mode);
  const q = useSecurity();
  const disconnect = useMutation({ mutationFn: (id: string) => security.disconnectApp(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["live", "security"] }) });
  return (
    <Screen title="Connected apps" refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <View style={{ marginBottom: space.lg }}>
        <Notice tone="info">Apps connected with WalletConnect from this phone, or recorded elsewhere. Disconnecting here updates your account; to also end a session held on this phone, use WalletConnect.</Notice>
        <Button label="Open WalletConnect" variant="secondary" size="md" onPress={() => router.push("/walletconnect")} style={{ marginTop: space.sm }} />
      </View>
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <ListSkeleton rows={2} />
      ) : q.data.apps.length ? (
        <View style={{ gap: space.sm }}>
          {q.data.apps.map((a) => (
            <Card key={a.id} style={{ gap: space.sm }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                <AppWindow size={22} color={c.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Txt v="body">{a.name}</Txt>
                  <Txt v="small" c="textSecondary">
                    {a.domain} · since {timeAgo(a.connectedAt)}
                  </Txt>
                </View>
              </View>
              <Txt v="caption" c="textTertiary">
                Can: {a.permissions.join(", ") || "view your address"}
              </Txt>
              <Button label="Disconnect" variant="secondary" size="md" onPress={() => disconnect.mutate(a.id)} disabled={mode !== "live"} loading={disconnect.isPending && disconnect.variables === a.id} />
            </Card>
          ))}
        </View>
      ) : (
        <EmptyState icon={<AppWindow size={22} color={c.textSecondary} />} title="No connected apps" />
      )}
    </Screen>
  );
}
