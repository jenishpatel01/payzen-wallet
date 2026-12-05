import { simulatedProvider } from "./simulated-provider";
import type { OnRampProvider } from "./types";

/**
 * Selects the on-ramp provider. Only the simulator ships today.
 *
 * To connect a real provider (one licensed for crypto purchases and Apple Pay
 * in the user's jurisdiction): implement `OnRampProvider` as a thin client of
 * PAYZEN backend endpoints (quote, order, status, Apple Pay merchant
 * validation), register it here, and set NEXT_PUBLIC_ONRAMP_PROVIDER to its id.
 * Provider credentials live only on the backend.
 */
const PROVIDERS: Record<string, OnRampProvider> = { simulated: simulatedProvider };

export function getOnRampProvider(): OnRampProvider {
  const id = process.env.NEXT_PUBLIC_ONRAMP_PROVIDER ?? "simulated";
  return PROVIDERS[id] ?? simulatedProvider;
}

export * from "./types";
