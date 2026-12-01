import { useState } from "react";
import { Switch, View } from "react-native";
import { router } from "expo-router";
import { KeyRound, ShieldCheck, Smartphone } from "lucide-react-native";
import { createPhrase, keyringSupported } from "@/lib/wallet/keyring";
import { useOnboarding } from "@/store/session";
import { space, useTheme } from "@/theme";
import { Button, Card, Field, Notice, Screen, Txt } from "@/components/ui";

const ACKS = [
  "I'm responsible for my recovery phrase. If I lose it, nobody can recover my wallet, including PAYZEN.",
  "PAYZEN will never ask for my recovery phrase. Anyone who does is trying to steal my funds.",
];

/** Security introduction + wallet name + acknowledgements, then the phrase is generated on this device. */
export default function Create() {
  const { c } = useTheme();
  const { walletName, setName, setWords } = useOnboarding();
  const [acks, setAcks] = useState([false, false]);
  const [error, setError] = useState<string | null>(null);

  const generate = () => {
    try {
      setWords(createPhrase(), false);
      router.push("/onboarding/backup");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Screen title="New wallet" footer={<Button label="Create my wallet" onPress={generate} disabled={!acks.every(Boolean) || !walletName.trim() || !keyringSupported} />}>
      <Txt v="title2" style={{ marginBottom: space.lg }}>
        How your wallet stays yours
      </Txt>
      <View style={{ gap: space.md, marginBottom: space.xl }}>
        {[
          { I: Smartphone, t: "Created on this phone", d: "Your keys are generated here and stored in the phone's secure hardware (Keychain / Keystore)." },
          { I: KeyRound, t: "12-word recovery phrase", d: "It's the only backup of your wallet. Write it on paper and keep it offline." },
          { I: ShieldCheck, t: "You approve everything", d: "Every transaction needs your Face ID, fingerprint or passcode. PAYZEN can't move your funds." },
        ].map(({ I, t, d }) => (
          <View key={t} style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <I size={18} color={c.accent} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt v="body">{t}</Txt>
              <Txt v="small" c="textSecondary">
                {d}
              </Txt>
            </View>
          </View>
        ))}
      </View>
      <Field label="Wallet name" value={walletName} onChangeText={setName} maxLength={60} />
      <View style={{ gap: space.sm, marginTop: space.xl }}>
        {ACKS.map((a, i) => (
          <Card key={a} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <Txt v="small" c="textSecondary" style={{ flex: 1 }}>
              {a}
            </Txt>
            <Switch value={acks[i]} onValueChange={(v) => setAcks((s) => s.map((x, j) => (j === i ? v : x)))} trackColor={{ true: c.accent, false: c.surfaceHigh }} thumbColor="#fff" accessibilityLabel={a} />
          </Card>
        ))}
      </View>
      {!keyringSupported ? (
        <View style={{ marginTop: space.lg }}>
          <Notice tone="warning">Wallets can only be created in the iOS or Android app.</Notice>
        </View>
      ) : null}
      {error ? (
        <View style={{ marginTop: space.lg }}>
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}
    </Screen>
  );
}
