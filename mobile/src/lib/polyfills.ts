/**
 * Must be imported before anything that generates keys (viem / @scure).
 * Hermes has no WebCrypto getRandomValues; expo-crypto provides a CSPRNG
 * backed by the platform (SecRandomCopyBytes / SecureRandom).
 */
import { getRandomValues } from "expo-crypto";

const g = globalThis as unknown as { crypto?: { getRandomValues?: unknown } };
if (!g.crypto) (g as { crypto: object }).crypto = {};
if (typeof g.crypto!.getRandomValues !== "function") {
  (g.crypto as { getRandomValues: typeof getRandomValues }).getRandomValues = getRandomValues;
}
