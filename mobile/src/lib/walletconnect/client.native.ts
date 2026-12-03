import "@walletconnect/react-native-compat";
import { Core } from "@walletconnect/core";
import { WalletKit, type IWalletKit, type WalletKitTypes } from "@reown/walletkit";
import { buildApprovedNamespaces, getSdkError } from "@walletconnect/utils";
import { router } from "expo-router";
import { API_URL } from "@/lib/api/client";
import { useWalletConnect, type PendingProposal } from "@/store/walletconnect";
import { WC_PROJECT_ID, wcConfigured } from "./config";
import { isPairingUri, WC_EVENTS, WC_METHODS } from "./policy";
import type { WcSession } from "./client";

/**
 * PAYZEN as a WalletConnect wallet (Reown WalletKit).
 *
 * The SDK keeps relay session keys in AsyncStorage; those keys let a connected
 * app SEND REQUESTS to this phone, nothing more. Every request is reviewed in
 * the app, checked, and signed only after Face ID / fingerprint / passcode.
 * Wallet keys never touch the SDK.
 */
export type { WcSession };
export const wcAvailable = wcConfigured;

let kit: IWalletKit | null = null;
let starting: Promise<IWalletKit> | null = null;

const verifyOf = (ctx: WalletKitTypes.SessionProposal["verifyContext"] | undefined): PendingProposal["verify"] => ({
  origin: ctx?.verified?.origin ?? null,
  validation: (ctx?.verified?.validation as PendingProposal["verify"]["validation"]) ?? "UNKNOWN",
  isScam: !!ctx?.verified?.isScam,
});

async function getKit(): Promise<IWalletKit> {
  if (kit) return kit;
  if (!wcConfigured) throw new Error("WalletConnect isn't configured in this build.");
  starting ??= (async () => {
    const core = new Core({ projectId: WC_PROJECT_ID });
    const k = await WalletKit.init({
      core,
      metadata: { name: "PAYZEN", description: "PAYZEN non-custodial wallet (test networks)", url: API_URL || "https://walletconnect.com", icons: [] },
    });
    k.on("session_proposal", (p) => {
      useWalletConnect.getState().setProposal({ id: p.id, params: p.params as PendingProposal["params"], verify: verifyOf(p.verifyContext) });
      router.push("/walletconnect/proposal");
    });
    k.on("session_request", (e) => {
      const session = k.getActiveSessions()[e.topic];
      const peer = session?.peer.metadata ?? { name: "Unknown app", url: "" };
      // One review screen: later requests queue behind the one being reviewed.
      const queued = useWalletConnect.getState().requests.length > 0;
      useWalletConnect.getState().pushRequest({ id: e.id, topic: e.topic, chainId: e.params.chainId, method: e.params.request.method, params: e.params.request.params, peer, verify: verifyOf(e.verifyContext) });
      if (!queued) router.push("/walletconnect/request");
    });
    kit = k;
    return k;
  })();
  try {
    return await starting;
  } finally {
    starting = null;
  }
}

export async function initWalletConnect() {
  if (wcConfigured) await getKit();
}

export async function pair(uri: string) {
  if (!isPairingUri(uri)) throw new Error("That isn't a WalletConnect pairing code.");
  await (await getKit()).pair({ uri: uri.trim() });
}

/** Approves with ONE account on the chosen testnet chains and PAYZEN's three methods. */
export async function approveProposal(id: number, address: string, chains: string[], methods: string[]) {
  const k = await getKit();
  const proposal = useWalletConnect.getState().proposal;
  if (!proposal || proposal.id !== id) throw new Error("This connection request is no longer pending.");
  const allowed = methods.filter((m) => (WC_METHODS as readonly string[]).includes(m));
  const namespaces = buildApprovedNamespaces({
    proposal: { ...(proposal.params as unknown as WalletKitTypes.SessionProposal["params"]), id } as never,
    supportedNamespaces: { eip155: { chains, methods: allowed, events: [...WC_EVENTS], accounts: chains.map((c) => `${c}:${address}`) } },
  });
  const session = await k.approveSession({ id, namespaces });
  useWalletConnect.getState().setProposal(null);
  return session.topic;
}

export async function rejectProposal(id: number) {
  const k = await getKit();
  await k.rejectSession({ id, reason: getSdkError("USER_REJECTED") });
  useWalletConnect.getState().setProposal(null);
}

export async function respond(topic: string, id: number, result: unknown) {
  await (await getKit()).respondSessionRequest({ topic, response: { id, jsonrpc: "2.0", result } });
  useWalletConnect.getState().shiftRequest(id);
}

export async function respondError(topic: string, id: number, kind: "rejected" | "unsupported" | "invalid", message?: string) {
  const error = kind === "rejected" ? getSdkError("USER_REJECTED") : kind === "unsupported" ? getSdkError("UNSUPPORTED_METHODS") : { code: -32602, message: message ?? "Invalid request" };
  await (await getKit()).respondSessionRequest({ topic, response: { id, jsonrpc: "2.0", error } });
  useWalletConnect.getState().shiftRequest(id);
}

export function activeSessions(): WcSession[] {
  if (!kit) return [];
  return Object.values(kit.getActiveSessions()).map((s) => ({
    topic: s.topic,
    name: s.peer.metadata.name,
    url: s.peer.metadata.url,
    icon: s.peer.metadata.icons?.[0] ?? null,
    chains: Object.values(s.namespaces).flatMap((n) => n.chains ?? []),
    expiry: s.expiry,
  }));
}

export async function disconnect(topic: string) {
  await (await getKit()).disconnectSession({ topic, reason: getSdkError("USER_DISCONNECTED") });
}
