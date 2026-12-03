import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useApp } from "@/store/app";
import { live } from "./live";
import * as P from "./preview";
import type { NetworkItem, Range } from "./types";

/**
 * Screen data hooks. In live mode they call the backend (cancellable via
 * react-query's AbortSignal); in preview mode they return the labelled fixtures.
 */
const useMode = () => useApp((s) => s.mode);
const fixture = <T,>(v: T) => async () => v;

export function useOverview() {
  const mode = useMode();
  const currency = useApp((s) => s.currency);
  return useQuery({
    queryKey: [mode, "overview", currency],
    queryFn: mode === "live" ? ({ signal }) => live.overview(currency, signal) : fixture(P.previewOverview(currency)),
    staleTime: 30_000,
  });
}

export function useHistory(range: Range, end: number | null) {
  const mode = useMode();
  const currency = useApp((s) => s.currency);
  return useQuery({
    queryKey: [mode, "history", currency, range, mode === "preview" ? end : null],
    queryFn: mode === "live" ? ({ signal }) => live.history(currency, range, signal) : fixture(P.previewSeries(range, end ?? 0)),
    enabled: mode === "live" || end !== null,
  });
}

export function useAssetHistory(symbol: string, range: Range, endPrice: number | null) {
  const mode = useMode();
  return useQuery({
    queryKey: [mode, "asset-history", symbol, range],
    queryFn: mode === "live" ? () => live.assetHistory() : fixture(P.previewSeries(range, endPrice ?? 1, symbol.charCodeAt(0))),
  });
}

export function useWallets() {
  const mode = useMode();
  return useQuery({ queryKey: [mode, "wallets"], queryFn: mode === "live" ? ({ signal }) => live.wallets(signal) : fixture(P.PREVIEW_WALLETS) });
}

export function useActivity() {
  const mode = useMode();
  return useInfiniteQuery({
    queryKey: [mode, "activity"],
    initialPageParam: undefined as string | undefined,
    queryFn: mode === "live" ? ({ pageParam, signal }) => live.activity(pageParam, signal) : fixture({ items: P.PREVIEW_TXS, nextCursor: null as string | null }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useTx(id: string) {
  const mode = useMode();
  return useQuery({
    queryKey: [mode, "tx", id],
    queryFn: mode === "live" ? ({ signal }) => live.tx(id, signal) : async () => P.PREVIEW_TXS.find((t) => t.id === id) ?? null,
    // Pending transactions are re-read from the chain (via the backend) until final.
    refetchInterval: (q) => (mode === "live" && q.state.data && q.state.data.status === "pending" ? 5000 : false),
  });
}

export function useNotifications() {
  const mode = useMode();
  return useQuery({ queryKey: [mode, "notifications"], queryFn: mode === "live" ? ({ signal }) => live.notifications(signal) : fixture(P.PREVIEW_NOTIFICATIONS) });
}

export function useContacts() {
  const mode = useMode();
  return useQuery({ queryKey: [mode, "contacts"], queryFn: mode === "live" ? ({ signal }) => live.contacts(signal) : fixture(P.PREVIEW_CONTACTS) });
}

export function usePayments() {
  const mode = useMode();
  const requests = useQuery({ queryKey: [mode, "requests"], queryFn: mode === "live" ? ({ signal }) => live.requests(signal) : fixture(P.PREVIEW_REQUESTS) });
  const links = useQuery({ queryKey: [mode, "links"], queryFn: mode === "live" ? ({ signal }) => live.links(signal) : fixture(P.PREVIEW_LINKS) });
  const recurring = useQuery({ queryKey: [mode, "recurring"], queryFn: mode === "live" ? ({ signal }) => live.recurring(signal) : fixture(P.PREVIEW_RECURRING) });
  return { requests, links, recurring };
}

export function useSecurity() {
  const mode = useMode();
  return useQuery({ queryKey: [mode, "security"], queryFn: mode === "live" ? ({ signal }) => live.security(signal) : fixture(P.PREVIEW_SECURITY) });
}

export function useProfile() {
  const mode = useMode();
  return useQuery({ queryKey: [mode, "profile"], queryFn: mode === "live" ? ({ signal }) => live.profile(signal) : fixture(P.PREVIEW_PROFILE) });
}

export function useNetworks() {
  const mode = useMode();
  return useQuery<NetworkItem[]>({
    queryKey: [mode, "networks"],
    queryFn:
      mode === "live"
        ? ({ signal }) => live.networks(signal)
        : fixture(
            ["Ethereum:ETH", "Base:ETH", "Arbitrum One:ETH", "Polygon:POL", "Solana:SOL", "Bitcoin:BTC"].map((s) => {
              const [name, sym] = s.split(":") as [string, string];
              return { id: name.split(" ")[0]!.toLowerCase(), name, family: name === "Solana" ? "solana" : name === "Bitcoin" ? "bitcoin" : "evm", isTestnet: false, transactable: false, nativeSymbol: sym };
            }),
          ),
  });
}

export function useInsights() {
  const mode = useMode();
  // No insights service exists in the backend yet; live mode shows none rather than invented ones.
  return useQuery({ queryKey: [mode, "insights"], queryFn: fixture(mode === "preview" ? P.PREVIEW_INSIGHTS : []) });
}
