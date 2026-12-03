import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Cable, Eye, HardDrive } from "lucide-react-native";
import { errorMessage } from "@/lib/api/client";
import { wallets as walletsApi } from "@/lib/api/endpoints";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Button, Card, Field, Notice, Pill, Screen, Txt } from "@/components/ui";
import { checkRecipientFormat } from "@/components/wallet";

/** Connect an existing wallet: watch-only today; WalletConnect and hardware wallets are planned. */
export default function Connect() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const mode = useApp((s) => s.mode);
  const set = useApp((s) => s.set);
  const [address, setAddress] = useState("");
  const [name, setName] = useState("Watched wallet");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formatError = address ? checkRecipientFormat(address, "evm") : null;

  const watch = async () => {
    setBusy(true);
    setError(null);
    try {
      const w = await walletsApi.create({ name, kind: "WATCH_ONLY", connector: "watch", accounts: [{ family: "EVM", address: address.trim() }] });
      set({ activeWalletId: w.id });
      void qc.invalidateQueries();
      router.replace("/(tabs)");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Connect a wallet">
      <Card style={{ gap: space.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <Eye size={20} color={c.accent} />
          <Txt v="title3" style={{ flex: 1 }}>
            Watch an address
          </Txt>
        </View>
        <Txt v="small" c="textSecondary">
          Track balances and activity of any EVM address. Watch-only wallets can't send.
        </Txt>
        <Field label="Name" value={name} onChangeText={setName} />
        <Field label="Address" value={address} onChangeText={setAddress} placeholder="0x…" autoCapitalize="none" autoCorrect={false} mono error={formatError ?? error} />
        <Button label="Watch address" onPress={watch} loading={busy} disabled={!address || !!formatError || mode !== "live"} />
        {mode !== "live" ? <Notice tone="info">Sign in to a PAYZEN account to add watched wallets.</Notice> : null}
      </Card>

      {[
        { I: Cable, t: "Use another wallet inside PAYZEN", d: "Signing with MetaMask, Rainbow and others from this app isn't supported. To connect dApps TO your PAYZEN wallet, use WalletConnect in Security → Connected apps." },
        { I: HardDrive, t: "Hardware wallets", d: "Ledger over Bluetooth. Needs a reviewed native integration." },
      ].map(({ I, t, d }) => (
        <Card key={t} style={{ gap: space.sm, marginTop: space.md, opacity: 0.75 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <I size={20} color={c.textSecondary} />
            <Txt v="title3" style={{ flex: 1 }}>
              {t}
            </Txt>
            <Pill label="Planned" />
          </View>
          <Txt v="small" c="textSecondary">
            {d}
          </Txt>
        </Card>
      ))}
    </Screen>
  );
}
