import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useScreenGuard } from "@/lib/screen-guard";
import { ClipboardPaste } from "lucide-react-native";
import { isValidPhrase, keyringSupported, normalisePhrase } from "@/lib/wallet/keyring";
import { useOnboarding } from "@/store/session";
import { space, useTheme } from "@/theme";
import { Button, Field, Notice, PressScale, Screen, Txt } from "@/components/ui";

/** Import an existing BIP-39 phrase. Validated on-device (checksum); never sent anywhere. */
export default function ImportWallet() {
  useScreenGuard("pz-import");
  const { c } = useTheme();
  const { walletName, setName, setWords } = useOnboarding();
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const count = normalisePhrase(phrase) ? normalisePhrase(phrase).split(" ").length : 0;

  const next = () => {
    if (!isValidPhrase(phrase)) return setError("That isn't a valid 12 or 24-word recovery phrase. Check spelling and word order.");
    setWords(normalisePhrase(phrase).split(" "), true);
    setPhrase("");
    router.push("/onboarding/biometrics");
  };
  const paste = async () => {
    const t = await Clipboard.getStringAsync();
    setPhrase(t);
    // Don't leave a recovery phrase on the clipboard.
    await Clipboard.setStringAsync("");
  };

  return (
    <Screen title="Import wallet" footer={<Button label="Import" onPress={next} disabled={!(count === 12 || count === 24) || !keyringSupported} />}>
      <Notice tone="info">Your phrase is checked and stored on this phone only. PAYZEN never receives it.</Notice>
      <View style={{ gap: space.lg, marginTop: space.xl }}>
        <Field label="Wallet name" value={walletName} onChangeText={setName} maxLength={60} />
        <Field
          label="Recovery phrase"
          value={phrase}
          onChangeText={(t) => {
            setPhrase(t);
            setError(null);
          }}
          placeholder="word1 word2 word3 …"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          importantForAutofill="no"
          secureTextEntry={false}
          multiline
          numberOfLines={4}
          mono
          style={{ minHeight: 110, textAlignVertical: "top" }}
          error={error}
          hint={`${count} words`}
          right={
            <PressScale onPress={paste} accessibilityLabel="Paste phrase" style={{ alignSelf: "flex-start", marginTop: space.md }}>
              <ClipboardPaste size={18} color={c.textSecondary} />
            </PressScale>
          }
        />
      </View>
      {!keyringSupported ? (
        <View style={{ marginTop: space.lg }}>
          <Notice tone="warning">Wallets can only be imported in the iOS or Android app.</Notice>
        </View>
      ) : null}
      <Txt v="caption" c="textTertiary" style={{ marginTop: space.xl }}>
        Supports standard BIP-39 phrases (EVM account m/44'/60'/0'/0/0). Hardware wallets and WalletConnect are coming later.
      </Txt>
    </Screen>
  );
}
