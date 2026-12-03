import * as SecureStore from "expo-secure-store";
import { security } from "@/lib/api/endpoints";

/**
 * Links a WalletConnect session (topic) to its row in the account's
 * connected-apps list, so disconnecting here also updates Security Center.
 * Holds ids only: no keys, no request data.
 */
const KEY = "pz.wc.apps";

async function read(): Promise<Record<string, string>> {
  try {
    return JSON.parse((await SecureStore.getItemAsync(KEY)) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

export async function rememberAppRecord(topic: string, appId: string) {
  const m = await read();
  m[topic] = appId;
  await SecureStore.setItemAsync(KEY, JSON.stringify(m));
}

/** Marks the app disconnected in the account (best effort) and forgets the link. */
export async function forgetAppRecord(topic: string) {
  const m = await read();
  const id = m[topic];
  if (id) await security.disconnectApp(id).catch(() => undefined);
  delete m[topic];
  await SecureStore.setItemAsync(KEY, JSON.stringify(m));
}
