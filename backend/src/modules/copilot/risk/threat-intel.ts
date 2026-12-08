import type { ThreatSignal } from "./types.js";

/**
 * Pluggable source of address reputation (scam, phishing, drainer lists).
 *
 * PAYZEN ships no threat data and no provider: the default reports "not configured", and the
 * analysis says so. A real provider is added by implementing this interface and binding it to
 * THREAT_INTEL_PROVIDER. Its statements are passed through with its name, never presented as
 * PAYZEN's own findings, and never used to block a transaction.
 */
export interface ThreatIntelProvider {
  /** Shown to the user next to every signal, e.g. "ExampleIntel". */
  readonly name: string;
  readonly configured: boolean;
  lookup(input: { networkId: string; family: string; addresses: string[] }): Promise<ThreatSignal[]>;
}

export const THREAT_INTEL_PROVIDER = Symbol("THREAT_INTEL_PROVIDER");

export class NoThreatIntelProvider implements ThreatIntelProvider {
  readonly name = "none";
  readonly configured = false;
  async lookup(): Promise<ThreatSignal[]> {
    return [];
  }
}

export type ThreatIntelStatus = { provider: string | null; status: "not_configured" | "checked" | "unavailable"; matches: number };

/** A slow or failing provider must not hold up or decide the review. */
export const THREAT_LOOKUP_TIMEOUT_MS = 2_000;

export async function lookupThreats(provider: ThreatIntelProvider, input: { networkId: string; family: string; addresses: string[] }) {
  if (!provider.configured) return { signals: [] as ThreatSignal[], status: { provider: null, status: "not_configured", matches: 0 } satisfies ThreatIntelStatus };
  let timer: NodeJS.Timeout | undefined;
  try {
    const signals = await Promise.race([
      provider.lookup(input),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), THREAT_LOOKUP_TIMEOUT_MS);
      }),
    ]);
    // Only statements about the addresses asked about are kept.
    const asked = new Set(input.addresses.map((a) => a.toLowerCase()));
    const relevant = signals.filter((s) => asked.has(s.address.toLowerCase()) && (s.confidence === "confirmed" || s.confidence === "suspected"));
    return { signals: relevant, status: { provider: provider.name, status: "checked", matches: relevant.length } satisfies ThreatIntelStatus };
  } catch {
    return { signals: [] as ThreatSignal[], status: { provider: provider.name, status: "unavailable", matches: 0 } satisfies ThreatIntelStatus };
  } finally {
    clearTimeout(timer);
  }
}
