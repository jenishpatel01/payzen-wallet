import { useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { EyeOff, KeyRound, ShieldAlert } from "lucide-react-native";
import { wallets as walletsApi } from "@/lib/api/endpoints";
import { haptic } from "@/lib/haptics";
import { KeyringError, keyringSupported, revealPhrase } from "@/lib/wallet/keyring";
import { useApp } from "@/store/app";
import { radius, space, useTheme } from "@/theme";
import { Button, Card, Notice, Pill, Screen, Txt } from "@/components/ui";
import { useWallets } from "@/data/hooks";
import { useScreenGuard } from "@/lib/screen-guard";

/** Backup status (self-reported: PAYZEN can't see the phrase) and on-device reveal behind biometrics. */
export default function Backup() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const mode = useApp((s) => s.mode);
  const activeWalletId = useApp((s) => s.activeWalletId);
  const wallets = useWallets();
  const [words, setWords] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useScreenGuard("pz-reveal");
  const confirm = useMutation({ mutationFn: (id: string) => walletsApi.update(id, { backupConfirmed: true }), onSuccess: () => qc.invalidateQueries() });

  // Hide the phrase the moment the app goes to the background (app switcher snapshot).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s !== "active" && setWords(null));
    return () => {
      sub.remove();
      setWords(null);
    };
  }, []);

  const reveal = async (id: string) => {
    setErr(null);
    try {
      setWords(await revealPhrase(id));
      haptic.warning();
    } catch (e) {
      setErr(e instanceof KeyringError ? e.message : "Couldn't open the secure store.");
    }
  };

  return (
    <Screen title="Recovery phrase">
      <Notice tone="warning" title="Never share your recovery phrase">
        Anyone with these words controls your funds. PAYZEN will never ask for them, and support can't recover them for you.
      </Notice>

      <View style={{ gap: space.sm, marginTop: space.xl }}>
        {(wallets.data ?? []).map((w) => (
          <Card key={w.id} style={{ gap: space.sm }}>
            <View style={styles.between}>
              <Txt v="body">{w.name}</Txt>
              <Pill label={w.backupConfirmed ? "Backed up (you confirmed)" : "Not backed up"} tone={w.backupConfirmed ? "accent" : "warning"} />
            </View>
            {mode === "live" && w.id === activeWalletId && keyringSupported ? (
              <View style={{ flexDirection: "row", gap: space.sm }}>
                <Button label="Show phrase" size="md" variant="secondary" icon={<KeyRound size={16} color={c.text} />} style={{ flex: 1 }} onPress={() => reveal(w.id)} />
                {!w.backupConfirmed ? <Button label="I've backed it up" size="md" style={{ flex: 1 }} onPress={() => confirm.mutate(w.id)} loading={confirm.isPending} /> : null}
              </View>
            ) : (
              <Txt v="caption" c="textTertiary">
                {mode !== "live" ? "Preview wallet: there is no real phrase." : "This wallet's keys aren't on this phone."}
              </Txt>
            )}
          </Card>
        ))}
      </View>

      {err ? (
        <View style={{ marginTop: space.md }}>
          <Notice tone="danger">{err}</Notice>
        </View>
      ) : null}

      {words ? (
        <Card style={{ marginTop: space.xl, gap: space.md }}>
          <View style={styles.between}>
            <Txt v="title3">Your 12 words</Txt>
            <Button label="Hide" size="sm" variant="secondary" block={false} icon={<EyeOff size={14} color={c.text} />} onPress={() => setWords(null)} />
          </View>
          <View style={styles.grid}>
            {words.map((wd, i) => (
              <View key={i} style={[styles.word, { backgroundColor: c.surfaceHigh }]}>
                <Txt v="caption" c="textTertiary" style={{ width: 18 }}>
                  {i + 1}
                </Txt>
                <Txt v="mono">{wd}</Txt>
              </View>
            ))}
          </View>
          <Txt v="caption" c="textTertiary">
            Write these down on paper in order. Don't screenshot or store them in notes or the cloud.
          </Txt>
        </Card>
      ) : null}

      <View style={{ marginTop: space.xxl, gap: space.md }}>
        <Txt v="micro" c="textTertiary">
          RECOVERY GUIDANCE
        </Txt>
        {[
          "Lost your phone? Install PAYZEN on a new one, sign in, and choose “I already have a wallet” to import your 12 words.",
          "Forgot your PAYZEN password? Reset it by email. Your wallet isn't affected: only your phrase controls funds.",
          "Lost your phrase but still have this phone? Move funds to a new wallet you've backed up, as soon as possible.",
        ].map((t) => (
          <View key={t} style={{ flexDirection: "row", gap: space.md }}>
            <ShieldAlert size={16} color={c.textSecondary} style={{ marginTop: 3 }} />
            <Txt v="small" c="textSecondary" style={{ flex: 1 }}>
              {t}
            </Txt>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, flexWrap: "wrap" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  word: { width: "31%", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 8, borderRadius: radius.sm },
});
