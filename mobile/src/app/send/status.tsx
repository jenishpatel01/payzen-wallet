import { useEffect, useRef } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { CheckCircle2, Clock3, XCircle } from "lucide-react-native";
import Animated, { ZoomIn, useReducedMotion } from "react-native-reanimated";
import { token } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useSend } from "@/store/session";
import { space, useTheme } from "@/theme";
import { Button, Card, Notice, Screen, Txt } from "@/components/ui";
import { TransactionStatus } from "@/components/wallet";
import { useTx } from "@/data/hooks";

/**
 * Step 5: tracks the submitted transaction. Success is shown ONLY when the
 * backend reports chain confirmations at the network's required depth.
 */
export default function SendStatus() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const reduced = useReducedMotion();
  const submitted = useSend((s) => s.submitted);
  const resetSend = useSend((s) => s.reset);
  const q = useTx(id);
  const tx = q.data ?? submitted;
  const announced = useRef(false);

  useEffect(() => {
    if (!tx || announced.current) return;
    if (tx.status === "confirmed") {
      announced.current = true;
      haptic.success();
    } else if (tx.status === "failed") {
      announced.current = true;
      haptic.error();
    }
  }, [tx]);

  const done = () => {
    resetSend();
    router.dismissAll();
  };
  if (!tx) return <Screen title="Status" nav="close" onBack={done}><Txt>Loading…</Txt></Screen>;

  const state = tx.status;
  const Icon = state === "confirmed" ? CheckCircle2 : state === "failed" ? XCircle : Clock3;
  const color = state === "confirmed" ? c.accent : state === "failed" ? c.negative : c.warning;
  const title = state === "confirmed" ? "Confirmed" : state === "failed" ? (tx.rawStatus === "dropped" ? "Not included" : "Transaction failed") : tx.rawStatus === "submitted" ? "Submitting" : "Waiting for confirmations";

  return (
    <Screen
      title="Status"
      nav="close"
      onBack={done}
      footer={
        <>
          <Button label={state === "pending" ? "Close and keep tracking" : "Done"} onPress={done} variant={state === "pending" ? "secondary" : "primary"} />
          <Button label="View details" variant="ghost" onPress={() => router.push({ pathname: "/tx/[id]", params: { id: tx.id } })} />
        </>
      }
    >
      <View style={{ alignItems: "center", gap: space.md, paddingVertical: space.xxl }} accessibilityLiveRegion="polite">
        <Animated.View key={state} entering={reduced ? undefined : ZoomIn.duration(260)}>
          <Icon size={64} color={color} strokeWidth={1.6} />
        </Animated.View>
        <Txt v="title1" center>
          {title}
        </Txt>
        <Txt v="body" c="textSecondary" center>
          {token(tx.amount, tx.symbol)} on {tx.networkName}
        </Txt>
      </View>
      {state === "failed" && tx.failureReason ? (
        <View style={{ marginBottom: space.lg }}>
          <Notice tone="danger">{tx.failureReason}</Notice>
        </View>
      ) : null}
      <Card>
        <TransactionStatus tx={tx} />
      </Card>
      {state === "pending" ? (
        <Txt v="caption" c="textTertiary" center style={{ marginTop: space.lg }}>
          You can close this screen. You'll be notified when it confirms or fails.
        </Txt>
      ) : null}
    </Screen>
  );
}
