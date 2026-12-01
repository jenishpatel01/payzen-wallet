import { useMemo, useState } from "react";
import { FlatList, Image, StyleSheet, View } from "react-native";
import { Check, ChevronDown, Search } from "lucide-react-native";
import { networkLogo } from "@/lib/logos";
import { radius, space, useTheme } from "@/theme";
import { Field } from "@/components/ui/Field";
import { PressScale } from "@/components/ui/Pressable";
import { Sheet } from "@/components/ui/Sheet";
import { Txt } from "@/components/ui/Text";
import type { Holding, NetworkItem } from "@/data/types";
import { AssetIcon } from "./AssetIcon";
import { Money, TokenAmount } from "./Money";

/** Tappable "field" that opens a selector sheet. */
export function SelectorField({ label, value, left, onPress, placeholder = "Select" }: { label: string; value?: string; left?: React.ReactNode; onPress: () => void; placeholder?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Txt v="small" c="textSecondary">
        {label}
      </Txt>
      <PressScale onPress={onPress} scaleTo={0.985} hapticOnPress="tap" accessibilityLabel={`${label}: ${value ?? placeholder}`} style={[styles.field, { backgroundColor: c.surface, borderColor: c.border }]}>
        {left}
        <Txt v="body" c={value ? "text" : "textTertiary"} style={{ flex: 1 }} numberOfLines={1}>
          {value ?? placeholder}
        </Txt>
        <ChevronDown size={18} color={c.textSecondary} />
      </PressScale>
    </View>
  );
}

export function AssetSelectorSheet({ visible, onClose, holdings, onSelect, selectedKey, title = "Select asset" }: { visible: boolean; onClose: () => void; holdings: Holding[]; onSelect: (h: Holding) => void; selectedKey?: string; title?: string }) {
  const { c } = useTheme();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return holdings.filter((h) => !s || h.symbol.toLowerCase().includes(s) || h.name.toLowerCase().includes(s) || h.networkName.toLowerCase().includes(s));
  }, [q, holdings]);
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <Field value={q} onChangeText={setQ} placeholder="Search name or network" autoCapitalize="none" right={<Search size={16} color={c.textTertiary} />} />
      <FlatList
        data={list}
        keyExtractor={(h) => h.key}
        style={{ maxHeight: 420, marginTop: space.sm }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Txt v="small" c="textSecondary" center style={{ paddingVertical: space.xl }}>
            No assets match “{q}”.
          </Txt>
        }
        renderItem={({ item: h }) => (
          <PressScale
            onPress={() => {
              onSelect(h);
              onClose();
            }}
            scaleTo={0.985}
            hapticOnPress="tap"
            accessibilityLabel={`${h.symbol} on ${h.networkName}`}
            style={styles.item}
          >
            <AssetIcon symbol={h.symbol} networkId={h.networkId} size={36} />
            <View style={{ flex: 1 }}>
              <Txt v="body">{h.symbol}</Txt>
              <Txt v="small" c="textSecondary">
                {h.networkName}
              </Txt>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <TokenAmount value={h.balance} v="body" />
              {h.value ? <Money value={h.value} v="small" c="textSecondary" /> : null}
            </View>
            {selectedKey === h.key ? <Check size={18} color={c.accent} /> : null}
          </PressScale>
        )}
      />
    </Sheet>
  );
}

export function NetworkSelectorSheet({ visible, onClose, networks, selectedId, onSelect }: { visible: boolean; onClose: () => void; networks: NetworkItem[]; selectedId?: string | null; onSelect: (id: string | null) => void }) {
  const { c } = useTheme();
  const all = [{ id: "__all", name: "All networks", family: "", isTestnet: false, transactable: true, nativeSymbol: "" }, ...networks];
  return (
    <Sheet visible={visible} onClose={onClose} title="Networks">
      <FlatList
        data={all}
        keyExtractor={(n) => n.id}
        style={{ maxHeight: 460 }}
        renderItem={({ item: n }) => {
          const on = (selectedId ?? "__all") === n.id;
          const logo = n.id === "__all" ? undefined : networkLogo(n.id);
          return (
            <PressScale
              onPress={() => {
                onSelect(n.id === "__all" ? null : n.id);
                onClose();
              }}
              style={styles.item}
              hapticOnPress="tap"
              accessibilityLabel={n.name}
              accessibilityState={{ selected: on }}
            >
              {logo ? <Image source={logo} style={{ width: 30, height: 30, borderRadius: 15 }} /> : <View style={[styles.allDot, { backgroundColor: c.surfaceHigh }]} />}
              <View style={{ flex: 1 }}>
                <Txt v="body">{n.name}</Txt>
                {n.isTestnet ? (
                  <Txt v="caption" c="warning">
                    Testnet
                  </Txt>
                ) : null}
              </View>
              {on ? <Check size={18} color={c.accent} /> : null}
            </PressScale>
          );
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: "row", alignItems: "center", gap: space.md, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, minHeight: 56 },
  item: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, minHeight: 56 },
  allDot: { width: 30, height: 30, borderRadius: 15 },
});
