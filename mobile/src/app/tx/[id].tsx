import { Linking, Share, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Copy, ExternalLink } from "lucide-react-native";
import { clockTime, dayLabel, shortAddress, token } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/store/app";
import { space, useTheme } from "@/theme";
import { Button, Card, EmptyState, ErrorState, Notice, Pill, Screen, Skeleton, Txt } from "@/components/ui";
import { Money, TransactionStatus, TransactionSummary, TxIcon, statusLabel } from "@/components/wallet";
import { useTx } from "@/data/hooks";

const TITLE = { out: "Sent", in: "Received", self: "Moved", swap: "Swapped", approval: "Token approval", contract: "Contract call" } as const;

export default function TxDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const privacy = useApp((s) => s.privacy);
  const q = useTx(id);
  const t = q.data;

  if (q.error) return <Screen title="Transaction"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Screen>;
  if (!t) return <Screen title="Transaction">{q.isLoading ? <Skeleton h={260} r={16} /> : <EmptyState title="Transaction not found" />}</Screen>;

  const copyHash = async () => {
    await Clipboard.setStringAsync(t.hash);
    haptic.success();
  };
  const status = statusLabel(t);
  return (
    <Screen title={TITLE[t.direction]}>
      <View style={{ alignItems: "center", gap: space.sm, paddingVertical: space.lg }}>
        <TxIcon tx={t} size={56} />
        <Txt v="title1" tabular c={t.status === "failed" ? "textSecondary" : "text"}>
          {t.direction === "approval" ? `${t.symbol} allowance` : `${t.direction === "in" ? "+" : t.direction === "out" ? "−" : ""}${token(t.amount, t.symbol, { privacy })}`}
        </Txt>
        {t.fiat ? <Money value={t.fiat} v="small" c="textSecondary" /> : null}
        <Pill label={status ?? "Confirmed"} tone={t.status === "confirmed" ? "accent" : t.status === "failed" ? "negative" : "warning"} />
      </View>

      {t.status === "failed" && t.failureReason ? (
        <View style={{ marginBottom: space.lg }}>
          <Notice tone="danger" title={t.rawStatus === "dropped" ? "Not included" : "Failed"}>
            {t.failureReason}
          </Notice>
        </View>
      ) : null}

      <TransactionSummary
        rows={[
          ...(t.direction === "swap" && t.toSymbol ? [{ label: "Received", value: token(t.toAmount ?? null, t.toSymbol, { privacy }) }] : []),
          { label: t.direction === "in" ? "From" : t.direction === "approval" ? "Spender" : "To", value: t.counterpartyLabel ?? shortAddress(t.counterparty, 8, 6), sub: t.counterpartyLabel ? shortAddress(t.counterparty, 8, 6) : undefined },
          { label: "Network", value: t.networkName },
          { label: "Network fee", value: t.fee ? token(t.fee, t.feeSymbol ?? "") : t.status === "pending" ? "Known after inclusion" : "—" },
          { label: "Date", value: `${dayLabel(t.timestamp)}, ${clockTime(t.timestamp)}` },
          ...(t.note ? [{ label: "Note", value: t.note }] : []),
          { label: "Hash", value: shortAddress(t.hash, 10, 8), mono: true },
        ]}
      />

      {t.status === "pending" ? (
        <Card style={{ marginTop: space.lg }}>
          <TransactionStatus tx={t} />
        </Card>
      ) : null}

      <View style={{ gap: space.sm, marginTop: space.xl }}>
        <Button label="Copy transaction hash" variant="secondary" icon={<Copy size={16} color={c.text} />} onPress={copyHash} />
        {t.explorerUrl ? <Button label="View on block explorer" variant="ghost" icon={<ExternalLink size={16} color={c.text} />} onPress={() => Linking.openURL(t.explorerUrl!)} /> : null}
        {!t.explorerUrl ? <Button label="Share hash" variant="ghost" onPress={() => Share.share({ message: t.hash })} /> : null}
      </View>
    </Screen>
  );
}
