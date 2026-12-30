import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Animated, { FadeInDown, useReducedMotion } from "react-native-reanimated";
import { BadgeCheck, Plus, Search, Wallet } from "@/components/icons";
import { Button, Card, EmptyState, ErrorState, Field, ListSkeleton, Notice, Pill, PressScale, Screen, Segmented, Sheet, Txt } from "@/components/ui";
import { AssetIcon } from "@/components/wallet";
import { ApiError } from "@/lib/api/client";
import { myPortfolioApi, type EntryType, type PortfolioHoldingDto } from "@/lib/api/portfolio";
import { FIAT_CATALOGUE, type FiatCurrency } from "@/lib/currencies";
import { fiat } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { entryInputError, holdingInputError } from "@/lib/portfolio-input";
import { useApp } from "@/store/app";
import { radius, space, useTheme } from "@/theme";

const REASON: Record<string, string> = {
  PRICE_UNAVAILABLE: "No price right now",
  PROVIDER_NOT_CONFIGURED: "Prices not configured",
  NO_PRICE_SOURCE: "Custom asset, no price",
  RATE_UNAVAILABLE: "No exchange rate",
  TESTNET_NO_MARKET_VALUE: "Testnet, no value",
  BALANCE_NOT_LOADED: "Not loaded yet",
};
const ENTRY: { value: EntryType; label: string }[] = [
  { value: "BUY", label: "Buy" },
  { value: "SELL", label: "Sell" },
  { value: "DEPOSIT", label: "Deposit" },
  { value: "WITHDRAWAL", label: "Withdraw" },
  { value: "ADJUSTMENT", label: "Adjust" },
];
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong. Try again.");

