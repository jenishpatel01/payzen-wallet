import { View } from "react-native";
import { ArrowDownRight, ArrowUpRight } from "lucide-react-native";
import { fiat, isNegative, pct, token } from "@/lib/format";
import { useApp } from "@/store/app";
import { useTheme, type TypeVariant } from "@/theme";
import { Txt, type TxtProps } from "@/components/ui/Text";

/** Fiat amount that honours Privacy Mode. null shows "—" (unknown, never $0). */
export function Money({ value, v = "body", privacyExempt, ...rest }: { value: string | null | undefined; v?: TypeVariant; privacyExempt?: boolean } & Omit<TxtProps, "v" | "children">) {
  const privacy = useApp((s) => s.privacy) && !privacyExempt;
  const currency = useApp((s) => s.currency);
  return (
    <Txt v={v} tabular {...rest}>
      {fiat(value, currency, { privacy })}
    </Txt>
  );
}

/** Token amount that honours Privacy Mode. */
export function TokenAmount({ value, symbol, v = "small", ...rest }: { value: string | null | undefined; symbol?: string; v?: TypeVariant } & Omit<TxtProps, "v" | "children">) {
  const privacy = useApp((s) => s.privacy);
  return (
    <Txt v={v} tabular {...rest}>
      {token(value, symbol, { privacy })}
    </Txt>
  );
}

/** 24h change: arrow + percentage, coloured. Colour is paired with the arrow and sign (not colour alone). */
export function Change({ value, v = "small", withIcon = false }: { value: string | null | undefined; v?: TypeVariant; withIcon?: boolean }) {
  const { c } = useTheme();
  if (!value) return <Txt v={v} c="textTertiary">—</Txt>;
  const neg = isNegative(value);
  const color = neg ? "negative" : "positive";
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
      {withIcon ? neg ? <ArrowDownRight size={14} color={c.negative} /> : <ArrowUpRight size={14} color={c.positive} /> : null}
      <Txt v={v} c={color} tabular accessibilityLabel={`${neg ? "down" : "up"} ${pct(value).replace(/[+−]/, "")}`}>
        {pct(value)}
      </Txt>
    </View>
  );
}
