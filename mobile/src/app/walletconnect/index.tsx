import { useCallback, useState } from "react";
import { View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Link2Off, QrCode } from "lucide-react-native";
import { activeSessions, disconnect, pair, wcAvailable, type WcSession } from "@/lib/walletconnect/client";
import { chainLabel, isPairingUri } from "@/lib/walletconnect/policy";
import { forgetAppRecord } from "@/lib/walletconnect/records";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Button, Card, EmptyState, Field, Notice, Screen, Txt } from "@/components/ui";

/** WalletConnect: connect dApps by QR or link, see and end sessions. */
export default function WalletConnectHome() {
  const { c } = useTheme();
  const mode = useApp((s) => s.mode);
  const [sessions, setSessions] = useState<WcSession[]>([]);
  const [uri, setUri] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => setSessions(activeSessions()), []);
  useFocusEffect(refresh);

  const connect = async (value: string) => {
    setBusy("pair");
    setError(null);
    try {
      await pair(value);
      setUri("");
      // The connection request opens on its own once the app answers.
    } catch (e) {
      setError((e as Error).message || "Couldn't connect.");
    } finally {
      setBusy(null);
    }
  };
  const end = async (s: WcSession) => {
    setBusy(s.topic);
    await disconnect(s.topic).catch(() => undefined);
    await forgetAppRecord(s.topic);
    refresh();
    setBusy(null);
  };

  if (!wcAvailable)
    return (
      <Screen title="WalletConnect">
        <Notice tone="info" title="Not available in this build">
          WalletConnect needs a Reown project id (EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID) and the iOS or Android app. See docs/mobile-phase3.md.
        </Notice>
      </Screen>
    );

  return (
    <Screen title="WalletConnect">
      <Txt v="small" c="textSecondary" style={{ marginBottom: space.lg }}>
        Connect apps on test networks. Every signature or transaction they ask for is shown here first and needs your Face ID, fingerprint or passcode.
      </Txt>
      {mode !== "live" ? <Notice tone="info">Sign in to a PAYZEN account with a wallet on this phone to connect apps.</Notice> : null}
      <View style={{ gap: space.sm }}>
        <Button label="Scan QR code" icon={<QrCode size={18} color={c.onAccent} />} onPress={() => router.push("/scan")} disabled={mode !== "live"} />
        <Field label="Or paste a connection link" value={uri} onChangeText={setUri} placeholder="wc:…" autoCapitalize="none" autoCorrect={false} mono error={uri && !isPairingUri(uri) ? "That isn't a WalletConnect link." : error} />
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Button label="Paste" variant="secondary" style={{ flex: 1 }} onPress={async () => setUri((await Clipboard.getStringAsync()).trim())} />
          <Button label="Connect" style={{ flex: 1 }} onPress={() => connect(uri)} loading={busy === "pair"} disabled={!isPairingUri(uri) || mode !== "live"} />
        </View>
      </View>

      <Txt v="micro" c="textTertiary" style={{ marginTop: space.xl, marginBottom: space.sm }}>
        CONNECTED APPS ON THIS PHONE
      </Txt>
      {sessions.length === 0 ? (
        <EmptyState title="No connections" body="Apps you connect appear here. You can disconnect them any time." />
      ) : (
        <View style={{ gap: space.sm }}>
          {sessions.map((s) => (
            <Card key={s.topic} style={{ gap: 4 }}>
              <Txt v="body">{s.name}</Txt>
              <Txt v="caption" c="textSecondary" selectable>
                {s.url}
              </Txt>
              <Txt v="caption" c="textTertiary">
                {s.chains.map(chainLabel).join(", ")} · expires {new Date(s.expiry * 1000).toLocaleDateString()}
              </Txt>
              <Button label="Disconnect" variant="ghost" size="sm" icon={<Link2Off size={16} color={c.negative} />} onPress={() => end(s)} loading={busy === s.topic} />
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}
