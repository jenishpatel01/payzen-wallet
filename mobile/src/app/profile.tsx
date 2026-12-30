import { useEffect, useState } from "react";
import { Alert, Linking, Platform, StyleSheet, Switch, View } from "react-native";
import { router } from "expo-router";
import Constants from "expo-constants";
import { useQueryClient } from "@tanstack/react-query";
import { AtSign, Bell, BriefcaseBusiness, Cable, Eye, Fingerprint, HelpCircle, IdCard, Info, LogOut, Palette, ShieldCheck, ShieldHalf, SlidersHorizontal, Sparkles, Vibrate, Wallet } from "@/components/icons";
import { auth } from "@/lib/api/endpoints";
import { unregisterPush } from "@/lib/push";
import { biometricLabel, biometricSupport, confirmWithDevice, type BiometricSupport } from "@/lib/wallet/biometrics";
import { useApp, type Appearance } from "@/store/app";
import { FIAT_CATALOGUE } from "@/lib/currencies";
import { usePractice } from "@/store/practice";
import { useSession } from "@/store/session";
import { radius, space, useTheme } from "@/theme";
import { Card, Divider, PressScale, Row, Screen, Sheet, Txt } from "@/components/ui";
import { useProfile } from "@/data/hooks";
import { Avatar } from "@/components/Avatar";
import { AvatarSheet } from "@/components/AvatarSheet";
import { resetLiveCache } from "@/data/live";

const CURRENCIES = FIAT_CATALOGUE;
const APPEARANCE: { value: Appearance; label: string }[] = [
  { value: "dark", label: "Dark (default)" },
  { value: "system", label: "Match system" },
  { value: "light", label: "Light" },
];

function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const { c } = useTheme();
  return <Switch value={value} onValueChange={onChange} trackColor={{ true: c.accent, false: c.surfaceHigh }} thumbColor="#fff" accessibilityLabel={label} />;
}