export default function MyPortfolio() {
  const { c } = useTheme();
  const { mode, currency, privacy } = useApp();
  const qc = useQueryClient();
  const reduced = useReducedMotion();
  const [filter, setFilter] = useState<"all" | "manual" | "on_chain">("all");
  const [adding, setAdding] = useState(false);
  const [recording, setRecording] = useState<PortfolioHoldingDto | null>(null);
  const overview = useQuery({
    queryKey: ["live", "my-portfolio", currency],
    queryFn: ({ signal }) => myPortfolioApi.overview(currency, { signal }),
    enabled: mode === "live",
    staleTime: 20_000,
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["live", "my-portfolio"] });
  const list = useMemo(() => (overview.data?.holdings ?? []).filter((h) => filter === "all" || h.source === filter), [overview.data, filter]);

  if (mode !== "live")
    return (
      <Screen title="My Portfolio">
        <EmptyState icon={<Wallet size={28} color={c.textSecondary} />} title="Sign in to track holdings" body="My Portfolio keeps manual holdings on your PAYZEN account. It isn't part of the preview, so nothing here is simulated." />
      </Screen>
    );

  const o = overview.data;
  return (
    <Screen
      title="My Portfolio"
      refreshing={overview.isRefetching}
      onRefresh={() => void overview.refetch()}
      right={
        <PressScale onPress={() => setAdding(true)} accessibilityRole="button" accessibilityLabel="Add holding" hitSlop={10}>
          <Plus size={22} color={c.accent} />
        </PressScale>
      }
    >
      {overview.isLoading ? (
        <ListSkeleton rows={4} />
      ) : overview.error ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
      ) : o ? (
        <View style={{ gap: space.lg }}>
          <Animated.View entering={reduced ? undefined : FadeInDown.duration(380)}>
            <Card style={[styles.hero, { backgroundColor: c.surfaceRaised, borderColor: c.borderStrong }]}>
              <Txt v="small" c="textSecondary">
                Total value · {o.currency}
              </Txt>
              <Txt v="balance" tabular accessibilityLabel={privacy ? "Total hidden" : undefined}>
                {fiat(o.totals.value, o.currency, { privacy })}
              </Txt>
              <View style={styles.rowWrap}>
                <Txt v="small" c={o.totals.change24h.value.startsWith("-") ? "negative" : "positive"} tabular>
                  {privacy ? "••••" : `${o.totals.change24h.value.startsWith("-") ? "" : "+"}${fiat(o.totals.change24h.value, o.currency)}`} {o.totals.change24h.pct ? `(${o.totals.change24h.pct}%)` : ""} 24h
                </Txt>
                {o.totals.partial ? <Pill label="Partial total" tone="warning" /> : null}
              </View>
              <View style={[styles.split, { borderTopColor: c.border }]}>
                <Stat label={`Manual · ${o.totals.manual.count}`} value={fiat(o.totals.manual.value, o.currency, { privacy })} />
                <Stat label={`Wallets · ${o.totals.onChain.count}`} value={fiat(o.totals.onChain.value, o.currency, { privacy })} />
                <Stat
                  label="Unrealized P&L"
                  value={privacy ? "••••" : fiat(o.totals.unrealizedPnl.value, o.currency)}
                  tone={o.totals.unrealizedPnl.value.startsWith("-") ? "negative" : "positive"}
                  note={o.totals.unrealizedPnl.complete ? undefined : "partial"}
                />
              </View>
            </Card>
          </Animated.View>

          {o.allocation.length > 0 && (
            <Card>
              <Txt v="title3">Allocation</Txt>
              <View style={[styles.bar, { backgroundColor: c.surfaceHigh }]} accessibilityLabel={o.allocation.map((a) => `${a.symbol} ${a.pct}%`).join(", ")}>
                {o.allocation.map((a, i) => (
                  <View key={a.symbol} style={{ flex: Number(a.pct), backgroundColor: i % 2 ? c.textSecondary : c.accent, opacity: 1 - Math.min(i, 5) * 0.12 }} />
                ))}
              </View>
              {o.allocation.slice(0, 5).map((a) => (
                <View key={a.symbol} style={styles.allocRow}>
                  <Txt v="small">{a.symbol}</Txt>
                  <Txt v="small" c="textSecondary" tabular>
                    {a.pct}%
                  </Txt>
                </View>
              ))}
            </Card>
          )}

          <Segmented
            variant="chips"
            label="Show holdings"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "manual", label: "Manual" },
              { value: "on_chain", label: "Wallets" },
            ]}
          />

          {list.length === 0 ? (
            <EmptyState
              title={filter === "on_chain" ? "No wallet balances" : "Nothing tracked yet"}
              body={filter === "on_chain" ? "Create or import a wallet to see its verified balances." : "Add crypto or cash by hand. No wallet needed."}
              action={filter === "on_chain" ? undefined : { label: "Add holding", onPress: () => setAdding(true) }}
            />
          ) : (
            list.map((h, i) => (
              <Animated.View key={h.id} entering={reduced ? undefined : FadeInDown.delay(Math.min(i, 8) * 40).duration(300)}>
                <HoldingRow h={h} currency={o.currency} privacy={privacy} onPress={h.source === "manual" ? () => setRecording(h) : undefined} />
              </Animated.View>
            ))
          )}

          <Txt v="caption" c="textTertiary">
            Manual holdings are what you entered and are not verified. Wallet balances are read from the blockchain. Prices and rates come from the market-data provider.
          </Txt>
        </View>
      ) : null}

      <AddHoldingSheet visible={adding} onClose={() => setAdding(false)} onDone={refresh} currency={currency} />
      <RecordSheet holding={recording} onClose={() => setRecording(null)} onDone={refresh} />
    </Screen>
  );
}

function Stat({ label, value, tone, note }: { label: string; value: string; tone?: "positive" | "negative"; note?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Txt v="caption" c="textSecondary">
        {label}
      </Txt>
      <Txt v="small" c={tone ?? "text"} tabular numberOfLines={1}>
        {value}
      </Txt>
      {note ? (
        <Txt v="micro" c="warning">
          {note.toUpperCase()}
        </Txt>
      ) : null}
    </View>
  );
}

