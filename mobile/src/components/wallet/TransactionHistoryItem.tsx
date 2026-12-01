import { StyleSheet, View } from "react-native";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, FileCode2, ShieldCheck } from "lucide-react-native";
import { clockTime, shortAddress } from "@/lib/format";
import { space, useTheme } from "@/theme";
import { PressScale } from "@/components/ui/Pressable";
import { Txt } from "@/components/ui/Text";
import type { TxItem } from "@/data/types";
import { Money, TokenAmount } from "./Money";

const TITLE: Record<TxItem["direction"], string> = { out: "Sent", in: "Received", self: "Moved", swap: "Swapped", approval: "Approval", contract: "Contract call" };

export function TxIcon({ tx, size = 40 }: { tx: TxItem; size?: number }) {
  const { c } = useTheme();
  const Icon = { out: ArrowUpRight, in: ArrowDownLeft, self: ArrowLeftRight, swap: ArrowLeftRight, approval: ShieldCheck, contract: FileCode2 }[tx.direction];
  const tint = tx.status === "failed" ? c.negative : tx.direction === "in" ? c.positive : c.text;
  return (
    <View style={[styles.icon, { width: size, height: size, borderRadius: size / 2, backgroundColor: tx.status === "failed" ? c.negativeSoft : tx.direction === "in" ? c.accentSoft : c.surfaceHigh }]}>
      <Icon size={size * 0.45} color={tint} />
    </View>
  );
}

export function statusLabel(tx: TxItem) {
  if (tx.status === "failed") return tx.rawStatus === "dropped" ? "Dropped" : "Failed";
  if (tx.status === "pending") return tx.rawStatus === "submitted" ? "Submitting" : `Pending · ${tx.confirmations}/${tx.requiredConfirmations}`;
  return null;
}

export function TransactionHistoryItem({ tx, onPress }: { tx: TxItem; onPress?: () => void }) {
  const status = statusLabel(tx);
  const who = tx.counterpartyLabel ?? shortAddress(tx.counterparty);
  return (
    <PressScale onPress={onPress} scaleTo={0.985} hapticOnPress="tap" style={styles.row} accessibilityLabel={`${TITLE[tx.direction]} ${tx.amount} ${tx.symbol}, ${status ?? "confirmed"}`}>
      <TxIcon tx={tx} />
      <View style={{ flex: 1, gap: 3 }}>
        <Txt v="body">{tx.direction === "swap" && tx.toSymbol ? `${tx.symbol} → ${tx.toSymbol}` : TITLE[tx.direction]}</Txt>
        <Txt v="small" c={tx.status === "failed" ? "negative" : tx.status === "pending" ? "warning" : "textSecondary"} numberOfLines={1}>
          {status ?? `${tx.direction === "in" ? "From" : tx.direction === "out" ? "To" : "Via"} ${who}`} · {clockTime(tx.timestamp)}
        </Txt>
      </View>
      <View style={{ alignItems: "flex-end", gap: 3 }}>
        {tx.direction === "approval" ? (
          <Txt v="body" c="textSecondary">
            {tx.symbol}
          </Txt>
        ) : (
          <TokenAmount value={tx.direction === "swap" && tx.toAmount ? tx.toAmount : tx.amount} symbol={tx.direction === "swap" && tx.toSymbol ? tx.toSymbol : tx.symbol} v="body" c={tx.direction === "in" && tx.status !== "failed" ? "positive" : "text"} style={tx.status === "failed" ? { textDecorationLine: "line-through" } : undefined} />
        )}
        {tx.fiat ? <Money value={tx.fiat} v="small" c="textSecondary" /> : <Txt v="small" c="textTertiary">{tx.networkName}</Txt>}
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, minHeight: 64 },
  icon: { alignItems: "center", justifyContent: "center" },
});
