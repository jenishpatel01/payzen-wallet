import { useEffect, useMemo, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { ArrowDownUp, ChevronDown, Settings2 } from "lucide-react-native";
import { ApiError } from "@/lib/api/client";
import { swaps } from "@/lib/api/endpoints";
import type { SwapQuoteDto } from "@/lib/api/types";
import { cmpDecimal, isValidAmountInput, token } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/store/app";
import { fonts, radius, space, useTheme } from "@/theme";
import { Button, Notice, PressScale, Screen, Segmented, Sheet, Skeleton, Txt } from "@/components/ui";
import { AssetIcon, AssetSelectorSheet, TransactionSummary } from "@/components/wallet";
import { useOverview } from "@/data/hooks";
import type { Holding } from "@/data/types";

const SLIPPAGE = [
  { value: "30", label: "0.3%" },
  { value: "50", label: "0.5%" },
  { value: "100", label: "1%" },
];

function quoteProblem(e: unknown) {
  if (!(e instanceof ApiError)) return "Couldn't get a quote. Try again.";
  if (e.code === "PROVIDER_NOT_CONFIGURED") return "Swaps aren't available: no swap provider is configured on the PAYZEN server.";
  if (e.code === "MAINNET_DISABLED") return "Swap providers only route on mainnet, which is disabled in this build. Testnets have no swap liquidity.";
  if (e.code === "UNSUPPORTED_NETWORK") return e.message;
  if (e.code === "PROVIDER_UNAVAILABLE") return e.message;
  return e.message;
}

/** Swap: real quotes from the integrated provider only. Rates are never estimated locally. */
export default function Swap() {
  const { c } = useTheme();
  const mode = useApp((s) => s.mode);
  const params = useLocalSearchParams<{ from?: string }>();
  const overview = useOverview();
  const holdings = useMemo(() => overview.data?.holdings ?? [], [overview.data]);
  const [fromPick, setFromPick] = useState<Holding | null>(null);
  const [toPick, setToPick] = useState<Holding | null>(null);
  const [amount, setAmountRaw] = useState("");
  const [slip, setSlipRaw] = useState("50");
  const [picker, setPicker] = useState<"from" | "to" | null>(null);
  const [settings, setSettings] = useState(false);
  const [quote, setQuote] = useState<SwapQuoteDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Defaults are derived (asset opened from, else the largest holding), until the user picks.
  const from = fromPick ?? holdings.find((h) => h.key === params.from) ?? holdings[0] ?? null;
  const to = toPick ?? holdings.find((h) => h.symbol !== from?.symbol) ?? null;
  // Any input change invalidates the current quote.
  const clearQuote = () => {
    setQuote(null);
    setProblem(null);
  };
  const setFrom = (h: Holding | null) => (clearQuote(), setFromPick(h));
  const setTo = (h: Holding | null) => (clearQuote(), setToPick(h));
  const setAmount = (v: string) => (clearQuote(), setAmountRaw(v));
  const setSlip = (v: string) => (clearQuote(), setSlipRaw(v));
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);

  const over = !!from?.balance && !!amount && cmpDecimal(amount, from.balance) > 0;
  const expired = !!quote && new Date(quote.expiresAt).getTime() <= now;
  const secondsLeft = quote ? Math.max(0, Math.round((new Date(quote.expiresAt).getTime() - now) / 1000)) : 0;
  const canQuote = mode === "live" && !!from?.assetId && !!to?.assetId && !!amount && /[1-9]/.test(amount) && !over;

  const getQuote = async () => {
    if (!from?.assetId || !to?.assetId) return;
    setLoading(true);
    setProblem(null);
    try {
      setQuote(await swaps.quote({ accountId: from.accountId, fromNetworkId: from.networkId, toNetworkId: to.networkId, fromAssetId: from.assetId, toAssetId: to.assetId, amount, slippageBps: Number(slip) }));
    } catch (e) {
      setProblem(quoteProblem(e));
      haptic.warning();
    } finally {
      setLoading(false);
    }
  };
  const flip = () => {
    haptic.tap();
    setFrom(to);
    setTo(from);
  };

  return (
    <Screen
      nav="none"
      title="Swap"
      tabRoot
      right={
        <PressScale onPress={() => setSettings(true)} hitSlop={10} accessibilityLabel={`Slippage settings, ${Number(slip) / 100}%`}>
          <Settings2 size={20} color={c.text} />
        </PressScale>
      }
    >
      <View style={{ gap: 6 }}>
        <SwapSide label="You pay" h={from} onPick={() => setPicker("from")} amount={amount} onAmount={(v) => isValidAmountInput(v.replace(",", "."), Math.min(from?.decimals ?? 18, 18)) && setAmount(v.replace(",", "."))} error={over ? `Not enough ${from?.symbol}` : null} editable />
        <View style={styles.flipWrap} pointerEvents="box-none">
          <PressScale onPress={flip} style={[styles.flip, { backgroundColor: c.surfaceHigh, borderColor: c.bg }]} accessibilityLabel="Switch direction">
            <ArrowDownUp size={18} color={c.text} />
          </PressScale>
        </View>
        <SwapSide label="You receive" h={to} onPick={() => setPicker("to")} amount={quote ? quote.to.estimatedAmount : ""} placeholder={loading ? "…" : "0"} />
      </View>

      <View style={{ marginTop: space.lg, gap: space.md }}>
        {mode !== "live" ? (
          <Notice tone="warning" title="Preview">
            Swap quotes come from a live provider (LI.FI) through the PAYZEN server. Preview mode shows no rates rather than invented ones.
          </Notice>
        ) : null}
        {problem ? <Notice tone="warning">{problem}</Notice> : null}
        {loading ? (
          <View style={{ gap: 8 }}>
            <Skeleton h={14} w="60%" />
            <Skeleton h={14} />
            <Skeleton h={14} w="80%" />
          </View>
        ) : quote ? (
          <>
            <TransactionSummary
              rows={[
                { label: "Rate (estimate)", value: `1 ${quote.from.symbol} ≈ ${token(divide(quote.to.estimatedAmount, quote.from.amount), quote.to.symbol)}` },
                { label: "Minimum received", value: token(quote.to.minimumAmount, quote.to.symbol), sub: `Slippage ${quote.slippageBps / 100}%` },
                { label: "Network fee", value: quote.gasCosts.length ? quote.gasCosts.map((g) => `${g.amountUsd ? `$${g.amountUsd}` : g.amountBase} ${g.amountUsd ? "" : g.token}`).join(" + ") : "Included" },
                { label: "Provider fees", value: quote.fees.length ? quote.fees.map((f) => `${f.name}${f.included ? " (included)" : ""}`).join(", ") : "None reported" },
                { label: "Route", value: `${quote.provider}${quote.tool ? ` via ${quote.tool}` : ""}${quote.crossChain ? " · cross-chain" : ""}`, sub: quote.estimatedSeconds ? `~${Math.ceil(quote.estimatedSeconds / 60)} min (estimate)` : undefined },
              ]}
            />
            <Txt v="caption" c={expired ? "warning" : "textTertiary"}>
              {expired ? "Quote expired. Get a new one." : `Quote expires in ${secondsLeft}s. ${quote.disclaimer}`}
            </Txt>
            {quote.approvalRequired ? <Notice tone="info">The swap contract needs permission to spend your {quote.from.symbol} first. That's a separate transaction you'll review.</Notice> : null}
          </>
        ) : null}
        <Button
          label={quote && !expired ? "Review swap" : expired ? "Refresh quote" : "Get quote"}
          onPress={quote && !expired ? () => setProblem("Executing a swap requires mainnet routing, which is disabled in this build. The quote above is real.") : getQuote}
          disabled={!canQuote}
          loading={loading}
        />
      </View>

      <AssetSelectorSheet visible={picker !== null} onClose={() => setPicker(null)} holdings={holdings} selectedKey={(picker === "from" ? from : to)?.key} onSelect={(h) => (picker === "from" ? setFrom(h) : setTo(h))} title={picker === "from" ? "Pay with" : "Receive"} />
      <Sheet visible={settings} onClose={() => setSettings(false)} title="Slippage tolerance" subtitle="The most the price may move against you before the swap is cancelled.">
        <Segmented options={SLIPPAGE} value={slip} onChange={setSlip} label="Slippage" />
        <Txt v="caption" c="textTertiary" style={{ marginTop: space.md }}>
          Higher tolerance makes a swap more likely to complete but can give a worse price.
        </Txt>
      </Sheet>
    </Screen>
  );
}

