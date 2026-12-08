import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CreditCard, Star } from "@/components/icons";
import { fiat, price, sumMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/store/app";
import { useSend } from "@/store/session";
import { space, useTheme } from "@/theme";
import { Card, EmptyState, ErrorState, Notice, PressScale, Screen, SectionHeader, Skeleton, Txt } from "@/components/ui";
import { AssetIcon, Change, CoinChart, Money, PortfolioChart, QuickActionButton, QuickActions, TokenAmount, TransactionHistoryItem } from "@/components/wallet";
import { useActivity, useAssetHistory, useMarket, useOverview } from "@/data/hooks";
import type { Range } from "@/data/types";

export default function AssetDetail() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const { c } = useTheme();
  const overview = useOverview();
  const activity = useActivity();
  const { favorites, toggleFavorite, currency, privacy, mode } = useApp();
  const resetSend = useSend((s) => s.reset);
  const h = overview.data?.holdings.find((x) => x.key === key);
  const [range, setRange] = useState<Range>("1M");
  const history = useAssetHistory(h?.symbol ?? "", range, h?.price ? Number(h.price) : null);
  // Preview keeps its labelled sample figures; live shows the market, for listed coins only.
  const marketId = mode === "live" ? (h?.marketId ?? null) : null;
  const market = useMarket(!!marketId);
  const coin = market.data?.coins.find((x) => x.id === marketId);

  const txs = useMemo(() => (activity.data?.pages.flatMap((p) => p.items) ?? []).filter((t) => h && (t.symbol === h.symbol || t.toSymbol === h.symbol) && (t.networkId === h.networkId || t.networkName === h.networkName)), [activity.data, h]);
  const pendingIn = useMemo(() => sumMoney(txs.filter((t) => t.direction === "in" && t.status === "pending").map((t) => t.amount)), [txs]);
  const hasPending = Number(pendingIn) > 0;

  if (overview.error) return <Screen title="Asset"><ErrorState error={overview.error} onRetry={() => overview.refetch()} /></Screen>;
  if (!h)
    return (
      <Screen title="Asset">
        {overview.isLoading ? <Skeleton h={200} r={16} /> : <EmptyState title="Asset not found" body="It may have been hidden or removed from this wallet." />}
      </Screen>
    );

  const fav = favorites.includes(h.key);
  return (
    <Screen
      title={h.name}
      right={
        <PressScale
          onPress={() => {
            haptic.tap();
            toggleFavorite(h.key);
          }}
          hitSlop={10}
          accessibilityLabel={fav ? "Remove from favorites" : "Add to favorites"}
        >
          <Star size={22} color={fav ? c.warning : c.textSecondary} fill={fav ? c.warning : "transparent"} />
        </PressScale>
      }
    >
      <View style={styles.hero}>
        <AssetIcon symbol={h.symbol} networkId={h.networkId} size={52} />
        <Txt v="small" c="textSecondary">
          {h.symbol} · {h.networkName}
          {h.isTestnet ? " · Testnet" : ""}
        </Txt>
        <Txt v="balance" tabular>
          {coin ? price(coin.price, currency) : h.price ? fiat(h.price, currency, { dp: Number(h.price) < 1 ? 4 : 2 }) : "—"}
        </Txt>
        {coin || h.price ? <Change value={coin ? coin.change24hPct : h.change24h} withIcon /> : <Txt v="small" c="textTertiary">{h.unavailable ?? "No market price"}</Txt>}
        {coin && h.isTestnet ? <Txt v="caption" c="textTertiary">Market price of real {h.symbol}</Txt> : null}
      </View>

      <Card style={{ marginBottom: space.xl }}>
        {marketId ? (
          <CoinChart coinId={marketId} symbol={h.symbol} />
        ) : (
          <PortfolioChart series={history.data} range={range} onRange={setRange} positive={!h.change24h?.startsWith("-")} height={150} formatValue={(v) => fiat(v.toFixed(v < 1 ? 4 : 2), currency)} />
        )}
      </Card>

      <QuickActions>
        <QuickActionButton
          primary
          icon={<ArrowUpRight size={22} color={c.onAccent} />}
          label="Send"
          onPress={() => {
            resetSend({ holding: h });
            router.push("/send/recipient");
          }}
        />
        <QuickActionButton icon={<ArrowDownLeft size={22} color={c.text} />} label="Receive" onPress={() => router.push({ pathname: "/receive", params: { key: h.key } })} />
        <QuickActionButton icon={<ArrowLeftRight size={22} color={c.text} />} label="Swap" onPress={() => router.navigate({ pathname: "/(tabs)/swap", params: { from: h.key } })} />
        {marketId ? <QuickActionButton icon={<CreditCard size={22} color={c.text} />} label="Buy / Sell" onPress={() => router.push({ pathname: "/trade/[id]", params: { id: marketId } })} /> : null}
      </QuickActions>
      {marketId ? (
        <PressScale onPress={() => router.push({ pathname: "/coin/[id]", params: { id: marketId } })} style={{ alignSelf: "flex-start", paddingVertical: space.sm, marginBottom: space.md }} accessibilityLabel={`About ${h.name}: stats and information`}>
          <Txt v="small" c="accent">
            About {h.name}: stats and information
          </Txt>
        </PressScale>
      ) : null}

      <SectionHeader title="Your holdings" />
      <Card style={{ gap: space.md }}>
        <View style={styles.kv}>
          <Txt v="small" c="textSecondary">
            Available
          </Txt>
          <View style={{ alignItems: "flex-end" }}>
            <TokenAmount value={h.balance} symbol={h.symbol} v="body" />
            {h.value ? <Money value={h.value} v="small" c="textSecondary" /> : null}
          </View>
        </View>
        {hasPending ? (
          <View style={styles.kv}>
            <Txt v="small" c="textSecondary">
              Incoming, pending
            </Txt>
            <TokenAmount value={pendingIn} symbol={h.symbol} v="body" c="warning" />
          </View>
        ) : null}
        <Txt v="caption" c="textTertiary">
          {privacy ? "Values hidden (Privacy Mode)." : "Available is the confirmed on-chain balance. Pending transfers count once they confirm."}
        </Txt>
      </Card>
      {h.isTestnet ? (
        <View style={{ marginTop: space.md }}>
          <Notice tone="info">Testnet tokens are for testing and have no market value.</Notice>
        </View>
      ) : null}

      <View style={{ marginTop: space.xl }}>
        <SectionHeader title="History" />
        {txs.length ? txs.map((t) => <TransactionHistoryItem key={t.id} tx={t} onPress={() => router.push({ pathname: "/tx/[id]", params: { id: t.id } })} />) : <EmptyState title={`No ${h.symbol} transactions yet`} />}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: space.xs + 2, paddingVertical: space.lg },
  kv: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
});
