import { useMemo, useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { Search } from "lucide-react-native";
import { useSend } from "@/store/session";
import { space, useTheme } from "@/theme";
import { EmptyState, ErrorState, Field, ListSkeleton, Screen, Txt } from "@/components/ui";
import { AssetListItem } from "@/components/wallet";
import { Steps } from "@/components/wallet/Steps";
import { useOverview } from "@/data/hooks";

/** Step 1: choose the asset and network (each row is one asset on one network). */
export default function SendAsset() {
  const { c } = useTheme();
  const overview = useOverview();
  const patch = useSend((s) => s.patch);
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (overview.data?.holdings ?? []).filter((h) => h.balance && /[1-9]/.test(h.balance)).filter((h) => !s || h.symbol.toLowerCase().includes(s) || h.name.toLowerCase().includes(s) || h.networkName.toLowerCase().includes(s));
  }, [overview.data, q]);

  return (
    <Screen title="Send" nav="close">
      <Steps current={1} />
      <Txt v="title2" style={{ marginBottom: space.md }}>
        What do you want to send?
      </Txt>
      <Field value={q} onChangeText={setQ} placeholder="Search asset or network" autoCapitalize="none" right={<Search size={16} color={c.textTertiary} />} />
      <View style={{ marginTop: space.sm }}>
        {overview.error ? (
          <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
        ) : overview.isLoading ? (
          <ListSkeleton rows={5} />
        ) : list.length ? (
          list.map((h) => (
            <AssetListItem
              key={h.key}
              h={h}
              onPress={() => {
                patch({ holding: h, amount: "", prepared: null });
                router.push("/send/recipient");
              }}
            />
          ))
        ) : (
          <EmptyState title="Nothing to send yet" body="Assets with a balance appear here." />
        )}
      </View>
    </Screen>
  );
}
