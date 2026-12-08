import { useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ExternalLink } from "@/components/icons";
import { useCoinProfile, useMarket, useOverview } from "@/data/hooks";
import { compactFiat, fiat, price, token } from "@/lib/format";
import { isPositive, valueOf } from "@/lib/practice";
import { useApp } from "@/store/app";
import { usePractice } from "@/store/practice";
import { space, useTheme } from "@/theme";
import { Button, Card, EmptyState, ErrorState, PressScale, Screen, SectionHeader, Skeleton, Txt } from "@/components/ui";
import { AssetIcon, AssetListItem, Change, CoinChart } from "@/components/wallet";

/** One listed coin: live price, history, what you hold, figures, background, and practice buy/sell. */
export default function Coin() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const currency = useApp((s) => s.currency);
  const market = useMarket(true);
  const profile = useCoinProfile(id);
  const overview = useOverview();
  const practice = usePractice((s) => s.balances[id] ?? "0");
  const [more, setMore] = useState(false);
  const coin = market.data?.coins.find((x) => x.id === id);

  if (!coin)
    return (
      <Screen title="Coin">
        {market.error && !market.data ? (
          <ErrorState error={market.error} onRetry={() => market.refetch()} />
        ) : market.isLoading ? (
          <Skeleton h={260} r={16} />
        ) : (
          <EmptyState title="No market data" body="Prices for this coin aren't available right now." />
        )}
      </Screen>
    );

  const info = profile.data?.available ? profile.data : null;
  const held = (overview.data?.holdings ?? []).filter((h) => h.marketId === coin.id);
  const supply = (v: string | null | undefined) => (v ? token(v, coin.symbol, { maxDp: 0 }) : "—");
  const trade = (side: "buy" | "sell") => router.push({ pathname: "/trade/[id]", params: { id: coin.id, side } });

  return (
    <Screen
      title={coin.name}
      refreshing={market.isRefetching}
      onRefresh={() => market.refetch()}
      footer={
        <View style={styles.actions}>
          <Button label="Buy" onPress={() => trade("buy")} style={{ flex: 1 }} />
          <Button label="Sell" variant="secondary" onPress={() => trade("sell")} style={{ flex: 1 }} />
        </View>
      }
    >
      <View style={styles.hero}>
        <AssetIcon symbol={coin.symbol} uri={coin.image} size={52} showNetwork={false} />
        <Txt v="small" c="textSecondary">
          {coin.symbol}
          {coin.marketCapRank ? ` · Rank #${coin.marketCapRank}` : ""}
        </Txt>
        <Txt v="balance" tabular>
          {price(coin.price, currency)}
        </Txt>
        <View style={styles.line}>
          <Change value={coin.change24hPct} withIcon />
          <Txt v="caption" c="textTertiary">
            24h
          </Txt>
        </View>
      </View>

      <Card style={{ marginBottom: space.xl }}>
        <CoinChart coinId={coin.id} symbol={coin.symbol} />
      </Card>

      <SectionHeader title="In your wallet" />
      {held.length ? (
        held.map((h) => <AssetListItem key={h.key} h={h} onPress={() => router.push({ pathname: "/asset/[key]", params: { key: h.key } })} />)
      ) : (
        <Txt v="small" c="textSecondary">
          {coin.id === "bitcoin" ? "PAYZEN wallets can't hold Bitcoin yet." : `Your wallet doesn't hold ${coin.symbol}.`}
        </Txt>
      )}

      {isPositive(practice) ? (
        <Card style={{ marginTop: space.lg, gap: space.xs }}>
          <Txt v="small" c="warning">
            Practice balance (not real)
          </Txt>
          <Txt v="title3" tabular>
            {token(practice, coin.symbol)}
          </Txt>
          {coin.price ? (
            <Txt v="small" c="textSecondary" tabular>
              {fiat(valueOf(practice, coin.price), currency)} at today's price
            </Txt>
          ) : null}
        </Card>
      ) : null}

      <View style={{ marginTop: space.xl }}>
        <SectionHeader title="Market stats" />
        <Card style={{ gap: space.md }}>
          <Stat label="Market cap" value={compactFiat(coin.marketCap, currency)} />
          <Stat label="24h volume" value={compactFiat(coin.volume24h, currency)} />
          <Stat label="24h high" value={price(coin.high24h, currency)} />
          <Stat label="24h low" value={price(coin.low24h, currency)} />
          <Stat label="All-time high" value={price(info?.allTimeHigh, currency)} />
          <Stat label="All-time low" value={price(info?.allTimeLow, currency)} />
          <Stat label="Circulating supply" value={supply(info?.circulatingSupply)} />
          <Stat label="Total supply" value={supply(info?.totalSupply)} />
          <Stat label="Max supply" value={supply(info?.maxSupply)} />
        </Card>
      </View>

      <View style={{ marginTop: space.xl }}>
        <SectionHeader title={`About ${coin.name}`} />
        {profile.isLoading ? (
          <Skeleton h={90} r={12} />
        ) : info?.description ? (
          <>
            <Txt v="small" c="textSecondary" numberOfLines={more ? undefined : 5}>
              {info.description}
            </Txt>
            <PressScale onPress={() => setMore((v) => !v)} style={styles.link} accessibilityLabel={more ? "Show less" : "Read more"}>
              <Txt v="small" c="accent">
                {more ? "Show less" : "Read more"}
              </Txt>
            </PressScale>
          </>
        ) : (
          <Txt v="small" c="textSecondary">
            No description available.
          </Txt>
        )}
        {info?.homepage ? (
          <PressScale onPress={() => void Linking.openURL(info.homepage!)} style={[styles.link, styles.line]} accessibilityRole="link" accessibilityLabel="Open the official website">
            <ExternalLink size={16} color={c.accent} />
            <Txt v="small" c="accent">
              Official website
            </Txt>
          </PressScale>
        ) : null}
        <Txt v="caption" c="textTertiary" style={{ marginTop: space.sm }}>
          Market data from CoinGecko. Not investment advice.
        </Txt>
      </View>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Txt v="small" c="textSecondary">
        {label}
      </Txt>
      <Txt v="body" tabular numberOfLines={1} style={{ flexShrink: 1 }}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: space.xs + 2, paddingVertical: space.lg },
  line: { flexDirection: "row", alignItems: "center", gap: space.xs + 2 },
  actions: { flexDirection: "row", gap: space.md },
  link: { alignSelf: "flex-start", paddingVertical: space.sm, minHeight: 36 },
  stat: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
});
