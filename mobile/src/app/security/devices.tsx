import { Alert, Platform, View } from "react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Laptop, Smartphone } from "lucide-react-native";
import { errorMessage } from "@/lib/api/client";
import { security } from "@/lib/api/endpoints";
import { timeAgo } from "@/lib/format";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Button, Card, ErrorState, ListSkeleton, Notice, Pill, Screen, Txt } from "@/components/ui";
import { useSecurity } from "@/data/hooks";

/** Devices signed in to the PAYZEN account. Removing one signs it out and forces the new-device check. */
export default function Devices() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const mode = useApp((s) => s.mode);
  const q = useSecurity();
  const remove = useMutation({ mutationFn: (id: string) => security.removeDevice(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["live", "security"] }) });
  const confirm = (id: string, name: string) => {
    if (Platform.OS === "web") return remove.mutate(id);
    Alert.alert(`Sign out ${name}?`, "It will need your password and an emailed code to sign in again.", [{ text: "Cancel" }, { text: "Sign out", style: "destructive", onPress: () => remove.mutate(id) }]);
  };
  return (
    <Screen title="Devices & sessions" refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      {remove.error ? <Notice tone="danger">{errorMessage(remove.error)}</Notice> : null}
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <ListSkeleton rows={3} />
      ) : (
        <View style={{ gap: space.sm }}>
          {q.data.devices.map((d) => (
            <Card key={d.id} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
              {d.platform === "ios" || d.platform === "android" ? <Smartphone size={22} color={c.textSecondary} /> : <Laptop size={22} color={c.textSecondary} />}
              <View style={{ flex: 1, gap: 2 }}>
                <Txt v="body">{d.name}</Txt>
                <Txt v="small" c="textSecondary">
                  {d.current ? "This device" : `Active ${timeAgo(d.lastActiveAt)}`}
                </Txt>
              </View>
              {d.current ? <Pill label="Current" tone="accent" /> : <Button label="Sign out" size="sm" variant="danger" block={false} onPress={() => confirm(d.id, d.name)} disabled={mode !== "live"} />}
            </Card>
          ))}
          <Txt v="caption" c="textTertiary">
            Locations aren't shown: PAYZEN stores only a truncated IP, not your location.
          </Txt>
        </View>
      )}
    </Screen>
  );
}
