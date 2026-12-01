import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * Small key/value storage for NON-SECRET app preferences (theme, privacy
 * mode, favourites). Native: Keychain/Keystore via expo-secure-store (keeps
 * everything off plain disk). Web (QA preview only): localStorage.
 * Wallet secrets use src/lib/wallet/keyring.ts, never this module.
 */
const web = Platform.OS === "web";

export const prefsStorage = {
  getItem: async (key: string) => (web ? globalThis.localStorage?.getItem(key) ?? null : SecureStore.getItemAsync(key)),
  setItem: async (key: string, value: string) => {
    if (web) globalThis.localStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  },
  removeItem: async (key: string) => {
    if (web) globalThis.localStorage?.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  },
};
