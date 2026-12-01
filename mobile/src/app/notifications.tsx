import { View } from "react-native";
import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, CreditCard, Info, ReceiptText, ShieldAlert, TrendingUp } from "lucide-react-native";
import { notifications as api } from "@/lib/api/endpoints";
import { timeAgo } from "@/lib/format";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { EmptyState, ErrorState, ListSkeleton, PressScale, Screen, Txt } from "@/components/ui";
import { useNotifications } from "@/data/hooks";

const ICON = { transaction: ReceiptText, security: ShieldAlert, payment: CreditCard, market: TrendingUp, system: Info } as const;

export default function Notifications() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const mode = useApp((s) => s.mode);
  const q = useNotifications();
  const readAll = useMutation({ mutationFn: () => api.readAll(), onSuccess: () => qc.invalidateQueries({ queryKey: ["live", "notifications"] }) });
  const unread = (q.data ?? []).filter((n) => !n.read).length;
  return (
    <Screen
      title="Notifications"
      refreshing={q.isRefetching}
      onRefresh={() => q.refetch()}
      right={
        unread && mode === "live" ? (
          <PressScale onPress={() => readAll.mutate()} hitSlop={8} accessibilityLabel="Mark all as read">
            <Txt v="small" c="accent">
              Read all
            </Txt>
          </PressScale>
        ) : null
      }
    >
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <ListSkeleton rows={5} />
      ) : q.data?.length ? (
        q.data.map((n) => {
          const I = ICON[n.kind];
          return (
            <PressScale
              key={n.id}
              onPress={() => (n.kind === "security" ? router.push("/security") : n.kind === "payment" ? router.push("/payments") : router.navigate("/(tabs)/activity"))}
              style={{ flexDirection: "row", gap: space.md, paddingVertical: space.md }}
              accessibilityLabel={`${n.read ? "" : "Unread. "}${n.title}. ${n.body}`}
            >
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: n.kind === "security" ? c.warningSoft : c.surfaceHigh, alignItems: "center", justifyContent: "center" }}>
                <I size={18} color={n.kind === "security" ? c.warning : c.textSecondary} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  {!n.read ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent }} /> : null}
                  <Txt v="body" style={{ flex: 1 }}>
                    {n.title}
                  </Txt>
                  <Txt v="caption" c="textTertiary">
                    {timeAgo(n.createdAt)}
                  </Txt>
                </View>
                <Txt v="small" c="textSecondary">
                  {n.body}
                </Txt>
              </View>
            </PressScale>
          );
        })
      ) : (
        <EmptyState icon={<Bell size={22} color={c.textSecondary} />} title="You're all caught up" />
      )}
    </Screen>
  );
}
