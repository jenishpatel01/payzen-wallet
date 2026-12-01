import { router } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { ClipboardPaste, ScanLine } from "lucide-react-native";
import { StyleSheet, TextInput, View } from "react-native";
import { fiat, fraction, isValidAmountInput, mulDecimal } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/store/app";
import { fonts, radius, space, useTheme } from "@/theme";
import { Field } from "@/components/ui/Field";
import { PressScale } from "@/components/ui/Pressable";
import { Txt } from "@/components/ui/Text";
import { checkRecipientFormat } from "@/lib/recipient";

export { checkRecipientFormat };

/** Recipient field with Paste and Scan. Accepts an address or a PAYZEN @username. */
export function AddressInput({ value, onChange, error, family }: { value: string; onChange: (v: string) => void; error?: string | null; family: string }) {
  const { c } = useTheme();
  const paste = async () => {
    const text = (await Clipboard.getStringAsync()).trim();
    if (text) {
      haptic.tap();
      onChange(text);
    }
  };
  return (
    <Field
      label="Recipient"
      value={value}
      onChangeText={onChange}
      placeholder="Address or @username"
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      mono={value.length > 20}
      error={error ?? checkRecipientFormat(value, family)}
      right={
        <View style={{ flexDirection: "row", gap: space.xs }}>
          <PressScale onPress={paste} hitSlop={6} accessibilityLabel="Paste address" style={[styles.acc, { backgroundColor: c.surfaceHigh }]}>
            <ClipboardPaste size={16} color={c.text} />
          </PressScale>
          <PressScale onPress={() => router.push({ pathname: "/scan", params: { target: "send" } })} hitSlop={6} accessibilityLabel="Scan QR code" style={[styles.acc, { backgroundColor: c.surfaceHigh }]}>
            <ScanLine size={16} color={c.text} />
          </PressScale>
        </View>
      }
    />
  );
}

/**
 * Large amount entry with fiat equivalent and 25/50/75/Max shortcuts.
 * Input is constrained to the asset's decimals; values stay decimal strings.
 */
export function AmountInput({ value, onChange, symbol, decimals, available, price, error }: { value: string; onChange: (v: string) => void; symbol: string; decimals: number; available: string | null; price: string | null; error?: string | null }) {
  const { c } = useTheme();
  const currency = useApp((s) => s.currency);
  const set = (v: string) => {
    const clean = v.replace(",", ".");
    if (isValidAmountInput(clean, decimals)) onChange(clean);
  };
  return (
    <View style={{ gap: space.lg, alignItems: "center" }}>
      <View style={styles.amountRow}>
        <TextInput
          value={value}
          onChangeText={set}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={c.textTertiary}
          selectionColor={c.accent}
          style={[styles.amount, { color: error ? c.negative : c.text }]}
          accessibilityLabel={`Amount in ${symbol}`}
          maxLength={32}
          autoFocus
        />
        <Txt v="title2" c="textSecondary">
          {symbol}
        </Txt>
      </View>
      <Txt v="small" c="textSecondary" tabular>
        {price && value ? `≈ ${fiat(mulDecimal(value, price, 2), currency)}` : price ? " " : "No market price for this asset"}
      </Txt>
      {error ? (
        <Txt v="small" c="negative" center accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
      {available !== null ? (
        <View style={{ flexDirection: "row", gap: space.sm }}>
          {[25, 50, 75, 100].map((p) => (
            <PressScale
              key={p}
              onPress={() => {
                haptic.tap();
                onChange(fraction(available, p, Math.min(decimals, 8)));
              }}
              style={[styles.chip, { backgroundColor: c.surface, borderColor: c.border }]}
              accessibilityLabel={p === 100 ? "Use maximum" : `${p} percent`}
            >
              <Txt v="small">{p === 100 ? "Max" : `${p}%`}</Txt>
            </PressScale>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  acc: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  amountRow: { flexDirection: "row", alignItems: "baseline", gap: space.sm, justifyContent: "center", maxWidth: "100%" },
  amount: { fontFamily: fonts.semibold, fontSize: 48, lineHeight: 58, minWidth: 40, textAlign: "center", padding: 0, maxWidth: "80%", outlineWidth: 0 },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, minHeight: 36, justifyContent: "center" },
});
