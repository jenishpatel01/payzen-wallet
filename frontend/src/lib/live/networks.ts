import { NETWORKS } from "@/lib/data/catalog";
import type { NetworkDto } from "@/lib/api/types";
import type { NetworkId } from "@/lib/types";

/**
 * Backend networks (e.g. "ethereum-sepolia", key "ethereum") map onto the
 * web's network ids by their `key`, so logos and styling keep working.
 * In live mode the display names switch to the backend's (e.g.
 * "Ethereum Sepolia") so nobody mistakes a testnet for mainnet.
 */
const KEY_TO_WEB: Record<string, NetworkId> = {
  ethereum: "ethereum",
  base: "base",
  arbitrum: "arbitrum",
  optimism: "optimism",
  polygon: "polygon",
  bsc: "bnb",
  solana: "solana",
  bitcoin: "bitcoin",
};

export const webNetworkId = (key: string): NetworkId | null => KEY_TO_WEB[key] ?? null;

/** The backend network a web id refers to in live mode (the transactable testnet), if any. */
export function backendNetworkFor(web: NetworkId, networks: NetworkDto[]) {
  return networks.find((n) => n.transactable && KEY_TO_WEB[n.key] === web) ?? null;
}

let applied = false;

/** Relabel the shared network catalogue with the backend's names (live mode only, once per page load). */
export function applyLiveNetworkNames(networks: NetworkDto[]) {
  if (applied) return;
  for (const n of networks) {
    if (!n.transactable) continue;
    const id = KEY_TO_WEB[n.key];
    if (id && NETWORKS[id]) NETWORKS[id] = { ...NETWORKS[id], name: n.name, shortName: n.isTestnet ? `${NETWORKS[id].shortName} TEST` : NETWORKS[id].shortName };
  }
  applied = true;
}
