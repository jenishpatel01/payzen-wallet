import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * The PAYZEN account session on this phone.
 *
 * The backend gives the native app its session token in the response body
 * (`X-PAYZEN-Client: mobile`). It is kept only in iOS Keychain / Android
 * Keystore, "this device only", and sent as `Authorization: Bearer`. Nothing
 * lives in the OS cookie jar, so signing out always removes the session from
 * the phone, even when the logout request can't reach the server.
 *
 * The device key is a random id for "is this a device you've used before"
 * checks. It identifies the install and authorises nothing on its own.
 *
 * Neither value is a wallet secret: recovery phrases live in the keyring.
 */
const SESSION_KEY = "pz.session";
const DEVICE_KEY = "pz.device";
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
export const nativeSessions = Platform.OS === "ios" || Platform.OS === "android";

export interface StoredSession {
  token: string;
  expiresAt: string;
  issuedAt: string;
}

let session: StoredSession | null = null;
let deviceKey: string | null = null;
let loaded = false;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{32}$/;

/** 24 random bytes as base64url (32 characters). */
export function newDeviceKey() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | (b[i + 1]! << 8) | b[i + 2]!;
    out += alphabet[(n >> 18) & 63]! + alphabet[(n >> 12) & 63]! + alphabet[(n >> 6) & 63]! + alphabet[n & 63]!;
  }
  return out;
}

/** Reads the session and device key from secure storage once per launch. */
export async function loadSession() {
  if (loaded || !nativeSessions) return session;
  try {
    const [raw, dk] = await Promise.all([SecureStore.getItemAsync(SESSION_KEY, OPTS), SecureStore.getItemAsync(DEVICE_KEY, OPTS)]);
    if (raw) {
      const s = JSON.parse(raw) as StoredSession;
      session = TOKEN_RE.test(s.token) && new Date(s.expiresAt).getTime() > Date.now() ? s : null;
      if (!session) await SecureStore.deleteItemAsync(SESSION_KEY, OPTS);
    }
    if (dk && DEVICE_RE.test(dk)) deviceKey = dk;
    else {
      deviceKey = newDeviceKey();
      await SecureStore.setItemAsync(DEVICE_KEY, deviceKey, OPTS);
    }
  } catch {
    // Unreadable storage (e.g. restored from another phone): start signed out with a fresh device key.
    session = null;
    deviceKey = deviceKey ?? newDeviceKey();
  }
  loaded = true;
  return session;
}

export const currentToken = () => (session && new Date(session.expiresAt).getTime() > Date.now() ? session.token : null);
export const currentDeviceKey = () => deviceKey;
export const sessionIssuedAt = () => (session ? new Date(session.issuedAt).getTime() : null);

export async function saveSession(s: { token: string; expiresAt: string }) {
  if (!nativeSessions || !TOKEN_RE.test(s.token)) return;
  session = { token: s.token, expiresAt: s.expiresAt, issuedAt: new Date().toISOString() };
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session), OPTS);
}

/** Removes the session from memory and secure storage. Never throws. */
export async function clearSession() {
  session = null;
  if (!nativeSessions) return;
  await SecureStore.deleteItemAsync(SESSION_KEY, OPTS).catch(() => undefined);
}

/** Test hook. */
export function __resetSessionStoreForTests() {
  session = null;
  deviceKey = null;
  loaded = false;
}
