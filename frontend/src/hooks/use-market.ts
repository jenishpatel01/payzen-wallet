"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchChart, fetchCoin, useMarketStore, type Resource } from "@/lib/market/client";
import type { ChartPoint, ChartRange, CoinProfile, MarketData, TradeCurrency } from "@/lib/market/types";
import { usePrefs } from "@/lib/store/prefs";

const POLL_MS = 60_000;

/** Live snapshot of the whole catalogue, refreshed every minute while the tab is visible. */
export function useMarkets(currency?: TradeCurrency) {
  const pref = usePrefs((s) => s.tradeCurrency);
  const c = currency ?? pref;
  const res = useMarketStore((s) => s.markets[c]) ?? { status: "idle" as const };
  const load = useMarketStore((s) => s.loadMarkets);

  useEffect(() => {
    void load(c);
    const tick = () => {
      if (document.visibilityState === "visible") void load(c);
    };
    const id = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [c, load]);

  const byId = useMemo(() => new Map((res.data ?? []).map((m) => [m.id, m])), [res.data]);
  const refresh = useCallback(() => load(c, true), [c, load]);
  return { ...res, currency: c, byId, refresh };
}

export function useTrending() {
  const res = useMarketStore((s) => s.trending);
  const load = useMarketStore((s) => s.loadTrending);
  useEffect(() => {
    void load();
  }, [load]);
  return res;
}

/**
 * Fetch when `key` changes, aborting the previous request. "loading" is derived
 * from the key (no setState inside the effect body). Data from a previous key
 * in the same `group` stays visible while the next one loads (e.g. switching
 * chart range), but never across groups (e.g. a currency change).
 */
function useFetched<T>(key: string, group: string, run: (signal: AbortSignal) => Promise<{ data: T; asOf: string; stale: boolean }>) {
  const [nonce, setNonce] = useState(0);
  const reqKey = `${key}#${nonce}`;
  const [state, setState] = useState<Resource<T> & { reqKey?: string; group?: string }>({ status: "idle" });
  useEffect(() => {
    const ctl = new AbortController();
    run(ctl.signal)
      .then((env) => setState({ status: "ready", data: env.data, asOf: env.asOf, stale: env.stale, reqKey, group }))
      .catch((e: Error) => {
        if (e.name !== "AbortError") setState({ status: "error", error: e.message, reqKey, group });
      });
    return () => ctl.abort();
    // `run` closes over the same values `reqKey` encodes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey]);
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  const current = state.reqKey === reqKey;
  if (current) return { status: state.status, data: state.data, error: state.error, asOf: state.asOf, stale: state.stale, retry };
  const keep = state.group === group && state.data !== undefined;
  return { status: "loading" as const, data: keep ? state.data : undefined, error: undefined, asOf: keep ? state.asOf : undefined, stale: keep ? state.stale : undefined, retry };
}

export function useCoinDetail(id: string, currency: TradeCurrency) {
  return useFetched<{ market: MarketData; profile: CoinProfile }>(`${id}:${currency}`, `${id}:${currency}`, (signal) => fetchCoin(id, currency, signal));
}

export function useCoinChart(id: string, range: ChartRange, currency: TradeCurrency) {
  return useFetched<ChartPoint[]>(`${id}:${range}:${currency}`, `${id}:${currency}`, (signal) => fetchChart(id, range, currency, signal));
}
