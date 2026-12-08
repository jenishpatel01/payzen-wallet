import { StyleSheet, View } from "react-native";
import { BadgeCheck, CircleHelp, Sparkles } from "lucide-react-native";
import { radius, space, useTheme } from "@/theme";
import { Pill } from "@/components/ui/Surface";
import { Txt } from "@/components/ui/Text";
import type { CopilotAnalysis, RiskIndicator } from "@/lib/api/types";

const SEV_TONE = { info: "info", low: "neutral", medium: "warning", high: "negative", critical: "negative" } as const;

function IndicatorRow({ i }: { i: RiskIndicator }) {
  const { c } = useTheme();
  const color = i.severity === "high" || i.severity === "critical" ? c.negative : i.severity === "medium" ? c.warning : c.textSecondary;
  return (
    <View style={styles.ind}>
      <View style={[styles.bar, { backgroundColor: color }]} />
      <View style={{ flex: 1 }}>
        <Txt v="small" c={i.severity === "critical" ? "negative" : "textSecondary"}>
          {i.severity === "critical" ? "Critical: " : ""}
          {i.message}
        </Txt>
        {i.recommendation ? (
          <Txt v="micro" c="textSecondary">
            {i.recommendation}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Transaction Copilot output before signing. Verified facts (decoded data,
 * on-chain checks, the user's own records) are listed separately from
 * heuristic warnings. It never declares a transaction "safe".
 */
export function CopilotPanel({ a }: { a: CopilotAnalysis }) {
  const { c } = useTheme();
  const verified = a.riskIndicators.filter((i) => i.basis === "verified");
  const heuristic = a.riskIndicators.filter((i) => i.basis === "heuristic");
  const facts: string[] = [
    `Network: ${a.network.name}${a.network.isTestnet ? " (testnet)" : ""}`,
    a.destination.label ? `Recipient: ${a.destination.label}` : a.destination.knownContact ? "Recipient is in your contacts" : a.destination.previouslyPaid ? "You've paid this address before" : "First payment to this address",
    a.destination.isContract === true ? "Destination is a smart contract" : a.destination.isContract === false ? "Destination is a regular wallet" : "Contract check unavailable",
  ];
  return (
    <View style={[styles.wrap, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.head}>
        <Sparkles size={16} color={c.accent} />
        <Txt v="small" weight="Manrope_700Bold">
          Transaction Copilot
        </Txt>
        <View style={{ flex: 1 }} />
        <Pill
          label={`${a.riskSeverity === "critical" ? "Critical" : a.riskLevel === "high" ? "High" : a.riskLevel === "medium" ? "Review" : "Low"} risk signals`}
          tone={a.riskLevel === "high" ? "negative" : a.riskLevel === "medium" ? "warning" : "accent"}
        />
      </View>
      <Txt v="body">{a.transactionSummary}</Txt>

      <View style={{ gap: space.xs }}>
        <View style={styles.sub}>
          <BadgeCheck size={14} color={c.accent} />
          <Txt v="micro" c="textSecondary">
            VERIFIED
          </Txt>
        </View>
        {facts.map((f) => (
          <Txt key={f} v="small" c="textSecondary">
            · {f}
          </Txt>
        ))}
        {a.requestedPermissions.map((p) => (
          <Txt key={p.spender + p.kind} v="small" c={p.unlimited ? "negative" : "textSecondary"}>
            · Permission: {p.kind.replace("_", " ")} for {p.spender.slice(0, 8)}… ({p.amount ?? "all"})
          </Txt>
        ))}
        {verified.map((i, n) => (
          <IndicatorRow key={`${i.rule ?? i.code}-${n}`} i={i} />
        ))}
      </View>

      {heuristic.length ? (
        <View style={{ gap: space.xs }}>
          <View style={styles.sub}>
            <CircleHelp size={14} color={c.warning} />
            <Txt v="micro" c="textSecondary">
              PATTERNS WORTH CHECKING (HEURISTIC)
            </Txt>
          </View>
          {heuristic.map((i, n) => (
            <IndicatorRow key={`${i.rule ?? i.code}-${n}`} i={i} />
          ))}
        </View>
      ) : null}

      <Txt v="caption" c="textTertiary">
        {a.limitations[0] ?? "This analysis can miss risks."} Copilot never signs or sends for you.
      </Txt>
    </View>
  );
}

export const severityTone = SEV_TONE;

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
  sub: { flexDirection: "row", alignItems: "center", gap: 6 },
  ind: { flexDirection: "row", gap: space.sm, alignItems: "stretch" },
  bar: { width: 3, borderRadius: 2 },
});
