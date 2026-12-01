import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, AtSign, CalendarClock, Lightbulb, QrCode } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { fiat, sumMoney } from "@/lib/format";
import { useApp } from "@/store/app";
import { useSend } from "@/store/session";
import { radius, space, useTheme } from "@/theme";
import { Card, EmptyState, ErrorState, ListSkeleton, PressScale, Screen, SectionHeader, Segmented, Txt } from "@/components/ui";
import { AssetListItem, PayzenHeader, PortfolioChart, QuickActionButton, QuickActions, SecurityStatusCard, TransactionHistoryItem, WalletBalanceCard } from "@/components/wallet";
import { useActivity, useHistory, useInsights, useOverview, usePayments, useSecurity, useWallets } from "@/data/hooks";
import { live } from "@/data/live";
import type { Range } from "@/data/types";

const ALLOC_COLORS = ["#00C987", "#7FD9B9", "#A6B0AC", "#5E8F80", "#3C4A46", "#D8DEDB"];

export default function Home() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const mode = useApp((s) => s.mode);
  const currency = useApp((s) => s.currency);
  const privacy = useApp((s) => s.privacy);
  const favorites = useApp((s) => s.favorites);
  const resetSend = useSend((s) => s.reset);
  const overview = useOverview();
  const wallets = useWallets();
  const activity = useActivity();
  const security = useSecurity();
  const insights = useInsights();
  const payments = usePayments();
  const [range, setRange] = useState<Range>("1W");
  const [tab, setTab] = useState<"tokens" | "activity">("tokens");
  const history = useHistory(range, overview.data?.total ? Number(overview.data.total) : null);
  const [refreshing, setRefreshing] = useState(false);

  const holdings = useMemo(() => {
    const list = [...(overview.data?.holdings ?? [])];
    // Highest value first; unpriced (e.g. testnet) after priced, by balance presence.
    return list.sort((a, b) => Number(b.value ?? -1) - Number(a.value ?? -1));
  }, [overview.data]);
  const allocation = useMemo(() => {
    const total = overview.data?.total ? Number(overview.data.total) : 0;
    if (!total) return [];
    const by = new Map<string, string[]>();
    for (const h of holdings) if (h.value) by.set(h.symbol, [...(by.get(h.symbol) ?? []), h.value]);
    return [...by.entries()].map(([symbol, vals]) => ({ symbol, value: sumMoney(vals) })).sort((a, b) => Number(b.value) - Number(a.value)).slice(0, 6).map((x) => ({ ...x, pct: (Number(x.value) / total) * 100 }));
  }, [holdings, overview.data]);
  const recent = (activity.data?.pages.flatMap((p) => p.items) ?? []).slice(0, 5);
  const dueApprovals = (payments.recurring.data ?? []).reduce((n, r) => n + r.awaitingApproval, 0);
  const positive = !overview.data?.change24hValue?.startsWith("-");

  const refresh = async () => {
    setRefreshing(true);
    try {
      if (mode === "live" && wallets.data?.length) await live.refreshBalances(wallets.data.map((w) => w.id));
      await qc.invalidateQueries();
    } finally {
      setRefreshing(false);
    }
  };

  const startSend = () => {
    resetSend();
    router.push("/send");
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <PayzenHeader />
      <Screen nav="none" tabRoot refreshing={refreshing} onRefresh={refresh} contentStyle={{ paddingTop: 0 }}>
        {overview.error ? (
          <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
        ) : (
          <>
            <WalletBalanceCard data={overview.data} loading={overview.isLoading} />
            <QuickActions>
              <QuickActionButton primary icon={<ArrowUpRight size={22} color={c.onAccent} />} label="Send" onPress={startSend} />
              <QuickActionButton icon={<ArrowDownLeft size={22} color={c.text} />} label="Receive" onPress={() => router.push("/receive")} />
              <QuickActionButton icon={<ArrowLeftRight size={22} color={c.text} />} label="Swap" onPress={() => router.navigate("/(tabs)/swap")} />
              <QuickActionButton icon={<AtSign size={22} color={c.text} />} label="Pay" onPress={() => router.push("/payments")} />
            </QuickActions>

            {overview.data?.total ? (
              <Card style={{ marginBottom: space.xl }}>
                <PortfolioChart series={history.data} range={range} onRange={setRange} positive={positive} height={120} formatValue={(v) => fiat(v.toFixed(2), currency, { privacy })} />
              </Card>
            ) : null}

            <View style={{ marginBottom: space.md }}>
              <Segmented
                variant="underline"
                value={tab}
                onChange={setTab}
                label="Home lists"
                options={[
                  { value: "tokens", label: "Tokens" },
                  { value: "activity", label: "Activity" },
                ]}
              />
            </View>

            {tab === "tokens" ? (
              overview.isLoading ? (
                <ListSkeleton rows={5} />
              ) : holdings.length ? (
                <View>
                  {holdings.slice(0, 6).map((h) => (
                    <AssetListItem key={h.key} h={h} favorite={favorites.includes(h.key)} onPress={() => router.push({ pathname: "/asset/[key]", params: { key: h.key } })} />
                  ))}
                  {holdings.length > 6 ? (
                    <PressScale onPress={() => router.navigate("/(tabs)/assets")} style={styles.more} accessibilityLabel="See all assets">
                      <Txt v="small" c="accent">
                        See all {holdings.length} assets
                      </Txt>
                    </PressScale>
                  ) : null}
                </View>
              ) : (
                <EmptyState title="No assets yet" body="Receive crypto to this wallet to see it here." action={{ label: "Receive", onPress: () => router.push("/receive") }} />
              )
            ) : activity.isLoading ? (
              <ListSkeleton rows={4} />
            ) : recent.length ? (
              <View>
                {recent.map((t) => (
                  <TransactionHistoryItem key={t.id} tx={t} onPress={() => router.push({ pathname: "/tx/[id]", params: { id: t.id } })} />
                ))}
                <PressScale onPress={() => router.navigate("/(tabs)/activity")} style={styles.more} accessibilityLabel="See all activity">
                  <Txt v="small" c="accent">
                    See all activity
                  </Txt>
                </PressScale>
              </View>
            ) : (
              <EmptyState title="No transactions yet" body="Transfers you send or receive will show up here." />
            )}

            {allocation.length ? (
              <View style={{ marginTop: space.xl }}>
                <SectionHeader title="Allocation" action="Details" onAction={() => router.navigate("/(tabs)/assets")} />
                <Card>
                  <View style={[styles.allocBar, { backgroundColor: c.surfaceHigh }]}>
                    {allocation.map((a, i) => (
                      <View key={a.symbol} style={{ flex: a.pct, backgroundColor: ALLOC_COLORS[i % ALLOC_COLORS.length] }} />
                    ))}
                  </View>
                  <View style={styles.legend}>
                    {allocation.map((a, i) => (
                      <View key={a.symbol} style={styles.legendItem}>
                        <View style={[styles.swatch, { backgroundColor: ALLOC_COLORS[i % ALLOC_COLORS.length] }]} />
                        <Txt v="small">{a.symbol}</Txt>
                        <Txt v="small" c="textSecondary" tabular>
                          {a.pct < 1 ? "<1" : a.pct.toFixed(0)}%
                        </Txt>
                      </View>
                    ))}
                  </View>
                </Card>
              </View>
            ) : null}

            {(insights.data?.length ?? 0) > 0 ? (
              <View style={{ marginTop: space.xl }}>
                <SectionHeader title="Insights" />
                <View style={{ gap: space.sm }}>
                  {insights.data!.map((i) => (
                    <Card key={i.id} style={{ flexDirection: "row", gap: space.md }}>
                      <Lightbulb size={18} color={i.tone === "warning" ? c.warning : i.tone === "positive" ? c.accent : c.textSecondary} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Txt v="body">{i.title}</Txt>
                        <Txt v="small" c="textSecondary">
                          {i.body}
                        </Txt>
                      </View>
                    </Card>
                  ))}
                </View>
              </View>
            ) : null}

            {security.data ? (
              <View style={{ marginTop: space.xl }}>
                <SectionHeader title="Wallet health" />
                <SecurityStatusCard checklist={security.data.checklist} onPress={() => router.push("/security")} />
              </View>
            ) : null}

            <View style={{ marginTop: space.xl }}>
              <SectionHeader title="Payments" action="Open" onAction={() => router.push("/payments")} />
              <View style={styles.shortcuts}>
                <Shortcut icon={<QrCode size={18} color={c.accent} />} title="Request" sub="Share a QR or link" onPress={() => router.push("/receive?tab=request")} />
                <Shortcut icon={<CalendarClock size={18} color={dueApprovals ? c.warning : c.accent} />} title="Scheduled" sub={dueApprovals ? `${dueApprovals} waiting for you` : "Recurring payments"} onPress={() => router.push("/payments?tab=recurring")} />
              </View>
            </View>
          </>
        )}
      </Screen>
    </View>
  );
}

function Shortcut({ icon, title, sub, onPress }: { icon: React.ReactNode; title: string; sub: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressScale onPress={onPress} hapticOnPress="tap" accessibilityLabel={`${title}: ${sub}`} style={[styles.shortcut, { backgroundColor: c.surface, borderColor: c.border }]}>
      {icon}
      <Txt v="body">{title}</Txt>
      <Txt v="caption" c="textSecondary" numberOfLines={1}>
        {sub}
      </Txt>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  more: { alignItems: "center", paddingVertical: space.md, minHeight: 44, justifyContent: "center" },
  allocBar: { flexDirection: "row", height: 10, borderRadius: 5, overflow: "hidden", gap: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: space.md, marginTop: space.md },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  shortcuts: { flexDirection: "row", gap: space.md },
  shortcut: { flex: 1, padding: space.lg, gap: 6, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
