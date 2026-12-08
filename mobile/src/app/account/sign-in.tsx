import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ApiError, errorMessage } from "@/lib/api/client";
import { auth } from "@/lib/api/endpoints";
import { useApp } from "@/store/app";
import { useSession } from "@/store/session";
import { space } from "@/theme";
import { Button, Field, Notice, PressScale, Screen, Txt } from "@/components/ui";

/** Sign in to the PAYZEN account (not the wallet: keys are separate and stay on the phone). */
export default function SignIn() {
  const { reason, next } = useLocalSearchParams<{ reason?: string; next?: string }>();
  const setSignedIn = useSession((s) => s.setSignedIn);
  const setMode = useApp((s) => s.setMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      const r = await auth.login({ email: email.trim(), password });
      if (r.status === "OTP_REQUIRED") return router.push({ pathname: "/account/verify", params: { email: email.trim(), challenge: r.challengeId, next: next ?? "" } });
      if (r.status === "MFA_REQUIRED") return router.push({ pathname: "/account/verify", params: { mode: "mfa", challenge: r.challengeId, next: next ?? "" } });
      await auth.session();
      setSignedIn(r.user.email);
      if (next) return router.replace(next as never);
      setMode("live");
      router.replace("/(tabs)");
    } catch (e) {
      if (e instanceof ApiError && e.code === "EMAIL_NOT_VERIFIED") return router.push({ pathname: "/account/verify", params: { email: email.trim(), mode: "email", next: next ?? "" } });
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen title="Sign in" footer={<Button label="Sign in" onPress={submit} loading={loading} disabled={!email.includes("@") || password.length < 1} />}>
      <Txt v="title2" style={{ marginBottom: space.sm }}>
        Welcome back
      </Txt>
      <Txt v="small" c="textSecondary" style={{ marginBottom: space.xl }}>
        Your PAYZEN account is for sign-in, payments and notifications. Your wallet keys are separate and never leave your phone.
      </Txt>
      {reason === "expired" ? (
        <View style={{ marginBottom: space.lg }}>
          <Notice tone="info">Your session ended. Sign in again to continue.</Notice>
        </View>
      ) : null}
      <View style={{ gap: space.lg }}>
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" error={error} onSubmitEditing={submit} returnKeyType="go" />
      </View>
      <PressScale onPress={() => router.push("/account/forgot")} style={{ marginTop: space.lg, alignSelf: "flex-start", paddingVertical: space.sm }} accessibilityLabel="Forgot password">
        <Txt v="small" c="accent">
          Forgot password?
        </Txt>
      </PressScale>
      <PressScale onPress={() => router.replace({ pathname: "/account/sign-up", params: { next: next ?? "" } })} style={{ alignSelf: "flex-start", paddingVertical: space.sm }} accessibilityLabel="Create an account">
        <Txt v="small" c="textSecondary">
          New to PAYZEN?{" "}
          <Txt v="small" c="accent">
            Create an account
          </Txt>
        </Txt>
      </PressScale>
    </Screen>
  );
}
