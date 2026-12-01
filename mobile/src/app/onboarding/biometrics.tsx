import { useEffect, useState } from "react";
import { View } from "react-native";
import { Redirect, router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Fingerprint } from "lucide-react-native";
import { ApiError, errorMessage } from "@/lib/api/client";
import { wallets as walletsApi } from "@/lib/api/endpoints";
import { haptic } from "@/lib/haptics";
import { addressForPhrase, storePhrase } from "@/lib/wallet/keyring";
import { biometricLabel, biometricSupport, confirmWithDevice, type BiometricSupport } from "@/lib/wallet/biometrics";
import { useApp } from "@/store/app";
import { useOnboarding } from "@/store/session";
import { space, useTheme } from "@/theme";
import { Button, Notice, Screen, Txt } from "@/components/ui";

/**
 * Biometric setup, then the finish:
 *  1. derive the PUBLIC address on-device,
 *  2. register only that address with PAYZEN,
 *  3. store the phrase in the secure store under the new wallet id,
 *  4. wipe the phrase from memory.
 */
export default function Biometrics() {
  const { c } = useTheme();
  const qc = useQueryClient();
  const { words, walletName, imported, wipe } = useOnboarding();
  const setApp = useApp((s) => s.set);
  const setMode = useApp((s) => s.setMode);
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    biometricSupport().then(setSupport).catch(() => setSupport({ available: false, enrolled: false, kinds: [] }));
  }, []);

  if (!words) return <Redirect href="/onboarding/create" />;
  const label = support ? biometricLabel(support) : "Biometrics";
  const canBio = !!support?.available && !!support.enrolled;

  const finish = async (useBiometrics: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (useBiometrics) {
        const ok = await confirmWithDevice(`Use ${label} for PAYZEN`);
        if (!ok.ok) {
          setBusy(false);
          return;
        }
      }
      const address = addressForPhrase(words);
      let walletId: string;
      try {
        const w = await walletsApi.create({ name: walletName.trim() || "Main Wallet", kind: imported ? "SELF_CUSTODY_IMPORTED" : "SELF_CUSTODY_CREATED", connector: "payzen-mobile", backupConfirmed: true, accounts: [{ family: "EVM", address }] });
        walletId = w.id;
      } catch (e) {
        // Importing on a new phone: the address is already registered to this account.
        if (e instanceof ApiError && e.code === "CONFLICT") {
          const existing = (await walletsApi.list()).find((w) => w.accounts.some((a) => a.address.toLowerCase() === address.toLowerCase()));
          if (!existing) throw e;
          walletId = existing.id;
        } else throw e;
      }
      await storePhrase(walletId, words, { biometricBound: useBiometrics });
      wipe();
      setApp({ activeWalletId: walletId, biometricLock: useBiometrics });
      setMode("live");
      haptic.success();
      void qc.invalidateQueries();
      router.replace("/onboarding/done");
    } catch (e) {
      setError(e instanceof ApiError ? errorMessage(e) : (e as Error).message || "Couldn't finish setting up. Your phrase was not saved.");
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="Protect your wallet"
      nav={busy ? "none" : "back"}
      footer={
        <>
          {canBio ? <Button label={`Use ${label}`} icon={<Fingerprint size={18} color={c.onAccent} />} onPress={() => finish(true)} loading={busy} /> : null}
          <Button label={canBio ? "Use device passcode only" : "Continue with device passcode"} variant={canBio ? "ghost" : "primary"} onPress={() => finish(false)} disabled={busy} />
        </>
      }
    >
      <View style={{ alignItems: "center", gap: space.lg, paddingVertical: space.xxl }}>
        <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: c.accentSoft, alignItems: "center", justifyContent: "center" }}>
          <Fingerprint size={42} color={c.accent} />
        </View>
        <Txt v="title2" center>
          Confirm transactions with {label}
        </Txt>
        <Txt v="body" c="textSecondary" center style={{ maxWidth: 320 }}>
          Your keys stay locked in the phone's secure hardware. {label} unlocks them only when you approve a transaction.
        </Txt>
      </View>
      {support && !canBio ? <Notice tone="info">{support.available ? `Set up ${label} in your phone's settings to use it here. Your device passcode will protect your wallet meanwhile.` : "This device has no biometrics, so your passcode protects your wallet."}</Notice> : null}
      {error ? (
        <View style={{ marginTop: space.lg }}>
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}
    </Screen>
  );
}
