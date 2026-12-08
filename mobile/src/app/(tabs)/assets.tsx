import { useMemo, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { router } from "expo-router";
import { Eye, EyeOff, Network, Search, SlidersHorizontal, Star } from "@/components/icons";
import { useApp } from "@/store/app";
import { radius, space, useTheme } from "@/theme";
import { EmptyState, ErrorState, Field, ListSkeleton, PressScale, Screen, Segmented, Sheet, Txt } from "@/components/ui";
import { AssetIcon, AssetListItem, MarketList, Money, NetworkSelectorSheet, PrivacyToggle } from "@/components/wallet";
import { useMarket, useNetworks, useOverview } from "@/data/hooks";
import { fiat } from "@/lib/format";

type Filter = "all" | "favorites";

export default function Assets() {
  const { c } = useTheme();
  const overview = useOverview();
  const networks = useNetworks();
  const { favorites, hiddenAssets, hideSmall, toggleHidden, set, currency, privacy } = useApp();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [network, setNetwork] = useState<string | null>(null);
  const [netOpen, setNetOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const [view, setView] = useState<"mine" | "market">("mine");
  const market = useMarket(view === "market");

  const all = useMemo(() => overview.data?.holdings ?? [], [overview.data]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all
      .filter((h) => !hiddenAssets.includes(h.key))
      .filter((h) => filter === "all" || favorites.includes(h.key))
      .filter((h) => !network || h.networkId === network || h.networkId.startsWith(`${network}-`))
      .filter((h) => !hideSmall || h.value === null || Number(h.value) >= 1)
      .filter((h) => !s || h.symbol.toLowerCase().includes(s) || h.name.toLowerCase().includes(s))
      .sort((a, b) => Number(b.value ?? -1) - Number(a.value ?? -1));
  }, [all, q, filter, network, favorites, hiddenAssets, hideSmall]);
  const netName = network ? networks.data?.find((n) => n.id === network)?.name ?? network : "All networks";

  return (
    <Screen
      nav="none"
      title="Assets"
      tabRoot
      right={<PrivacyToggle />}
      refreshing={view === "mine" ? overview.isRefetching : market.isRefetching}
      onRefresh={() => (view === "mine" ? overview.refetch() : market.refetch())}
    >
      <View style={{ marginBottom: space.lg }}>
        <Segmented
          variant="underline"
          value={view}
          onChange={setView}
          label="Assets view"
          options={[
            { value: "mine", label: "Your assets" },
            { value: "market", label: "Market" },
          ]}
        />
      </View>

      {view === "market" ? (
        <MarketList query={market} />
      ) : (
        <>
      <View style={styles.total}>
        <Txt v="small" c="textSecondary">
          Portfolio value
        </Txt>
        <Txt v="title1" tabular>
          {fiat(overview.data?.total ?? null, currency, { privacy })}
        </Txt>
      </View>

      <Field value={q} onChangeText={setQ} placeholder="Search assets" autoCapitalize="none" autoCorrect={false} right={<Search size={16} color={c.textTertiary} />} />

      <View style={styles.toolbar}>
        <Segmented
          variant="chips"
          value={filter}
          onChange={setFilter}
          label="Asset filter"
          options={[
            { value: "all", label: "All" },
            { value: "favorites", label: "Favorites" },
          ]}
        />
        <View style={{ flex: 1 }} />
        <PressScale onPress={() => setNetOpen(true)} style={[styles.tool, { backgroundColor: c.surface, borderColor: c.border }]} accessibilityLabel={`Network filter: ${netName}`}>
          <Network size={15} color={network ? c.accent : c.textSecondary} />
          <Txt v="small" c={network ? "accent" : "textSecondary"} numberOfLines={1} style={{ maxWidth: 110 }}>
            {netName}
          </Txt>
        </PressScale>
        <PressScale onPress={() => setManage(true)} style={[styles.toolIcon, { backgroundColor: c.surface, borderColor: c.border }]} accessibilityLabel="Manage tokens">
          <SlidersHorizontal size={16} color={c.textSecondary} />
        </PressScale>
      </View>

      {overview.error ? (
        <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
      ) : overview.isLoading ? (
        <ListSkeleton rows={7} />
      ) : list.length ? (
        list.map((h) => <AssetListItem key={h.key} h={h} favorite={favorites.includes(h.key)} onPress={() => router.push({ pathname: "/asset/[key]", params: { key: h.key } })} />)
      ) : (
        <EmptyState
          icon={filter === "favorites" ? <Star size={22} color={c.textSecondary} /> : <Search size={22} color={c.textSecondary} />}
          title={filter === "favorites" ? "No favorites yet" : all.length ? "No matching assets" : "No assets yet"}
          body={filter === "favorites" ? "Open an asset and tap the star to pin it here." : all.length ? "Try another search or network." : "Receive crypto to see it here."}
        />
      )}
        </>
      )}

      <NetworkSelectorSheet visible={netOpen} onClose={() => setNetOpen(false)} networks={networks.data ?? []} selectedId={network} onSelect={setNetwork} />

      <Sheet visible={manage} onClose={() => setManage(false)} title="Manage tokens" subtitle="Hidden tokens stay in your wallet; they're only hidden from lists.">
        <View style={[styles.toggleRow, { borderBottomColor: c.border }]}>
          <View style={{ flex: 1 }}>
            <Txt v="body">Hide small balances</Txt>
            <Txt v="small" c="textSecondary">
              Under {fiat("1", currency)} in value
            </Txt>
          </View>
          <Switch value={hideSmall} onValueChange={(v) => set({ hideSmall: v })} trackColor={{ true: c.accent, false: c.surfaceHigh }} thumbColor="#fff" accessibilityLabel="Hide small balances" />
        </View>
        {all.map((h) => {
          const hidden = hiddenAssets.includes(h.key);
          return (
            <PressScale key={h.key} onPress={() => toggleHidden(h.key)} style={styles.manageRow} accessibilityLabel={`${hidden ? "Show" : "Hide"} ${h.symbol} on ${h.networkName}`}>
              <AssetIcon symbol={h.symbol} networkId={h.networkId} size={32} />
              <View style={{ flex: 1 }}>
                <Txt v="body" c={hidden ? "textTertiary" : "text"}>
                  {h.symbol}
                </Txt>
                <Txt v="caption" c="textTertiary">
                  {h.networkName}
                </Txt>
              </View>
              {h.value ? <Money value={h.value} v="small" c="textSecondary" /> : null}
              {hidden ? <EyeOff size={18} color={c.textTertiary} /> : <Eye size={18} color={c.accent} />}
            </PressScale>
          );
        })}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  total: { gap: 2, marginBottom: space.lg },
  toolbar: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.md, marginBottom: space.sm },
  tool: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 34, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth },
  toolIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingBottom: space.md, marginBottom: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  manageRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm, minHeight: 52 },
});
