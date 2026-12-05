"use client";

import { create } from "zustand";
import type { ChartPoint, ChartRange, CoinProfile, MarketData, MarketEnvelope, TradeCurrency } from "./types";

/**
 * Browser side of the market-data layer. The browser only ever talks to
 * PAYZEN's own /api/market routes (same origin); the provider and any API
 * key stay on the server.
 */

export class MarketFetchError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<MarketEnvelope<T>> {
  let res: Response;
  try {
    res = await fetch(path, { signal, headers: { accept: "application/json" } });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new MarketFetchError("OFFLINE", "You appear to be offline. Market data will load when you reconnect.");
  }
  const body = (await res.json().catch(() => null)) as (MarketEnvelope<T> & { error?: { code: string; message: string } }) | null;
  if (!res.ok || !body || body.error) throw new MarketFetchError(body?.error?.code ?? "PROVIDER_ERROR", body?.error?.message ?? "Market data is unavailable right now.");
  return body;
}

export const fetchMarkets = (c: TradeCurrency, signal?: AbortSignal) => getJson<MarketData[]>(`/api/market/coins?currency=${c}`, signal);
export const fetchCoin = (id: string, c: TradeCurrency, signal?: AbortSignal) => getJson<{ market: MarketData; profile: CoinProfile }>(`/api/market/coins/${encodeURIComponent(id)}?currency=${c}`, signal);
export const fetchChart = (id: string, range: ChartRange, c: TradeCurrency, signal?: AbortSignal) => getJson<ChartPoint[]>(`/api/market/coins/${encodeURIComponent(id)}/chart?range=${range}&currency=${c}`, signal);
export const fetchTrending = (signal?: AbortSignal) => getJson<string[]>("/api/market/trending", signal);

export interface Resource<T> {
  status: "idle" | "loading" | "ready" | "error";
  data?: T;
  error?: string;
  asOf?: string;
  stale?: boolean;
}

interface MarketStore {
  markets: Partial<Record<TradeCurrency, Resource<MarketData[]>>>;
  trending: Resource<string[]>;
  loadMarkets: (c: TradeCurrency, force?: boolean) => Promise<void>;
  loadTrending: () => Promise<void>;
}

const FRESH_MS = 55_000;
const inflight = new Map<string, Promise<void>>();

export const useMarketStore = create<MarketStore>()((set, get) => ({
  markets: {},
  trending: { status: "idle" },
  loadMarkets: (c, force = false) => {
    const cur = get().markets[c];
    if (!force && cur?.status === "ready" && cur.asOf && Date.now() - new Date(cur.asOf).getTime() < FRESH_MS) return Promise.resolve();
    const key = `m:${c}`;
    const existing = inflight.get(key);
    if (existing) return existing;
    // Keep showing the last good data while refreshing; only show a loading state the first time.
    if (!cur?.data) set((s) => ({ markets: { ...s.markets, [c]: { status: "loading" } } }));
    const p = fetchMarkets(c)
      .then((env) => set((s) => ({ markets: { ...s.markets, [c]: { status: "ready", data: env.data, asOf: env.asOf, stale: env.stale } } })))
      .catch((e: Error) =>
        set((s) => {
          const prev = s.markets[c];
          // A failed background refresh keeps the old data, marked stale; a failed first load is an error.
          return { markets: { ...s.markets, [c]: prev?.data ? { ...prev, stale: true } : { status: "error", error: e.message } } };
        }),
      )
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  },
  loadTrending: () => {
    if (get().trending.status === "ready" || inflight.has("t")) return inflight.get("t") ?? Promise.resolve();
    set({ trending: { status: "loading" } });
    const p = fetchTrending()
      .then((env) => set({ trending: { status: "ready", data: env.data, asOf: env.asOf, stale: env.stale } }))
      .catch((e: Error) => set({ trending: { status: "error", error: e.message } }))
      .finally(() => inflight.delete("t"));
    inflight.set("t", p);
    return p;
  },
}));
