import { useMemo, useState } from "react";
import { ActivityIndicator, SectionList, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { History, Network, Search } from "@/components/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dayLabel } from "@/lib/format";
import { radius, space, useTheme } from "@/theme";
import { EmptyState, ErrorState, Field, ListSkeleton, PressScale, PreviewStrip, Segmented, Txt, useTabBarSpace } from "@/components/ui";
import { NetworkSelectorSheet, TransactionHistoryItem } from "@/components/wallet";
import { useActivity, useNetworks } from "@/data/hooks";
import type { TxItem } from "@/data/types";

type Cat = "all" | "out" | "in" | "swap" | "approval";
const CATS: { value: Cat; label: string }[] = [
  { value: "all", label: "All" },
  { value: "out", label: "Sent" },
  { value: "in", label: "Received" },
  { value: "swap", label: "Swaps" },
  { value: "approval", label: "Approvals" },
];

export default function Activity() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarSpace = useTabBarSpace();
  const q = useActivity();
  const networks = useNetworks();
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<Cat>("all");
  const [network, setNetwork] = useState<string | null>(null);
  const [netOpen, setNetOpen] = useState(false);

  const sections = useMemo(() => {
    const s = search.trim().toLowerCase();
    // One row per transaction even if pages overlap while new activity arrives during pagination.
    const seen = new Set<string>();
    const all = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
    const items = all.filter(
      (t: TxItem) =>
        (cat === "all" || t.direction === cat) &&
        (!network || t.networkId === network || t.networkId.startsWith(`${network}-`) || t.networkName.toLowerCase().startsWith(network)) &&
        (!s || [t.symbol, t.toSymbol, t.counterparty, t.counterpartyLabel, t.note, t.hash].some((f) => f?.toLowerCase().includes(s))),
    );
    const groups = new Map<string, TxItem[]>();
    for (const t of items) {
      const k = dayLabel(t.timestamp);
      groups.set(k, [...(groups.get(k) ?? []), t]);
    }
    return [...groups.entries()].map(([title, data]) => ({ title, data }));
  }, [q.data, search, cat, network]);

  const netName = network ? networks.data?.find((n) => n.id === network)?.name ?? network : "All networks";

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.xl, paddingBottom: space.sm, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
        <Txt v="title1" accessibilityRole="header">
          Activity
        </Txt>
        <PressScale onPress={() => setNetOpen(true)} style={[styles.netBtn, { backgroundColor: c.surface, borderColor: c.border }]} accessibilityLabel={`Network filter: ${netName}`}>
          <Network size={14} color={network ? c.accent : c.textSecondary} />
          <Txt v="small" c={network ? "accent" : "textSecondary"} numberOfLines={1}>
            {netName}
          </Txt>
        </PressScale>
      </View>
      <PreviewStrip />
      <View style={{ paddingHorizontal: space.xl, paddingTop: space.md, gap: space.md }}>
        <Field value={search} onChangeText={setSearch} placeholder="Search name, asset, note or hash" autoCapitalize="none" autoCorrect={false} right={<Search size={16} color={c.textTertiary} />} />
        <Segmented variant="chips" value={cat} onChange={setCat} options={CATS} label="Transaction type" />
      </View>
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <View style={{ padding: space.xl }}>
          <ListSkeleton rows={8} />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(t) => t.id}
          contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: tabBarSpace }}
          stickySectionHeadersEnabled
          refreshing={q.isRefetching && !q.isFetchingNextPage}
          onRefresh={() => q.refetch()}
          onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
          onEndReachedThreshold={0.4}
          renderSectionHeader={({ section }) => (
            <View style={{ backgroundColor: c.bg, paddingTop: space.lg, paddingBottom: space.xs }}>
              <Txt v="micro" c="textTertiary">
                {section.title.toUpperCase()}
              </Txt>
            </View>
          )}
          renderItem={({ item }) => <TransactionHistoryItem tx={item} onPress={() => router.push({ pathname: "/tx/[id]", params: { id: item.id } })} />}
          ListEmptyComponent={<EmptyState icon={<History size={22} color={c.textSecondary} />} title={search || cat !== "all" || network ? "Nothing matches" : "No activity yet"} body={search || cat !== "all" || network ? "Try a different search or filter." : "Transfers, swaps and approvals will appear here."} />}
          ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={c.accent} style={{ margin: space.lg }} /> : undefined}
        />
      )}
      <NetworkSelectorSheet visible={netOpen} onClose={() => setNetOpen(false)} networks={networks.data ?? []} selectedId={network} onSelect={setNetwork} />
    </View>
  );
}

const styles = StyleSheet.create({
  netBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 34, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, alignSelf: "flex-start" },
});
