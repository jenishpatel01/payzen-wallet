import { useState } from "react";
import { Switch, View } from "react-native";
import Constants from "expo-constants";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiConfigured, API_URL } from "@/lib/api/client";
import { users } from "@/lib/api/endpoints";
import type { UserSettings } from "@/lib/api/types";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Card, Divider, ErrorState, Notice, Pill, Row, Screen, Skeleton, Txt } from "@/components/ui";
import { useNetworks } from "@/data/hooks";

type NotifKey = keyof UserSettings["notifications"];
const NOTIFS: { key: NotifKey; title: string; sub: string; locked?: boolean }[] = [
  { key: "transactions", title: "Transactions", sub: "Submitted, confirmed and failed" },
  { key: "payments", title: "Payments", sub: "Requests, incoming payments, schedules due" },
  { key: "security", title: "Security", sub: "Sign-ins, approvals and account changes", locked: true },
  { key: "market", title: "Price alerts", sub: "Big moves in assets you hold" },
];

/** Notification preferences (synced to the account), networks and About. */
export default function Settings() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const mode = useApp((s) => s.mode);
  const networks = useNetworks();
  const me = useQuery({ queryKey: ["live", "me"], queryFn: ({ signal }) => users.me({ signal }), enabled: mode === "live" });
  const [local, setLocal] = useState<Record<NotifKey, boolean>>({ transactions: true, payments: true, security: true, market: false, productNews: false });
  const save = useMutation({
    mutationFn: (n: Partial<UserSettings["notifications"]>) => users.updateSettings({ notifications: n as UserSettings["notifications"] }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["live", "me"] }),
  });
  const prefs = mode === "live" ? me.data?.settings?.notifications : local;

  return (
    <Screen title="Settings">
      <Txt v="micro" c="textTertiary" style={{ marginBottom: space.sm }}>
        NOTIFICATIONS
      </Txt>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {mode === "live" && me.isLoading ? (
          <View style={{ padding: space.lg, gap: 10 }}>
            <Skeleton />
            <Skeleton w="70%" />
          </View>
        ) : mode === "live" && me.error ? (
          <ErrorState error={me.error} onRetry={() => me.refetch()} compact />
        ) : (
          NOTIFS.map((n, i) => (
            <View key={n.key}>
              {i ? <Divider /> : null}
              <Row
                title={n.title}
                subtitle={n.locked ? `${n.sub} · always on` : n.sub}
                right={
                  <Switch
                    value={n.locked ? true : !!prefs?.[n.key]}
                    disabled={n.locked || save.isPending}
                    onValueChange={(v) => (mode === "live" ? save.mutate({ [n.key]: v }) : setLocal((s) => ({ ...s, [n.key]: v })))}
                    trackColor={{ true: c.accent, false: c.surfaceHigh }}
                    thumbColor="#fff"
                    accessibilityLabel={`${n.title} notifications`}
                  />
                }
              />
            </View>
          ))
        )}
      </Card>
      <Txt v="caption" c="textTertiary" style={{ marginTop: space.sm }}>
        In-app notifications are live. Push notifications need a device build with a push certificate (not set up yet). Previews never include full addresses or balances.
      </Txt>

      <Txt v="micro" c="textTertiary" style={{ marginTop: space.xl, marginBottom: space.sm }}>
        NETWORKS
      </Txt>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {(networks.data ?? []).map((n, i) => (
          <View key={n.id}>
            {i ? <Divider /> : null}
            <Row title={n.name} subtitle={n.isTestnet ? "Testnet" : undefined} right={<Pill label={n.transactable ? "Send & receive" : mode === "live" ? "Not available" : "Preview"} tone={n.transactable ? "accent" : "neutral"} />} />
          </View>
        ))}
      </Card>
      {mode === "live" ? (
        <View style={{ marginTop: space.sm }}>
          <Notice tone="info">Mainnet networks are disabled until PAYZEN completes its security audit. Testnets are for trying things out and have no real value.</Notice>
        </View>
      ) : null}

      <Txt v="micro" c="textTertiary" style={{ marginTop: space.xl, marginBottom: space.sm }}>
        ABOUT
      </Txt>
      <Card style={{ gap: space.sm }}>
        <Txt v="body">PAYZEN WALLET · v{Constants.expoConfig?.version ?? "0.1.0"}</Txt>
        <Txt v="small" c="textSecondary">
          Self-custody: your keys are generated and stored on this device in the iOS Keychain / Android Keystore. PAYZEN's servers only ever see public addresses and signed transactions.
        </Txt>
        <Txt v="caption" c="textTertiary">
          Server: {apiConfigured ? API_URL : "not configured"} · Coin logos from the open-source Trust Wallet assets repository, owned by their projects.
        </Txt>
      </Card>
    </Screen>
  );
}
