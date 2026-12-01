import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ApiError, errorMessage } from "@/lib/api/client";
import { auth } from "@/lib/api/endpoints";
import { radius, space, useTheme } from "@/theme";
import { Button, Field, PressScale, Screen, Txt } from "@/components/ui";

const strength = (pw: string) => [pw.length >= 10, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;

/** Create a PAYZEN account (email verified with a 6-digit code before anything else). */
export default function SignUp() {
  const { c } = useTheme();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<{ field: "email" | "password"; msg: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const s = strength(password);

  const submit = async () => {
    setError(null);
    setLoading(true);
    try {
      await auth.register({ email: email.trim(), password, displayName: name.trim() });
      router.push({ pathname: "/account/verify", params: { email: email.trim(), mode: "email", next: next ?? "" } });
    } catch (e) {
      setError(e instanceof ApiError && e.code === "WEAK_PASSWORD" ? { field: "password", msg: e.message } : { field: "email", msg: errorMessage(e) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen title="Create account" footer={<Button label="Continue" onPress={submit} loading={loading} disabled={!name.trim() || !email.includes("@") || s < 4} />}>
      <Txt v="small" c="textSecondary" style={{ marginBottom: space.xl }}>
        Used for sign-in, payments and security alerts. Your wallet keys are created on this phone and never sent to PAYZEN.
      </Txt>
      <View style={{ gap: space.lg }}>
        <Field label="Name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" />
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" error={error?.field === "email" ? error.msg : null} />
        <View style={{ gap: space.sm }}>
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" textContentType="newPassword" error={error?.field === "password" ? error.msg : null} hint="10+ characters with upper and lower case, a number and a symbol" />
          <View style={{ flexDirection: "row", gap: 4 }} accessibilityLabel={`Password strength ${s} of 4`}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={{ flex: 1, height: 4, borderRadius: radius.pill, backgroundColor: i < s ? (s < 3 ? c.warning : c.accent) : c.surfaceHigh }} />
            ))}
          </View>
        </View>
      </View>
      <PressScale onPress={() => router.replace({ pathname: "/account/sign-in", params: { next: next ?? "" } })} style={{ marginTop: space.xl, alignSelf: "flex-start", paddingVertical: space.sm }} accessibilityLabel="Sign in instead">
        <Txt v="small" c="textSecondary">
          Already have an account?{" "}
          <Txt v="small" c="accent">
            Sign in
          </Txt>
        </Txt>
      </PressScale>
    </Screen>
  );
}
