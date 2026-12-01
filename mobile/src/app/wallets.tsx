import { View } from "react-native";
import { router } from "expo-router";
import { Download, Eye, Plus } from "lucide-react-native";
import { shortAddress } from "@/lib/format";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Card, Divider, ListSkeleton, Pill, Row, Screen, Txt } from "@/components/ui";
import { PayzenMark } from "@/components/brand/PayzenLogo";
import { useWallets } from "@/data/hooks";

/** Wallet management: multiple wallets, each with one or more accounts. */
export default function Wallets() {
  const { c } = useTheme();
  const mode = useApp((s) => s.mode);
  const active = useApp((s) => s.activeWalletId);
  const set = useApp((s) => s.set);
  const q = useWallets();
  return (
    <Screen title="Wallets">
      {q.isLoading ? (
        <ListSkeleton rows={2} />
      ) : (
        <View style={{ gap: space.sm }}>
          {(q.data ?? []).map((w) => (
            <Card key={w.id} style={{ gap: space.sm }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                <PayzenMark size={28} />
                <View style={{ flex: 1 }}>
                  <Txt v="body">{w.name}</Txt>
                  <Txt v="caption" c="textTertiary">
                    {w.kind.replace(/_/g, " ")} · non-custodial
                  </Txt>
                </View>
                {w.id === (active ?? q.data?.[0]?.id) ? <Pill label="Active" tone="accent" /> : <Txt v="small" c="accent" onPress={() => set({ activeWalletId: w.id })}>Use</Txt>}
              </View>
              {w.accounts.map((a) => (
                <View key={a.id} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Txt v="caption" c="textSecondary">
                    {a.family.toUpperCase()}
                  </Txt>
                  <Txt v="monoSmall" c="textSecondary" selectable>
                    {shortAddress(a.address, 10, 8)}
                  </Txt>
                </View>
              ))}
            </Card>
          ))}
        </View>
      )}

      <Card padded={false} style={{ paddingHorizontal: space.lg, marginTop: space.xl }}>
        <Row title="Create a new wallet" subtitle="New recovery phrase on this phone" left={<Plus size={20} color={c.textSecondary} />} onPress={() => router.push("/onboarding/create")} />
        <Divider inset={48} />
        <Row title="Import a wallet" subtitle="Use an existing 12 or 24-word phrase" left={<Download size={20} color={c.textSecondary} />} onPress={() => router.push("/onboarding/import")} />
        <Divider inset={48} />
        <Row title="Watch an address" subtitle="Track balances without keys" left={<Eye size={20} color={c.textSecondary} />} onPress={() => router.push("/onboarding/connect")} />
      </Card>
      {mode !== "live" ? (
        <Txt v="caption" c="textTertiary" style={{ marginTop: space.md }}>
          Preview wallets are samples. Creating or importing a real wallet needs a PAYZEN account.
        </Txt>
      ) : null}
    </Screen>
  );
}
