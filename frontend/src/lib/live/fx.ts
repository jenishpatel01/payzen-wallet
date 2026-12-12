"use client";

import { create } from "zustand";
import { api } from "@/lib/api/client";
import type { FiatCurrency } from "@/lib/currencies";

export interface FxRateDto {
  currency: FiatCurrency;
  /** 1 USD = rate units of currency, as an exact decimal string */
  rate: string;
  source: string;
  asOf: string;
  stale: boolean;
}

interface FxState {
  status: "idle" | "loading" | "ready" | "error";
  rates: Partial<Record<FiatCurrency, FxRateDto>>;
  unavailable: FiatCurrency[];
  loadedAt: number;
  load: (force?: boolean) => Promise<void>;
}

const RELOAD_MS = 5 * 60_000;

/**
 * Live exchange rates (backend /fx/rates, provider-sourced with time and staleness).
 * A currency without a rate is not converted: values stay in USD and say so.
 */
export const useFx = create<FxState>((set, get) => ({
  status: "idle",
  rates: {},
  unavailable: [],
  loadedAt: 0,
  load: async (force = false) => {
    const s = get();
    if (s.status === "loading" || (!force && s.status === "ready" && Date.now() - s.loadedAt < RELOAD_MS)) return;
    set({ status: "loading" });
    try {
      const body = await api.get<{ base: string; rates: FxRateDto[]; unavailable: FiatCurrency[] }>("/fx/rates?base=USD");
      set({ status: "ready", rates: Object.fromEntries(body.rates.map((r) => [r.currency, r])), unavailable: body.unavailable, loadedAt: Date.now() });
    } catch {
      set({ status: "error", loadedAt: Date.now() });
    }
  },
}));

/** The live USD→currency rate as a number for display scaling, or null when there is none. */
export function liveRate(currency: FiatCurrency): number | null {
  if (currency === "USD") return 1;
  const r = useFx.getState().rates[currency];
  return r ? Number(r.rate) : null;
}