export default function Profile() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const app = useApp();
  const session = useSession();
  const profile = useProfile();
  const [sheet, setSheet] = useState<"currency" | "appearance" | "avatar" | null>(null);
  const [bio, setBio] = useState<BiometricSupport | null>(null);
  useEffect(() => {
    biometricSupport().then(setBio).catch(() => undefined);
  }, []);

  const p = profile.data;
  const icon = (I: typeof Wallet, color = c.textSecondary) => <I size={20} color={color} />;

  const toggleBiometricLock = async (v: boolean) => {
    if (v) {
      const r = await confirmWithDevice("Turn on biometric lock");
      if (!r.ok) return;
    }
    app.set({ biometricLock: v });
  };

  const signOut = () => {
    const preview = app.mode === "preview";
    const go = async () => {
      if (!preview) {
        await unregisterPush();
        await auth.logout().catch(() => undefined);
      }
      session.setSignedOut();
      resetLiveCache();
      usePractice.getState().clear();
      qc.clear();
      app.reset();
      router.replace("/welcome");
    };
    if (Platform.OS === "web") return void go();
    Alert.alert(
      preview ? "Leave preview?" : "Sign out?",
      preview ? "You'll go back to the welcome screen." : "Your wallet keys stay on this phone. You'll need your PAYZEN password to sign back in.",
      [
        { text: "Cancel", style: "cancel" },
        { text: preview ? "Leave" : "Sign out", style: "destructive", onPress: () => void go() },
      ],
    );
  };

  return (
    <Screen title="Profile">
      <Card style={styles.idCard}>
        <PressScale
          onPress={() => setSheet("avatar")}
          disabled={app.mode !== "live"}
          accessibilityRole="button"
          accessibilityLabel="Change profile picture"
          accessibilityState={{ disabled: app.mode !== "live" }}
        >
          <Avatar name={p?.displayName ?? "PAYZEN"} url={p?.avatarUrl} preset={p?.avatarPreset} size={56} />
        </PressScale>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="title3">{p?.displayName ?? "—"}</Txt>
          <Txt v="small" c="textSecondary">
            {p?.username ? `@${p.username}` : "No @username yet"}
          </Txt>
          {p?.email ? (
            <Txt v="caption" c="textTertiary">
              {p.email}
            </Txt>
          ) : app.mode === "preview" ? (
            <Txt v="caption" c="warning">
              Preview profile (sample)
            </Txt>
          ) : null}
        </View>
      </Card>

      <Group title="Wallet">
        <Row title="Wallets" subtitle="Add, import or watch" left={icon(Wallet)} onPress={() => router.push("/wallets")} />
        <Divider inset={48} />
        <Row title="My Portfolio" subtitle="Track holdings and cash by hand" left={icon(BriefcaseBusiness)} onPress={() => router.push("/my-portfolio")} />
        <Divider inset={48} />
        <Row title="Payment Center" subtitle="@username, requests, links, schedules" left={icon(AtSign)} onPress={() => router.push("/payments")} />
        <Divider inset={48} />
        <Row title="Transaction Copilot" subtitle="Check a transaction before you sign" left={icon(Sparkles)} onPress={() => router.push("/copilot")} />
        <Divider inset={48} />
        <Row title="PAYZEN AI" subtitle="Ask about crypto and your account" left={icon(Info)} onPress={() => router.push("/assistant")} />
      </Group>

      <Group title="Security & privacy">
        {app.mode === "live" && (
          <>
            <Row title="Account details" subtitle="Name, @username, email, phone, password" left={icon(IdCard)} onPress={() => router.push("/account/details")} />
            <Divider inset={48} />
          </>
        )}
        <Row title="Security Center" subtitle="Approvals, devices, apps, backup" left={icon(ShieldCheck)} onPress={() => router.push("/security")} />
        <Divider inset={48} />
        <Row title="WalletConnect" subtitle="Connect apps on test networks" left={icon(Cable)} onPress={() => router.push("/walletconnect")} />
        <Divider inset={48} />
        <Row
          title={`${bio ? biometricLabel(bio) : "Biometric"} lock`}
          subtitle={app.mode !== "live" ? "Available with a wallet on this phone" : bio && !bio.enrolled ? "Set up biometrics in your phone's settings" : "Ask on open and after 1 minute away"}
          left={icon(Fingerprint)}
          right={<Toggle value={app.biometricLock} onChange={toggleBiometricLock} label="Biometric lock" />}
        />
        <Divider inset={48} />
        <Row title="Privacy Mode" subtitle="Hide balances and amounts" left={icon(Eye)} right={<Toggle value={app.privacy} onChange={() => app.togglePrivacy()} label="Privacy Mode" />} />
        <Divider inset={48} />
        <Row title="Safe Mode" subtitle="Extra confirmation when Copilot flags a risk" left={icon(ShieldHalf)} right={<Toggle value={app.safeMode} onChange={(v) => app.set({ safeMode: v })} label="Safe Mode" />} />
      </Group>

      <Group title="Preferences">
        <Row title="Currency" value={app.currency} left={icon(SlidersHorizontal)} onPress={() => setSheet("currency")} />
        <Divider inset={48} />
        <Row title="Appearance" value={APPEARANCE.find((a) => a.value === app.appearance)?.label.replace(" (default)", "")} left={icon(Palette)} onPress={() => setSheet("appearance")} />
        <Divider inset={48} />
        <Row title="Notifications & networks" left={icon(Bell)} onPress={() => router.push("/settings")} />
        <Divider inset={48} />
        <Row title="Haptics" left={icon(Vibrate)} right={<Toggle value={app.haptics} onChange={(v) => app.set({ haptics: v })} label="Haptics" />} />
      </Group>

      <Group title="Support">
        <Row title="Help & support" left={icon(HelpCircle)} onPress={() => Linking.openURL("https://payzen.app/support")} />
        <Divider inset={48} />
        <Row title="About PAYZEN" value={`v${Constants.expoConfig?.version ?? "0.1.0"}`} left={icon(Info)} onPress={() => router.push("/settings?section=about")} />
      </Group>

      <PressScale onPress={signOut} style={[styles.signOut, { backgroundColor: c.negativeSoft }]} accessibilityLabel={app.mode === "preview" ? "Leave preview" : "Sign out"}>
        <LogOut size={18} color={c.negative} />
        <Txt v="body" c="negative">
          {app.mode === "preview" ? "Leave preview" : "Sign out"}
        </Txt>
      </PressScale>

      {app.mode === "live" && <AvatarSheet visible={sheet === "avatar"} onClose={() => setSheet(null)} profile={p} />}

      <Sheet visible={sheet === "currency"} onClose={() => setSheet(null)} title="Display currency">
        {CURRENCIES.map(({ code: cur, name }) => (
          <Row
            key={cur}
            title={`${cur} · ${name}`}
            right={app.currency === cur ? <Txt c="accent">✓</Txt> : undefined}
            onPress={() => {
              app.setCurrency(cur);
              setSheet(null);
            }}
            chevron={false}
          />
        ))}
      </Sheet>
      <Sheet visible={sheet === "appearance"} onClose={() => setSheet(null)} title="Appearance" subtitle="PAYZEN is designed dark-first.">
        {APPEARANCE.map((a) => (
          <Row
            key={a.value}
            title={a.label}
            right={app.appearance === a.value ? <Txt c="accent">✓</Txt> : undefined}
            onPress={() => {
              app.setAppearance(a.value);
              setSheet(null);
            }}
            chevron={false}
          />
        ))}
      </Sheet>
    </Screen>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: space.xl, gap: space.sm }}>
      <Txt v="micro" c="textTertiary">
        {title.toUpperCase()}
      </Txt>
      <Card padded={false} style={{ paddingHorizontal: space.lg }}>
        {children}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  idCard: { flexDirection: "row", alignItems: "center", gap: space.md },
  signOut: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 52, borderRadius: radius.lg, marginTop: space.xxl },
});