function HoldingRow({ h, currency, privacy, onPress }: { h: PortfolioHoldingDto; currency: string; privacy: boolean; onPress?: () => void }) {
  const { c } = useTheme();
  const qty = h.kind === "FIAT" ? fiat(h.quantity, h.symbol as FiatCurrency, { privacy }) : `${privacy ? "••••" : (h.quantity ?? "—")} ${h.symbol}`;
  const body = (
    <View style={[styles.holding, { backgroundColor: c.surface, borderColor: c.border }]}>
      <AssetIcon symbol={h.symbol} size={40} showNetwork={false} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={styles.rowWrap}>
          <Txt v="body" numberOfLines={1} style={{ flexShrink: 1 }}>
            {h.name}
          </Txt>
          {h.source === "on_chain" ? <Pill label="On-chain" tone="accent" icon={<BadgeCheck size={11} color={c.accent} />} /> : <Pill label="Manual" />}
        </View>
        <Txt v="caption" c="textSecondary" tabular numberOfLines={1}>
          {qty}
          {h.network ? ` · ${h.network}` : ""}
        </Txt>
      </View>
      <View style={{ alignItems: "flex-end" }}>
        {h.value !== null ? (
          <Txt v="body" tabular>
            {fiat(h.value, currency as FiatCurrency, { privacy })}
          </Txt>
        ) : (
          <Txt v="caption" c="textTertiary">
            {REASON[h.valueUnavailableReason ?? ""] ?? "No value"}
          </Txt>
        )}
        {h.unrealizedPnl && !privacy ? (
          <Txt v="caption" c={h.unrealizedPnl.value.startsWith("-") ? "negative" : "positive"} tabular>
            {h.unrealizedPnl.pct ? `${h.unrealizedPnl.pct}%` : fiat(h.unrealizedPnl.value, h.unrealizedPnl.currency as FiatCurrency)}
          </Txt>
        ) : null}
      </View>
    </View>
  );
  return onPress ? (
    <PressScale onPress={onPress} accessibilityRole="button" accessibilityLabel={`${h.name}, manual holding. Record a transaction.`}>
      {body}
    </PressScale>
  ) : (
    body
  );
}

function AddHoldingSheet({ visible, onClose, onDone, currency }: { visible: boolean; onClose: () => void; onDone: () => void; currency: FiatCurrency }) {
  const { c } = useTheme();
  const [kind, setKind] = useState<"CRYPTO" | "FIAT">("CRYPTO");
  const [q, setQ] = useState("");
  const [marketId, setMarketId] = useState<string | null>(null);
  const [cash, setCash] = useState<FiatCurrency>(currency);
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const catalogue = useQuery({ queryKey: ["live", "portfolio-catalogue"], queryFn: () => myPortfolioApi.catalogue(), enabled: visible, staleTime: 3_600_000 });
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (catalogue.data ?? []).filter((x) => !s || x.symbol.toLowerCase().includes(s) || x.name.toLowerCase().includes(s)).slice(0, 6);
  }, [catalogue.data, q]);
  const save = useMutation({
    mutationFn: () =>
      myPortfolioApi.create(
        kind === "FIAT"
          ? { kind, currency: cash, quantity: quantity.trim() }
          : { kind, marketId, quantity: quantity.trim(), averagePrice: price.trim() || null, costCurrency: currency },
      ),
    onSuccess: () => {
      haptic.success();
      setQuantity("");
      setPrice("");
      setMarketId(null);
      onDone();
      onClose();
    },
    onError: (e) => setError(message(e)),
  });
  const submit = () => {
    setError(null);
    const problem = holdingInputError(kind === "FIAT" ? { kind, currency: cash, quantity } : { kind, marketId, quantity, price });
    if (problem) return setError(problem);
    save.mutate();
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Add holding" subtitle="Tracked by hand. Never changes a wallet.">
      <View style={{ gap: space.md }}>
        <Segmented
          label="Holding type"
          value={kind}
          onChange={setKind}
          options={[
            { value: "CRYPTO", label: "Crypto" },
            { value: "FIAT", label: "Cash" },
          ]}
        />
        {kind === "CRYPTO" ? (
          <>
            <Field value={q} onChangeText={setQ} placeholder="Search Bitcoin, ETH…" autoCapitalize="none" autoCorrect={false} right={<Search size={16} color={c.textTertiary} />} />
            <View style={styles.chips}>
              {matches.map((m) => (
                <PressScale key={m.marketId} onPress={() => setMarketId(m.marketId)} accessibilityRole="radio" accessibilityState={{ selected: marketId === m.marketId }} style={[styles.chip, { borderColor: marketId === m.marketId ? c.accent : c.border, backgroundColor: marketId === m.marketId ? c.accentSoft : c.surface }]}>
                  <AssetIcon symbol={m.symbol} size={22} showNetwork={false} />
                  <Txt v="small">{m.symbol}</Txt>
                </PressScale>
              ))}
            </View>
          </>
        ) : (
          <View style={styles.chips}>
            {FIAT_CATALOGUE.map((f) => (
              <PressScale key={f.code} onPress={() => setCash(f.code)} accessibilityRole="radio" accessibilityState={{ selected: cash === f.code }} accessibilityLabel={f.name} style={[styles.chip, { borderColor: cash === f.code ? c.accent : c.border, backgroundColor: cash === f.code ? c.accentSoft : c.surface }]}>
                <Txt v="small">{f.code}</Txt>
              </PressScale>
            ))}
          </View>
        )}
        <Field label={kind === "FIAT" ? `Balance (${cash})` : "Quantity"} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" placeholder="0.00" />
        {kind === "CRYPTO" ? <Field label={`Average purchase price (${currency})`} hint="Optional. Without it, profit and loss shows as unknown." value={price} onChangeText={setPrice} keyboardType="decimal-pad" /> : null}
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Button label="Add holding" onPress={submit} loading={save.isPending} />
      </View>
    </Sheet>
  );
}

