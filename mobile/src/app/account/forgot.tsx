import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { errorMessage } from "@/lib/api/client";
import { auth } from "@/lib/api/endpoints";
import { space } from "@/theme";
import { Button, Field, Notice, Screen, Txt } from "@/components/ui";

export default function Forgot() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const submit = async () => {
    setLoading(true);
    setError(null);
    try {
      await auth.forgot(email.trim());
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };
  return (
    <Screen title="Reset password" footer={sent ? undefined : <Button label="Send reset link" onPress={submit} loading={loading} disabled={!email.includes("@")} />}>
      {sent ? (
        <View style={{ gap: space.md }}>
          <Notice tone="info" title="Check your inbox">
            {`If an account exists for ${email}, we've sent a link to reset your password. It expires in 30 minutes.`}
          </Notice>
          <Button label="I have the link" variant="secondary" onPress={() => router.push("/account/reset")} />
        </View>
      ) : (
        <View style={{ gap: space.lg }}>
          <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" error={error} />
        </View>
      )}
      <Txt v="small" c="textSecondary" style={{ marginTop: space.xl }}>
        Resetting your password doesn't affect your wallet. Wallets are restored with your recovery phrase, which PAYZEN never has.
      </Txt>
    </Screen>
  );
}
