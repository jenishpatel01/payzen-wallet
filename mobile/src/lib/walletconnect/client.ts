/**
 * Web build (QA preview only): WalletConnect isn't available. The iOS/Android
 * implementation lives in client.native.ts and has the same exports.
 */
export interface WcSession {
  topic: string;
  name: string;
  url: string;
  icon: string | null;
  chains: string[];
  expiry: number;
}

export const wcAvailable = false;
export async function initWalletConnect(): Promise<void> {}
export async function pair(_uri: string): Promise<void> {
  throw new Error("WalletConnect is only available in the iOS and Android app.");
}
export async function approveProposal(_id: number, _address: string, _chains: string[], _methods: string[]): Promise<string> {
  throw new Error("WalletConnect is only available in the iOS and Android app.");
}
export async function rejectProposal(_id: number): Promise<void> {}
export async function respond(_topic: string, _id: number, _result: unknown): Promise<void> {}
export async function respondError(_topic: string, _id: number, _kind: "rejected" | "unsupported" | "invalid", _message?: string): Promise<void> {}
export function activeSessions(): WcSession[] {
  return [];
}
export async function disconnect(_topic: string): Promise<void> {}
