import * as LocalAuthentication from "expo-local-authentication";
import { Platform } from "react-native";

export interface BiometricSupport {
  available: boolean;
  enrolled: boolean;
  kinds: ("face" | "fingerprint" | "iris")[];
}

export async function biometricSupport(): Promise<BiometricSupport> {
  if (Platform.OS === "web") return { available: false, enrolled: false, kinds: [] };
  const [available, enrolled, types] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
    LocalAuthentication.supportedAuthenticationTypesAsync(),
  ]);
  const T = LocalAuthentication.AuthenticationType;
  const kinds = types.map((t) => (t === T.FACIAL_RECOGNITION ? "face" : t === T.IRIS ? "iris" : "fingerprint")) as BiometricSupport["kinds"];
  return { available, enrolled, kinds };
}

/**
 * Asks the OS to verify the user (biometrics, falling back to device passcode).
 * Returns false when cancelled or unavailable; never throws.
 */
export async function confirmWithDevice(reason: string): Promise<{ ok: boolean; error?: string }> {
  if (Platform.OS === "web") return { ok: false, error: "not_available" };
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: "Cancel", disableDeviceFallback: false });
    return r.success ? { ok: true } : { ok: false, error: r.error };
  } catch {
    return { ok: false, error: "unknown" };
  }
}

export const biometricLabel = (s: BiometricSupport) => (s.kinds.includes("face") ? (Platform.OS === "ios" ? "Face ID" : "Face unlock") : s.kinds.includes("fingerprint") ? (Platform.OS === "ios" ? "Touch ID" : "Fingerprint") : "Device passcode");