function RecordSheet({ holding, onClose, onDone }: { holding: PortfolioHoldingDto | null; onClose: () => void; onDone: () => void }) {
  const cash = holding?.kind === "FIAT";
  const [type, setType] = useState<EntryType>("BUY");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const types = cash ? ENTRY.filter((e) => e.value !== "BUY" && e.value !== "SELL") : ENTRY;
  const effective = types.some((t) => t.value === type) ? type : types[0]!.value;
  const save = useMutation({
    mutationFn: () => myPortfolioApi.addEntry(holding!.id, { type: effective, quantity: quantity.trim(), unitPrice: !cash && price.trim() ? price.trim() : null, occurredAt: new Date().toISOString() }),
    onSuccess: () => {
      haptic.success();
      setQuantity("");
      setPrice("");
      onDone();
      onClose();
    },
    onError: (e) => setError(message(e)),
  });
  const submit = () => {
    setError(null);
    const problem = entryInputError(effective, quantity, cash ? "" : price);
    if (problem) return setError(problem);
    save.mutate();
  };
  return (
    <Sheet visible={!!holding} onClose={onClose} title={holding ? `Record · ${holding.name}` : "Record"} subtitle="Entries are kept; corrections add a new entry.">
      <View style={{ gap: space.md }}>
        <Segmented variant="chips" label="Transaction type" value={effective} onChange={setType} options={types} />
        <Field label={effective === "ADJUSTMENT" ? "Change (+ or −)" : cash ? `Amount (${holding?.symbol})` : "Quantity"} value={quantity} onChangeText={setQuantity} keyboardType="numbers-and-punctuation" />
        {!cash && (effective === "BUY" || effective === "SELL" || effective === "DEPOSIT") ? (
          <Field label={`Price per unit (${holding?.costCurrency ?? ""})`} hint={effective === "SELL" ? undefined : "Optional"} value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
        ) : null}
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Button label="Record" onPress={submit} loading={save.isPending} />
        <Txt v="caption" c="textTertiary">
          Corrections and voids are on the web app&apos;s ledger view.
        </Txt>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  hero: { gap: space.xs, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl },
  rowWrap: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  split: { flexDirection: "row", gap: space.md, marginTop: space.md, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  bar: { flexDirection: "row", height: 10, borderRadius: radius.pill, overflow: "hidden", marginVertical: space.md },
  allocRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  holding: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.pill, borderWidth: 1 },
});
