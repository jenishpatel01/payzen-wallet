import { StyleSheet, View } from "react-native";
import { Check, X } from "lucide-react-native";
import Animated, { useAnimatedStyle, useReducedMotion, withRepeat, withSequence, withTiming, useSharedValue } from "react-native-reanimated";
import { useEffect } from "react";
import { space, useTheme } from "@/theme";
import { Txt } from "@/components/ui/Text";
import type { TxItem } from "@/data/types";

type StepState = "done" | "active" | "todo" | "failed";

function Dot({ state }: { state: StepState }) {
  const { c } = useTheme();
  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (state === "active" && !reduced) pulse.set(withRepeat(withSequence(withTiming(0.4, { duration: 700 }), withTiming(1, { duration: 700 })), -1));
    else pulse.set(1);
  }, [state, reduced, pulse]);
  const a = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const bg = state === "done" ? c.accent : state === "failed" ? c.negative : state === "active" ? c.warning : c.surfaceHigh;
  return (
    <Animated.View style={[styles.dot, { backgroundColor: bg }, state === "active" && a]}>
      {state === "done" ? <Check size={12} color={c.onAccent} strokeWidth={3} /> : state === "failed" ? <X size={12} color="#fff" strokeWidth={3} /> : null}
    </Animated.View>
  );
}

/**
 * Progress from chain data only: Signed → Broadcast → Included → Confirmed (n/required).
 * "Confirmed" is shown only when the backend reports the required depth.
 */
export function TransactionStatus({ tx }: { tx: TxItem }) {
  const { c } = useTheme();
  const failed = tx.status === "failed";
  const included = tx.confirmations > 0 || tx.status === "confirmed";
  const broadcast = tx.rawStatus !== "submitted";
  const steps: { label: string; detail?: string; state: StepState }[] = [
    { label: "Signed on this device", state: "done" },
    { label: "Broadcast to the network", detail: !broadcast ? "Waiting for the RPC provider. PAYZEN retries automatically." : undefined, state: broadcast ? "done" : failed ? "failed" : "active" },
    { label: "Included in a block", state: included ? "done" : failed ? "failed" : broadcast ? "active" : "todo" },
    {
      label: "Confirmed",
      detail: tx.status === "confirmed" ? undefined : `${tx.confirmations} of ${tx.requiredConfirmations} confirmations`,
      state: tx.status === "confirmed" ? "done" : failed ? "failed" : included ? "active" : "todo",
    },
  ];
  return (
    <View accessibilityLabel={`Transaction ${tx.status}`}>
      {steps.map((s, i) => (
        <View key={s.label} style={styles.step}>
          <View style={{ alignItems: "center" }}>
            <Dot state={s.state} />
            {i < steps.length - 1 ? <View style={[styles.rail, { backgroundColor: s.state === "done" ? c.accent : c.border }]} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: space.lg, gap: 2 }}>
            <Txt v="body" c={s.state === "todo" ? "textTertiary" : s.state === "failed" ? "negative" : "text"}>
              {s.label}
            </Txt>
            {s.detail ? (
              <Txt v="small" c="textSecondary">
                {s.detail}
              </Txt>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: "row", gap: space.md },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  rail: { width: 2, flex: 1, marginVertical: 2, minHeight: 18 },
});
