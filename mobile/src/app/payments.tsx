import { useState } from "react";
import { Alert, Platform, Share, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AtSign, CalendarClock, Link2, QrCode, Users } from "lucide-react-native";
import { errorMessage } from "@/lib/api/client";
import { payments, users } from "@/lib/api/endpoints";
import { shortAddress, timeAgo, token } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/store/app";
import { useSend } from "@/store/session";
import { radius, space, useTheme } from "@/theme";
import { Button, Card, EmptyState, ErrorState, Field, ListSkeleton, Notice, Pill, PressScale, Screen, Segmented, Sheet, Txt } from "@/components/ui";
import { QRDisplay } from "@/components/wallet";
import { useContacts, useOverview, usePayments, useProfile } from "@/data/hooks";

type Tab = "requests" | "links" | "recurring" | "contacts";

export default function PaymentCenter() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ tab?: Tab }>();
  const mode = useApp((s) => s.mode);
  const profile = useProfile();
  const contacts = useContacts();
  const overview = useOverview();
  const { requests, links, recurring } = usePayments();
  const resetSend = useSend((s) => s.reset);
  const [tab, setTab] = useState<Tab>(params.tab ?? "requests");
  const [qr, setQr] = useState(false);
  const [claim, setClaim] = useState(false);
  const [username, setUsername] = useState("");
  const username$ = profile.data?.username;
  const identityUri = username$ ? `payzen://pay/@${username$}` : null;

  const claimMut = useMutation({
    mutationFn: () => users.claimUsername(username.replace(/^@/, "").toLowerCase()),
    onSuccess: () => {
      haptic.success();
      setClaim(false);
      void qc.invalidateQueries({ queryKey: ["live", "profile"] });
    },
  });
  const decline = useMutation({ mutationFn: (id: string) => payments.decline(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["live", "requests"] }) });
  const cancelRec = useMutation({ mutationFn: (id: string) => payments.cancelRecurring(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["live", "recurring"] }) });

  const payContact = (to: string, label: string) => {
    resetSend({ to, toLabel: label });
    router.push("/send");
  };
  const confirmCancel = (id: string, label: string) => {
    const run = () => cancelRec.mutate(id);
    if (Platform.OS === "web") return run();
    Alert.alert("Cancel schedule?", `"${label}" won't remind you again. Past payments are unaffected.`, [{ text: "Keep" }, { text: "Cancel schedule", style: "destructive", onPress: run }]);
  };

  return (
    <Screen title="Payment Center">
      <Card style={styles.identity}>
        <View style={[styles.idIcon, { backgroundColor: c.accentSoft }]}>
          <AtSign size={22} color={c.accent} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="small" c="textSecondary">
            Your payment identity
          </Txt>
          <Txt v="title2">{username$ ? `@${username$}` : "Not claimed yet"}</Txt>
          <Txt v="caption" c="textTertiary">
            People pay a name, not a 42-character address.
          </Txt>
        </View>
        {username$ ? (
          <PressScale onPress={() => setQr(true)} style={[styles.qrBtn, { backgroundColor: c.surfaceHigh }]} accessibilityLabel="Show payment QR">
            <QrCode size={20} color={c.text} />
          </PressScale>
        ) : (
          <Button label="Claim" size="sm" block={false} onPress={() => setClaim(true)} disabled={mode !== "live"} />
        )}
      </Card>

      <View style={{ marginTop: space.xl, marginBottom: space.md }}>
        <Segmented
          value={tab}
          onChange={setTab}
          label="Payment sections"
          options={[
            { value: "requests", label: "Requests" },
            { value: "links", label: "Links" },
            { value: "recurring", label: "Scheduled" },
            { value: "contacts", label: "Contacts" },
          ]}
        />
      </View>

      {tab === "requests" ? (
        requests.error ? (
          <ErrorState error={requests.error} onRetry={() => requests.refetch()} />
        ) : requests.isLoading ? (
          <ListSkeleton rows={3} />
        ) : requests.data?.length ? (
          <View style={{ gap: space.sm }}>
            <Button label="Request a payment" variant="secondary" size="md" onPress={() => router.push("/receive?tab=request")} />
            {requests.data.map((r) => (
              <Card key={r.id} style={{ gap: space.sm }}>
                <View style={styles.between}>
                  <Txt v="body">{r.direction === "incoming" ? `${r.counterparty} requests` : `You requested from ${r.counterparty}`}</Txt>
                  <Pill label={r.status} tone={r.status === "paid" ? "accent" : r.status === "open" ? "warning" : "neutral"} />
                </View>
                <Txt v="title3" tabular>
                  {token(r.amount, r.symbol)}
                  <Txt v="small" c="textSecondary">
                    {" "}
                    · {r.networkName}
                  </Txt>
                </Txt>
                <Txt v="caption" c="textTertiary">
                  {r.note ? `“${r.note}” · ` : ""}
                  {r.reference} · {timeAgo(r.createdAt)}
                </Txt>
                {r.direction === "incoming" && r.status === "open" ? (
                  <View style={{ flexDirection: "row", gap: space.sm }}>
                    <Button label="Pay" size="md" style={{ flex: 1 }} onPress={() => payContact(r.counterparty.startsWith("@") ? r.counterparty : "", r.counterparty)} />
                    <Button label="Decline" size="md" variant="secondary" style={{ flex: 1 }} onPress={() => decline.mutate(r.id)} disabled={mode !== "live"} />
                  </View>
                ) : null}
              </Card>
            ))}
            <Txt v="caption" c="textTertiary">
              A request is never proof of payment. It's marked paid only when a matching transaction confirms on-chain.
            </Txt>
          </View>
        ) : (
          <EmptyState icon={<QrCode size={22} color={c.textSecondary} />} title="No requests" body="Ask someone to pay you with a QR or a link." action={{ label: "Request a payment", onPress: () => router.push("/receive?tab=request") }} />
        )
      ) : null}

      {tab === "links" ? (
        links.isLoading ? (
          <ListSkeleton rows={2} />
        ) : links.data?.length ? (
          <View style={{ gap: space.sm }}>
            {links.data.map((l) => (
              <Card key={l.id} style={{ gap: space.sm }}>
                <View style={styles.between}>
                  <Txt v="body">{l.label}</Txt>
                  <Pill label={l.active ? "Active" : "Off"} tone={l.active ? "accent" : "neutral"} />
                </View>
                <Txt v="small" c="textSecondary">
                  {l.amount ? token(l.amount, l.symbol) : `Any amount of ${l.symbol}`} · {l.views} views
                </Txt>
                <View style={{ flexDirection: "row", gap: space.sm }}>
                  <Button label="Copy link" size="md" variant="secondary" style={{ flex: 1 }} onPress={async () => (await Clipboard.setStringAsync(l.url), haptic.success())} />
                  <Button label="Share" size="md" variant="secondary" style={{ flex: 1 }} onPress={() => Share.share({ message: `${l.label}: ${l.url}` })} />
                </View>
              </Card>
            ))}
          </View>
        ) : (
          <EmptyState icon={<Link2 size={22} color={c.textSecondary} />} title="No payment links" body="Links you create on PAYZEN appear here." />
        )
      ) : null}

      {tab === "recurring" ? (
        recurring.isLoading ? (
          <ListSkeleton rows={2} />
        ) : recurring.data?.length ? (
          <View style={{ gap: space.sm }}>
            <Notice tone="info">Scheduled payments never send on their own. When one is due, PAYZEN reminds you and you review and sign it like any transfer.</Notice>
            {recurring.data.map((r) => (
              <Card key={r.id} style={{ gap: space.sm }}>
                <View style={styles.between}>
                  <Txt v="body">{r.label}</Txt>
                  <Pill label={r.awaitingApproval ? "Needs approval" : r.active ? r.frequency : "Paused"} tone={r.awaitingApproval ? "warning" : "neutral"} />
                </View>
                <Txt v="small" c="textSecondary">
                  {token(r.amount, r.symbol)} to {r.recipient.startsWith("0x") ? shortAddress(r.recipient) : r.recipient} · {r.networkName}
                </Txt>
                <Txt v="caption" c="textTertiary">
                  Next: {new Date(r.nextRunAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · Authorisation: manual approval each time
                </Txt>
                <View style={{ flexDirection: "row", gap: space.sm }}>
                  {r.awaitingApproval ? (
                    <Button
                      label="Review & sign"
                      size="md"
                      style={{ flex: 1 }}
                      onPress={() => {
                        const h = overview.data?.holdings.find((x) => x.symbol === r.symbol && x.networkName === r.networkName) ?? null;
                        resetSend({ holding: h, to: r.recipient, toLabel: r.label, amount: r.amount });
                        router.push(h ? "/send/review" : "/send");
                      }}
                    />
                  ) : null}
                  <Button label="Cancel" size="md" variant="danger" style={{ flex: 1 }} onPress={() => confirmCancel(r.id, r.label)} disabled={mode !== "live"} />
                </View>
              </Card>
            ))}
          </View>
        ) : (
          <EmptyState icon={<CalendarClock size={22} color={c.textSecondary} />} title="No scheduled payments" body="Rent, subscriptions or allowances: PAYZEN reminds you, you approve." />
        )
      ) : null}

      {tab === "contacts" ? (
        contacts.isLoading ? (
          <ListSkeleton rows={4} />
        ) : contacts.data?.length ? (
          contacts.data.map((ct) => (
            <PressScale key={ct.id} onPress={() => payContact(ct.username ? `@${ct.username}` : ct.address, ct.name)} hapticOnPress="tap" accessibilityLabel={`Pay ${ct.name}`} style={styles.contact}>
              <View style={[styles.avatar, { backgroundColor: c.surfaceHigh }]}>
                <Txt v="small" weight="Manrope_700Bold">
                  {ct.name.split(" ").map((p) => p[0]).join("").slice(0, 2)}
                </Txt>
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="body">{ct.name}</Txt>
                <Txt v="small" c="textSecondary">
                  {ct.username ? `@${ct.username}` : shortAddress(ct.address)}
                  {ct.lastPaidAt ? ` · paid ${timeAgo(ct.lastPaidAt)}` : ""}
                </Txt>
              </View>
              <Txt v="small" c="accent">
                Pay
              </Txt>
            </PressScale>
          ))
        ) : (
          <EmptyState icon={<Users size={22} color={c.textSecondary} />} title="No contacts yet" body="People you pay appear here." />
        )
      ) : null}

      <Sheet visible={qr} onClose={() => setQr(false)} title={`@${username$ ?? ""}`} subtitle="Scan to pay me on PAYZEN">
        <View style={{ alignItems: "center", gap: space.lg, paddingBottom: space.md }}>{identityUri ? <QRDisplay value={identityUri} /> : null}</View>
        <Button label="Share" variant="secondary" onPress={() => Share.share({ message: `Pay me on PAYZEN: @${username$}` })} />
      </Sheet>
      <Sheet visible={claim} onClose={() => setClaim(false)} title="Claim your @username" subtitle="3–20 characters: letters, numbers and _">
        <Field value={username} onChangeText={setUsername} placeholder="@yourname" autoCapitalize="none" autoCorrect={false} error={claimMut.error ? errorMessage(claimMut.error) : null} />
        <Button label="Claim" onPress={() => claimMut.mutate()} loading={claimMut.isPending} disabled={!/^@?[a-zA-Z0-9_]{3,20}$/.test(username)} style={{ marginTop: space.lg }} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: "row", alignItems: "center", gap: space.md },
  idIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  qrBtn: { width: 44, height: 44, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  contact: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, minHeight: 60 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
