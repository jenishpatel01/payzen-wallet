import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useMarket } from "@/data/hooks";
import { fiat, isValidAmountInput, price, timeAgo, token } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { exceeds, isPositive, quantityFor, valueOf } from "@/lib/practice";
import { useApp } from "@/store/app";
import { usePractice } from "@/store/practice";
import { space } from "@/theme";
import { Button, Card, EmptyState, Field, Notice, PressScale, Screen, SectionHeader, Segmented, Skeleton, Txt } from "@/components/ui";

type Side = "buy" | "sell";

/**
 * Practice buy and sell at the live price. Nothing is charged, no payment details are asked for and
 * no wallet balance changes: real buying needs a licensed payment provider, which isn't connected.
 */
export default function Trade() {
  const params = useLocalSearchParams<{ id: string; side?: string }>();
  const currency = useApp((s) => s.currency);
  const market = useMarket(true);
  const { balances, orders, add } = usePractice();
  const [side, setSide] = useState<Side>(params.side === "sell" ? "sell" : "buy");
  const [input, setInput] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const coin = market.data?.coins.find((x) => x.id === params.id);

  if (!coin?.price)
    return (
      <Screen title="Buy / Sell">{market.isLoading ? <Skeleton h={200} r={16} /> : <EmptyState title="No live price" body="Orders need a current market price. Try again in a minute." />}</Screen>
    );

  const stale = market.data?.available === true && market.data.stale;
  const balance = balances[coin.id] ?? "0";
  const entered = input.replace(/\.$/, "") || "0";
  const quantity = side === "buy" ? quantityFor(entered, coin.price) : entered;
  const amount = side === "buy" ? entered : valueOf(entered, coin.price);
  const tooMuch = side === "sell" && exceeds(entered, balance);
  const ready = isPositive(entered) && isPositive(quantity) && !tooMuch && !stale;
  const history = orders.filter((o) => o.coinId === coin.id);

  const place = () => {
    add({ coinId: coin.id, symbol: coin.symbol, side, quantity, price: coin.price!, amount, currency });
    haptic.tap();
    setDone(`${side === "buy" ? "Bought" : "Sold"} ${token(quantity, coin.symbol)} (practice)`);
    setInput("");
  };

  return (
    <Screen
      title={`${side === "buy" ? "Buy" : "Sell"} ${coin.symbol}`}
      footer={<Button label={side === "buy" ? "Place practice buy" : "Place practice sell"} onPress={place} disabled={!ready} />}
    >
      <Notice tone="warning" title="Practice only">
        No money moves and your wallet doesn&apos;t change. Real buying needs a licensed payment provider, which isn&apos;t connected yet.
      </Notice>

      <View style={{ marginTop: space.lg, gap: space.lg }}>
        <Segmented
          value={side}
          onChange={(v) => {
            setSide(v);
            setInput("");
            setDone(null);
          }}
          label="Buy or sell"
          options={[
            { value: "buy", label: "Buy" },
            { value: "sell", label: "Sell" },
          ]}
        />
        <Field
          label={side === "buy" ? `Amount in ${currency}` : `Amount of ${coin.symbol}`}
          value={input}
          onChangeText={(v) => {
            const next = v.replace(",", ".");
            if (isValidAmountInput(next, side === "buy" ? 2 : 8) && next.length <= 18) {
              setInput(next);
              setDone(null);
            }
          }}
          keyboardType="decimal-pad"
          placeholder="0"
          error={tooMuch ? `You only have ${token(balance, coin.symbol)} in practice` : null}
          right={
            side === "sell" && isPositive(balance) ? (
              <PressScale onPress={() => setInput(balance)} hitSlop={10} accessibilityLabel="Sell the whole practice balance">
                <Txt v="small" c="accent">
                  Max
                </Txt>
              </PressScale>
            ) : null
          }
        />

        <Card style={{ gap: space.md }}>
          <Row label="Live price" value={price(coin.price, currency)} />
          <Row label={side === "buy" ? "You get" : "You sell"} value={token(quantity, coin.symbol, { maxDp: 8 })} />
          <Row label={side === "buy" ? "You pay" : "You get"} value={fiat(amount, currency)} />
          <Row label="Practice balance" value={token(balance, coin.symbol, { maxDp: 8 })} />
        </Card>
        {stale ? <Notice tone="info">The price is delayed, so orders are paused.</Notice> : null}
        {done ? <Notice tone="info">{done}</Notice> : null}
      </View>

      {history.length ? (
        <View style={{ marginTop: space.xl, gap: space.sm }}>
          <SectionHeader title="Practice orders" />
          {history.map((o) => (
            <Row key={o.id} label={`${o.side === "buy" ? "Buy" : "Sell"} · ${timeAgo(o.at)}`} value={token(o.quantity, o.symbol, { maxDp: 8 })} />
          ))}
        </View>
      ) : null}
      <PressScale onPress={() => router.back()} style={{ alignSelf: "center", paddingVertical: space.lg }} accessibilityLabel="Back to the coin">
        <Txt v="small" c="accent">
          Back to {coin.name}
        </Txt>
      </PressScale>
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
      <Txt v="small" c="textSecondary">
        {label}
      </Txt>
      <Txt v="body" tabular>
        {value}
      </Txt>
    </View>
  );
}
