import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useApp } from "@/store/app";
import { market } from "@/lib/api/endpoints";
import type { ChartRange } from "@/lib/api/types";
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

/**
 * Live market list. The same public data in preview mode, because there are no sample prices to show
 * instead. Fetched only while the Market view is open.
 */
export function useMarket(enabled: boolean) {
  const currency = useApp((s) => s.currency);
  return useQuery({ queryKey: ["market", currency], queryFn: ({ signal }) => market.coins(currency, { signal }), enabled, staleTime: 60_000, refetchInterval: 60_000 });
}

/** Background text and supply figures for one listed coin. */
export function useCoinProfile(id: string) {
  const currency = useApp((s) => s.currency);
  return useQuery({ queryKey: ["market-coin", id, currency], queryFn: ({ signal }) => market.coin(id, currency, { signal }), enabled: !!id, staleTime: 30 * 60_000 });
}

export function useCoinChart(id: string, range: ChartRange) {
  const currency = useApp((s) => s.currency);
  return useQuery({
    queryKey: ["market-chart", id, currency, range],
    queryFn: ({ signal }) => market.chart(id, currency, range, { signal }),
    enabled: !!id,
    staleTime: range === "1H" || range === "1D" ? 2 * 60_000 : 15 * 60_000,
    // The server couldn't reach the provider: ask again shortly instead of leaving an empty chart.
    refetchInterval: (q) => (q.state.data && !q.state.data.available ? 20_000 : false),
  });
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
