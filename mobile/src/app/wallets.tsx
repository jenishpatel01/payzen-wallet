import { useState } from "react";
import { Alert, Platform, View } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Eye, Layers, Plus, Trash2 } from "lucide-react-native";
import { errorMessage } from "@/lib/api/client";
import { shortAddress } from "@/lib/format";
import { addMissingAccounts, FAMILIES } from "@/lib/wallet/accounts";
import { hasPhrase, KeyringError, keyringSupported, removeFromPhone, storedAddresses } from "@/lib/wallet/keyring";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Button, Card, Divider, ListSkeleton, Notice, Pill, Row, Screen, Txt } from "@/components/ui";
import { PayzenMark } from "@/components/brand/PayzenLogo";
import { useWallets } from "@/data/hooks";
import type { WalletItem } from "@/data/types";

const FAMILY_LABEL: Record<string, string> = { evm: "EVM", solana: "Solana", tron: "TRON" };

/** Wallet management: multiple wallets, each with one account per chain family. */
export default function Wallets() {
  const { c } = useTheme();
  const mode = useApp((s) => s.mode);
  const active = useApp((s) => s.activeWalletId);
  const set = useApp((s) => s.set);
  const q = useWallets();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "info" | "danger"; text: string } | null>(null);
  // Which wallets have their keys on this phone (checked without reading any secret).
  const onPhone = useQuery({
    queryKey: [mode, "on-phone", (q.data ?? []).map((w) => w.id).join(",")],
    queryFn: async () => Object.fromEntries(await Promise.all((q.data ?? []).map(async (w) => [w.id, await hasPhrase(w.id)] as const))),
    enabled: mode === "live" && keyringSupported && !!q.data?.length,
  });

  const addChains = async (w: WalletItem) => {
    setBusy(w.id);
    setMsg(null);
    try {
      const addresses = await storedAddresses(w.id, "Add Solana and TRON to this wallet");
      const added = await addMissingAccounts(w, addresses);
      setMsg({ tone: "info", text: added.length ? `Added ${added.map((f) => FAMILY_LABEL[f]).join(" and ")}. Only public addresses were sent.` : "This wallet already has every supported chain." });
      void qc.invalidateQueries();
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof KeyringError ? e.message : errorMessage(e) });
    } finally {
      setBusy(null);
    }
  };

  const remove = (w: WalletItem) => {
    const go = async () => {
      try {
        await removeFromPhone(w.id);
        if (active === w.id) set({ activeWalletId: null });
        setMsg({ tone: "info", text: `${w.name}'s keys were removed from this phone. Restore it any time with its recovery phrase.` });
        void onPhone.refetch();
      } catch (e) {
        setMsg({ tone: "danger", text: e instanceof KeyringError ? e.message : "Couldn't remove the keys." });
      }
    };
    if (Platform.OS === "web") return void go();
    Alert.alert("Remove from this phone?", "The wallet's keys will be deleted from this phone. Funds stay on the blockchain, but without your recovery phrase you can't get them back.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void go() },
    ]);
  };

  return (
    <Screen title="Wallets">
      {msg ? (
        <View style={{ marginBottom: space.md }}>
          <Notice tone={msg.tone}>{msg.text}</Notice>
        </View>
      ) : null}
      {q.isLoading ? (
        <ListSkeleton rows={2} />
      ) : (
        <View style={{ gap: space.sm }}>
          {(q.data ?? []).map((w) => {
            const local = onPhone.data?.[w.id] === true;
            const missing = FAMILIES.filter((f) => !w.accounts.some((a) => a.family === f));
            return (
              <Card key={w.id} style={{ gap: space.sm }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                  <PayzenMark size={28} />
                  <View style={{ flex: 1 }}>
                    <Txt v="body">{w.name}</Txt>
                    <Txt v="caption" c="textTertiary">
                      {w.kind.replace(/_/g, " ")} · non-custodial{mode === "live" && keyringSupported ? (local ? " · keys on this phone" : " · keys not on this phone") : ""}
                    </Txt>
                  </View>
                  {w.id === (active ?? q.data?.[0]?.id) ? (
                    <Pill label="Active" tone="accent" />
                  ) : (
                    <Txt v="small" c="accent" onPress={() => set({ activeWalletId: w.id })} accessibilityRole="button" style={{ padding: space.sm }}>
                      Use
                    </Txt>
                  )}
                </View>
                {w.accounts.map((a) => (
                  <View key={a.id} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <Txt v="caption" c="textSecondary">
                      {FAMILY_LABEL[a.family] ?? a.family.toUpperCase()}
                    </Txt>
                    <Txt v="monoSmall" c="textSecondary" selectable>
                      {shortAddress(a.address, 10, 8)}
                    </Txt>
                  </View>
                ))}
                {local && missing.length && w.kind.startsWith("SELF_CUSTODY") ? (
                  <Button label={`Add ${missing.map((f) => FAMILY_LABEL[f]).join(" and ")}`} icon={<Layers size={16} color={c.text} />} variant="secondary" size="sm" loading={busy === w.id} onPress={() => addChains(w)} accessibilityHint="Asks for Face ID, fingerprint or passcode, derives the addresses on this phone and registers only the public addresses" />
                ) : null}
                {local ? <Button label="Remove from this phone" icon={<Trash2 size={16} color={c.negative} />} variant="ghost" size="sm" onPress={() => remove(w)} /> : null}
              </Card>
            );
          })}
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
