import { useEffect, useRef, useState, type ComponentRef } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { errorMessage } from "@/lib/api/client";
import { auth } from "@/lib/api/endpoints";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/store/app";
import { useSession } from "@/store/session";
import { fonts, radius, space, useTheme } from "@/theme";
import { Button, Screen, Txt } from "@/components/ui";

/** 6-digit code: email verification (mode=email) or new-device sign-in (challenge). */
export default function Verify() {
  const { c } = useTheme();
  const { email = "", mode, challenge, next } = useLocalSearchParams<{ email?: string; mode?: string; challenge?: string; next?: string }>();
  const setSignedIn = useSession((s) => s.setSignedIn);
  const setMode = useApp((s) => s.setMode);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [left, setLeft] = useState(30);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  const verify = async (value: string) => {
    setLoading(true);
    setError(null);
    try {
      const r = mode === "email" ? await auth.verifyEmail({ email, code: value }) : await auth.verifyLogin({ challengeId: challenge ?? "", code: value });
      await auth.session();
      if (r.status === "AUTHENTICATED") setSignedIn(r.user.email);
      haptic.success();
      if (next) return router.replace(next as never);
      setMode("live");
      router.replace("/(tabs)");
    } catch (e) {
      haptic.error();
      setError(errorMessage(e, "That code isn't right."));
      setCode("");
      input.current?.focus();
    } finally {
      setLoading(false);
    }
  };
  const onChange = (v: string) => {
    const d = v.replace(/\D/g, "").slice(0, 6);
    setCode(d);
    if (d.length === 6) void verify(d);
  };

  return (
    <Screen title={mode === "email" ? "Verify email" : "New device"} footer={<Button label="Verify" onPress={() => verify(code)} loading={loading} disabled={code.length !== 6} />}>
      <Txt v="title2" style={{ marginBottom: space.sm }}>
        Enter the 6-digit code
      </Txt>
      <Txt v="small" c="textSecondary" style={{ marginBottom: space.xl }}>
        {mode === "email" ? `We sent it to ${email}.` : `This phone is new to your account, so we emailed a code to ${email || "you"}.`}
      </Txt>
      <View style={styles.boxes}>
        <TextInput
          ref={input}
          value={code}
          onChangeText={onChange}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
          style={styles.hidden}
          accessibilityLabel="Verification code"
        />
        {Array.from({ length: 6 }).map((_, i) => (
          <View key={i} style={[styles.box, { backgroundColor: c.surface, borderColor: error ? c.negative : code.length === i ? c.accent : c.border }]} onTouchEnd={() => input.current?.focus()}>
            <Txt style={{ fontFamily: fonts.mono, fontSize: 24 }}>{code[i] ?? ""}</Txt>
          </View>
        ))}
      </View>
      {error ? (
        <Txt v="small" c="negative" style={{ marginTop: space.md }} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
      <Button
        label={left > 0 ? `Resend code in ${left}s` : mode === "email" ? "Resend code" : "Sign in again for a new code"}
        variant="ghost"
        disabled={left > 0}
        onPress={() => {
          if (mode === "email") {
            void auth.resendVerification(email).catch(() => undefined);
            setLeft(30);
          } else router.replace("/account/sign-in");
        }}
        style={{ marginTop: space.lg }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  boxes: { flexDirection: "row", gap: space.sm, justifyContent: "space-between" },
  box: { flex: 1, aspectRatio: 0.82, maxHeight: 64, borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  hidden: { position: "absolute", opacity: 0, width: 1, height: 1 },
});