/** a / b for display only (rate), via scaled bigint. */
function divide(a: string, b: string) {
  const scale = 18;
  const toUnits = (s: string) => {
    const [i = "0", f = ""] = s.split(".");
    return BigInt(i + (f + "0".repeat(scale)).slice(0, scale));
  };
  const den = toUnits(b);
  if (den === 0n) return "0";
  const q = (toUnits(a) * 10n ** BigInt(scale)) / den;
  const s = q.toString().padStart(scale + 1, "0");
  return `${s.slice(0, -scale)}.${s.slice(-scale)}`;
}

function SwapSide({ label, h, onPick, amount, onAmount, editable, placeholder = "0", error }: { label: string; h: Holding | null; onPick: () => void; amount: string; onAmount?: (v: string) => void; editable?: boolean; placeholder?: string; error?: string | null }) {
  const { c } = useTheme();
  return (
    <View style={[styles.side, { backgroundColor: c.surface, borderColor: error ? c.negative : c.border }]}>
      <View style={styles.sideTop}>
        <Txt v="small" c="textSecondary">
          {label}
        </Txt>
        {h ? (
          <Txt v="small" c="textSecondary">
            Balance {token(h.balance, h.symbol)}
          </Txt>
        ) : null}
      </View>
      <View style={styles.sideRow}>
        <TextInput
          value={amount}
          onChangeText={onAmount}
          editable={editable}
          placeholder={placeholder}
          placeholderTextColor={c.textTertiary}
          keyboardType="decimal-pad"
          style={[styles.amount, { color: c.text }]}
          accessibilityLabel={`${label} amount`}
        />
        <PressScale onPress={onPick} style={[styles.token, { backgroundColor: c.surfaceHigh }]} accessibilityLabel={`${label}: ${h?.symbol ?? "choose token"}`} hapticOnPress="tap">
          {h ? <AssetIcon symbol={h.symbol} networkId={h.networkId} size={24} /> : null}
          <Txt v="body">{h?.symbol ?? "Select"}</Txt>
          <ChevronDown size={16} color={c.textSecondary} />
        </PressScale>
      </View>
      <Txt v="caption" c={error ? "negative" : "textTertiary"}>
        {error ?? h?.networkName ?? " "}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  side: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm },
  sideTop: { flexDirection: "row", justifyContent: "space-between" },
  sideRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  // minWidth 0 lets the input shrink below its intrinsic width so the token button never gets pushed out.
  amount: { flex: 1, minWidth: 0, fontFamily: fonts.semibold, fontSize: 30, padding: 0, outlineWidth: 0 },
  token: { flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, height: 40, borderRadius: radius.pill },
  flipWrap: { alignItems: "center", height: 0, zIndex: 2 },
  flip: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", borderWidth: 4, marginTop: -21 },
});
