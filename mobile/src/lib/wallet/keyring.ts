import "@/lib/polyfills";
import { generateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { confirmWithDevice } from "./biometrics";
import { wipe } from "./chains/bytes";
import { addressesFromPhrase, deriveKey, isValidPhrase as validPhrase, normalisePhrase as normalise, seedFromPhrase, type Family } from "./chains/derive";
import { checkEvmCall, checkEvmIntent, checkEvmSwap, signEvm, signEvmMessage, signEvmTypedData, type EvmCallIntent } from "./chains/evm";
import { IntentMismatchError, type TransferIntent } from "./chains/intent";
import { checkSolanaIntent, signSolana, signSolanaMessage } from "./chains/solana";
import { checkTronIntent, signTron, signTronMessage } from "./chains/tron";

/**
 * On-device, non-custodial keyring for EVM, Solana and TRON (one BIP-39 phrase;
 * derivation paths in chains/derive.ts).
 *
 * - The recovery phrase is generated here with a platform CSPRNG and stored
 *   ONLY in iOS Keychain / Android Keystore with "this device only"
 *   accessibility (never in iCloud/Google backups, never synced).
 * - Reading it requires the user to pass a biometric / passcode check. In a
 *   development or store build the Keychain item itself is bound to
 *   biometrics (requireAuthentication); Expo Go can't do that, so there the
 *   app-level LocalAuthentication check is the gate.
 * - Before asking for that check, the transaction the server prepared is
 *   decoded and compared with what the user reviewed (chains/*.ts). A mismatch
 *   refuses to sign.
 * - Keys are derived for one signature and wiped. The phrase is never sent to
 *   the backend, logged, put in analytics, or kept in React state.
 * - Only public addresses and signed transactions leave the device.
 */

const KEY = (walletId: string) => `pz.vault.${walletId}`;
/** Non-secret marker: "this wallet's vault exists on this phone" (so checking never reads the phrase). */
const MARKER = (walletId: string) => `pz.vault.${walletId}.present`;
const SUPPORTED = Platform.OS === "ios" || Platform.OS === "android";
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export type { Family, TransferIntent };
export { IntentMismatchError };

export class KeyringError extends Error {
  constructor(
    readonly code: "UNSUPPORTED_PLATFORM" | "AUTH_CANCELLED" | "NO_SECRET" | "INVALID_PHRASE" | "KEYS_INVALIDATED",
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
  return generateMnemonic(wordlist, 128).split(" ");
}

export const normalisePhrase = normalise;
export const isValidPhrase = validPhrase;

/** Public addresses for every family (no storage, no network). */
export function addressesForPhrase(words: string[] | string): Record<Family, string> {
  return addressesFromPhrase(Array.isArray(words) ? words.join(" ") : words);
}

/** Public EVM address for a phrase. */
export const addressForPhrase = (words: string[] | string) => addressesForPhrase(words).evm;

export async function storePhrase(walletId: string, words: string[] | string, opts: { biometricBound: boolean }) {
  assertSupported();
  const phrase = Array.isArray(words) ? words.join(" ") : normalisePhrase(words);
  if (!isValidPhrase(phrase)) throw new KeyringError("INVALID_PHRASE", "That recovery phrase isn't valid.");
  await SecureStore.setItemAsync(KEY(walletId), phrase, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    requireAuthentication: opts.biometricBound && !inExpoGo,
    authenticationPrompt: "Unlock your PAYZEN wallet",
  });
  await SecureStore.setItemAsync(MARKER(walletId), "1", { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

/** True when this wallet's keys are on this phone. Never reads the phrase. */
export async function hasPhrase(walletId: string) {
  if (!SUPPORTED) return false;
  return (await SecureStore.getItemAsync(MARKER(walletId)).catch(() => null)) === "1";
}

export async function deletePhrase(walletId: string) {
  if (!SUPPORTED) return;
  await SecureStore.deleteItemAsync(KEY(walletId));
  await SecureStore.deleteItemAsync(MARKER(walletId));
}

/** Confirms on the device, then reads the phrase once. */
async function readPhrase(walletId: string, reason: string): Promise<string> {
  assertSupported();
  const auth = await confirmWithDevice(reason);
  if (!auth.ok) throw new KeyringError("AUTH_CANCELLED", auth.error === "user_cancel" ? "Cancelled. Nothing was signed." : "Couldn't confirm it's you, so nothing was signed.");
  let phrase: string | null;
  try {
    phrase = await SecureStore.getItemAsync(KEY(walletId), { authenticationPrompt: reason });
  } catch {
    // Biometric-bound items become unreadable when the phone's enrolled biometrics change (OS behaviour).
    throw new KeyringError("KEYS_INVALIDATED", "Your phone's Face ID or fingerprint settings changed, so it locked this wallet's keys. Restore the wallet with your recovery phrase.");
  }
  if (!phrase) throw new KeyringError("NO_SECRET", "This wallet's keys aren't on this phone. Import it with your recovery phrase.");
  return phrase;
}

/** Runs `fn` with one derived key, then wipes the key and seed. */
async function withKey<R>(walletId: string, family: Family, reason: string, expectedAddress: string, fn: (secret: Uint8Array) => R | Promise<R>): Promise<R> {
  const seed = seedFromPhrase(await readPhrase(walletId, reason));
  const key = deriveKey(seed, family);
  wipe(seed);
  try {
    const same = family === "evm" ? key.address.toLowerCase() === expectedAddress.toLowerCase() : key.address === expectedAddress;
    if (!same) throw new KeyringError("NO_SECRET", "This transaction is for a different account than the one on this phone.");
    return await fn(key.secret);
  } finally {
    wipe(key.secret);
  }
}

/** Public addresses of a stored wallet (after device confirmation), e.g. to add missing chain accounts. */
export async function storedAddresses(walletId: string, reason: string) {
  return addressesFromPhrase(await readPhrase(walletId, reason));
}

/** Removes this wallet's keys from the phone after device confirmation. Funds stay on-chain. */
export async function removeFromPhone(walletId: string) {
  assertSupported();
  const auth = await confirmWithDevice("Remove this wallet's keys from this phone");
  if (!auth.ok) throw new KeyringError("AUTH_CANCELLED", "Cancelled. Nothing was removed.");
  await deletePhrase(walletId);
}

/** Reveal the phrase for an explicit "show recovery phrase" request (after device confirmation). */
export async function revealPhrase(walletId: string) {
  return (await readPhrase(walletId, "Show your recovery phrase")).split(" ");
}

/** Checks the prepared transaction against the review. Throws IntentMismatchError; needs no keys. */
export function checkIntent(unsigned: Record<string, unknown>, intent: TransferIntent) {
  if (intent.family === "evm") checkEvmIntent(unsigned, intent);
  else if (intent.family === "solana") checkSolanaIntent(unsigned, intent);
  else checkTronIntent(unsigned, intent);
}

/**
 * Signs a transaction prepared by the backend, after checking it says exactly
 * what the user reviewed. The backend verifies the signed payload against the
 * same intent again before broadcasting.
 */
export async function signPrepared(walletId: string, unsigned: Record<string, unknown>, intent: TransferIntent): Promise<string> {
  checkIntent(unsigned, intent);
  return withKey(walletId, intent.family, "Confirm this transaction", intent.from, (secret) => {
    if (intent.family === "evm") return signEvm(secret, unsigned);
    if (intent.family === "solana") return signSolana(secret, unsigned);
    return signTron(secret, unsigned);
  });
}

/** Signs a reviewed EVM contract call (e.g. revoking an approval) after checking target, calldata and value. */
export async function signEvmCall(walletId: string, unsigned: Record<string, unknown>, intent: EvmCallIntent): Promise<string> {
  checkEvmCall(unsigned, intent);
  return withKey(walletId, "evm", "Confirm this transaction", intent.from, (secret) => signEvm(secret, unsigned));
}

/** Signs a provider-built swap after checking account, chain, contract and value against the quote. */
export async function signEvmSwap(walletId: string, unsigned: Record<string, unknown>, intent: Parameters<typeof checkEvmSwap>[1]): Promise<string> {
  checkEvmSwap(unsigned, intent);
  return withKey(walletId, "evm", "Confirm this swap", intent.from, (secret) => signEvm(secret, unsigned));
}

/** A connected app's personal_sign request (EVM), after the user read the message. */
export function signAppMessage(walletId: string, address: string, message: string | { raw: `0x${string}` }) {
  return withKey(walletId, "evm", "Sign this message", address, (secret) => signEvmMessage(secret, message));
}

/** A connected app's eth_signTypedData_v4 request, after the user reviewed it. */
export function signAppTypedData(walletId: string, address: string, data: Parameters<typeof signEvmTypedData>[1]) {
  return withKey(walletId, "evm", "Sign this request", address, (secret) => signEvmTypedData(secret, data));
}

/** Ownership proof over a server challenge (authorises nothing). Format per family as the backend expects. */
export function signMessage(walletId: string, family: Family, address: string, message: string) {
  return withKey(walletId, family, "Prove you own this address", address, (secret) => {
    if (family === "evm") return signEvmMessage(secret, message);
    if (family === "solana") return signSolanaMessage(secret, message);
    return signTronMessage(secret, message);
  });
}
