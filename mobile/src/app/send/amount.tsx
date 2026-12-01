import { useState } from "react";
import { View } from "react-native";
import { Redirect, router } from "expo-router";
import { cmpDecimal, shortAddress, token } from "@/lib/format";
import { useSend } from "@/store/session";
import { space } from "@/theme";
import { Button, Screen, Txt } from "@/components/ui";
import { AmountInput } from "@/components/wallet";
import { Steps } from "@/components/wallet/Steps";

/** Step 3: amount, with balance and percentage shortcuts. Fee coverage is checked at review with live data. */
export default function SendAmount() {
  const { holding, to, toLabel, amount: draft, patch } = useSend();
  const [amount, setAmount] = useState(draft);
  if (!holding) return <Redirect href="/send" />;
  const decimals = Math.min(holding.decimals, 18);
  const zero = !amount || !/[1-9]/.test(amount);
  const over = !!amount && !!holding.balance && cmpDecimal(amount, holding.balance) > 0;
  const error = over ? `Not enough ${holding.symbol}. You have ${token(holding.balance, holding.symbol)}.` : null;

  return (
    <Screen
      title="Send"
      scroll={false}
      footer={
        <Button
          label="Review"
          disabled={zero || over}
          onPress={() => {
            patch({ amount, prepared: null, idempotencyKey: null });
            router.push("/send/review");
          }}
        />
      }
    >
      <Steps current={3} />
      <Txt v="small" c="textSecondary" center>
        To {toLabel ?? shortAddress(to)}
      </Txt>
      <View style={{ flex: 1, justifyContent: "center" }}>
        <AmountInput value={amount} onChange={setAmount} symbol={holding.symbol} decimals={decimals} available={holding.balance} price={holding.price} error={error} />
      </View>
      <Txt v="small" c="textSecondary" center style={{ marginBottom: space.md }}>
        Available: {token(holding.balance, holding.symbol)} on {holding.networkName}
      </Txt>
    </Screen>
  );
}
