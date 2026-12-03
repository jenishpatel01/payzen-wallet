import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "@/lib/api/client";
import { clearSession } from "@/lib/api/session-store";
import { auth } from "@/lib/api/endpoints";
import { resetTokenFromInput as tokenFromInput } from "@/lib/links";
import { useSession } from "@/store/session";
import { space } from "@/theme";
import { Button, Field, Notice, Screen, Txt } from "@/components/ui";

const strength = (pw: string) => [pw.length >= 10, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;

/**
 * Set a new password with the emailed reset link. Opened from the link
 * (payzen://account/reset?token=…) or by pasting it. Resetting signs out every
 * session, and never touches wallet keys, which only exist on the phone.
 */
export default function ResetPassword() {
  const params = useLocalSearchParams<{ token?: string }>();
  const qc = useQueryClient();
  const setSignedOut = useSession((s) => s.setSignedOut);
  const [link, setLink] = useState(params.token ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const token = tokenFromInput(link);
  const s = strength(password);

  const submit = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      await auth.resetPassword({ token, password });
      // Every session was revoked server-side, including this phone's.
      await clearSession();
      setSignedOut();
      qc.clear();
      setPassword("");
      setConfirm("");
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError && e.code === "WEAK_PASSWORD" ? e.message : e instanceof ApiError && (e.code === "INVALID_CODE" || e.code === "INVALID_TOKEN") ? "This reset link is invalid or has expired. Request a new one." : errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  if (done)
    return (
      <Screen title="Password reset" footer={<Button label="Sign in" onPress={() => router.replace("/account/sign-in")} />}>
        <Notice tone="info" title="Your password was changed">
          Every device was signed out. Sign in with your new password. Your wallets and their keys on this phone are unchanged.
        </Notice>
      </Screen>
    );

  return (
    <Screen title="New password" footer={<Button label="Set new password" onPress={submit} loading={loading} disabled={!token || s < 4 || password !== confirm} />}>
      <View style={{ gap: space.lg }}>
        {params.token ? null : <Field label="Reset link from the email" value={link} onChangeText={setLink} placeholder="https://…/reset-password?token=…" autoCapitalize="none" autoCorrect={false} error={link && !token ? "That doesn't look like a PAYZEN reset link." : null} />}
        <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" textContentType="newPassword" hint="10+ characters with upper and lower case, a number and a symbol" />
        <Field label="Repeat new password" value={confirm} onChangeText={setConfirm} secureTextEntry autoComplete="new-password" textContentType="newPassword" error={confirm && confirm !== password ? "The passwords don't match." : null} />
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
      <Txt v="small" c="textSecondary" style={{ marginTop: space.xl }}>
        Resetting signs you out everywhere. It doesn't affect your wallets: they're restored with your recovery phrase, which PAYZEN never has.
      </Txt>
    </Screen>
  );
}
