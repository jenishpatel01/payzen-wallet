import "@/lib/polyfills";
import { validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { english, generateMnemonic, mnemonicToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { confirmWithDevice } from "./biometrics";

/**
 * On-device, non-custodial keyring (EVM, BIP-39 / BIP-44 m/44'/60'/0'/0/0).
 *
 * - The recovery phrase is generated here with a platform CSPRNG and stored
 *   ONLY in the OS secure enclave-backed store (iOS Keychain / Android
 *   Keystore), with "this device only" accessibility (never in iCloud/Google
 *   backups, never synced).
 * - Reading it requires the user to pass a biometric / passcode check. In a
 *   development or store build the Keychain item itself is bound to
 *   biometrics (requireAuthentication); Expo Go can't do that, so there the
 *   app-level LocalAuthentication check is the gate.
 * - It is never sent to the backend, logged, put in analytics, or kept in
 *   React state longer than a single signing operation.
 * - Only public addresses and signed transactions leave the device.
 */

const KEY = (walletId: string) => `pz.vault.${walletId}`;
const SUPPORTED = Platform.OS === "ios" || Platform.OS === "android";
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export class KeyringError extends Error {
  constructor(
    readonly code: "UNSUPPORTED_PLATFORM" | "AUTH_CANCELLED" | "NO_SECRET" | "INVALID_PHRASE",
    message: string,
  ) {
    super(message);
    this.name = "KeyringError";
  }
}

export const keyringSupported = SUPPORTED;

function assertSupported() {
  if (!SUPPORTED) throw new KeyringError("UNSUPPORTED_PLATFORM", "Wallet keys can only be created and used in the iOS or Android app.");
}

/** 12-word phrase (128-bit entropy). Returned to the caller for the backup screen only. */
export function createPhrase(): string[] {
  assertSupported();
  return generateMnemonic(english, 128).split(" ");
}

export function normalisePhrase(input: string) {
  return input.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isValidPhrase(input: string) {
  const p = normalisePhrase(input);
  const n = p.split(" ").length;
  return (n === 12 || n === 24) && validateMnemonic(p, wordlist);
}

/** Public EVM address for a phrase (no storage, no network). */
export function addressForPhrase(words: string[] | string) {
  const phrase = Array.isArray(words) ? words.join(" ") : normalisePhrase(words);
  return mnemonicToAccount(phrase).address;
}

export async function storePhrase(walletId: string, words: string[] | string, opts: { biometricBound: boolean }) {
  assertSupported();
  const phrase = Array.isArray(words) ? words.join(" ") : normalisePhrase(words);
  if (!isValidPhrase(phrase)) throw new KeyringError("INVALID_PHRASE", "That recovery phrase isn't valid.");
  await SecureStore.setItemAsync(KEY(walletId), phrase, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    requireAuthentication: opts.biometricBound && !inExpoGo,
    authenticationPrompt: "Unlock your PAYZEN wallet",
  });
}

export async function hasPhrase(walletId: string) {
  if (!SUPPORTED) return false;
  try {
    // Existence check without reading the secret where the platform allows it.
    return (await SecureStore.getItemAsync(KEY(walletId), { requireAuthentication: false })) !== null;
  } catch {
    // Biometric-bound items can't be read silently; their presence is implied by the error.
    return true;
  }
}

export async function deletePhrase(walletId: string) {
  if (!SUPPORTED) return;
  await SecureStore.deleteItemAsync(KEY(walletId));
}

/** Runs `fn` with a signing account after the user confirms on the device. The phrase is dropped afterwards. */
async function withAccount<R>(walletId: string, reason: string, fn: (account: ReturnType<typeof mnemonicToAccount>) => Promise<R>): Promise<R> {
  assertSupported();
  const auth = await confirmWithDevice(reason);
  if (!auth.ok) throw new KeyringError("AUTH_CANCELLED", auth.error === "user_cancel" ? "Signing cancelled." : "Couldn't confirm it's you, so nothing was signed.");
  let phrase: string | null = await SecureStore.getItemAsync(KEY(walletId), { authenticationPrompt: reason });
  if (!phrase) throw new KeyringError("NO_SECRET", "This wallet's keys aren't on this device. Import it with your recovery phrase.");
  try {
    return await fn(mnemonicToAccount(phrase));
  } finally {
    phrase = null;
  }
}

/** Reveal the phrase for an explicit "show recovery phrase" request (after device confirmation). */
export function revealPhrase(walletId: string) {
  return withAccount(walletId, "Show your recovery phrase", async () => {
    const p = await SecureStore.getItemAsync(KEY(walletId));
    return p ? p.split(" ") : [];
  });
}

/**
 * Signs an EVM transaction exactly as prepared by the backend (which verifies
 * the signed payload against the reviewed intent before broadcasting).
 */
export function signEvmTransaction(walletId: string, u: Record<string, unknown>) {
  return withAccount(walletId, "Confirm this transaction", async (account) => {
    if (String(u.from ?? "").toLowerCase() !== account.address.toLowerCase())
      throw new KeyringError("NO_SECRET", "This transaction is for a different account than the one on this device.");
    const base = { chainId: Number(u.chainId), to: u.to as Hex, value: BigInt(String(u.value ?? "0")), data: (u.data as Hex) ?? "0x", nonce: Number(u.nonce), gas: BigInt(String(u.gas)) };
    return u.type === "legacy"
      ? account.signTransaction({ ...base, type: "legacy", gasPrice: BigInt(String(u.gasPrice)) })
      : account.signTransaction({ ...base, type: "eip1559", maxFeePerGas: BigInt(String(u.maxFeePerGas)), maxPriorityFeePerGas: BigInt(String(u.maxPriorityFeePerGas)) });
  });
}

/** EIP-191 signature over a server challenge (proves address ownership; authorises nothing). */
export function signMessage(walletId: string, message: string) {
  return withAccount(walletId, "Prove you own this address", (account) => account.signMessage({ message }));
}
