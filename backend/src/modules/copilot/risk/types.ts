/**
 * Transaction risk engine: facts in, explained indicators out.
 *
 * Copilot collects facts (decoded calldata, on-chain code, the user's own history). Each rule in
 * rules.ts looks at those facts and returns indicators that say what was found, on what basis,
 * and what to do. The engine never blocks a transaction and never says one is safe.
 */

export type Severity = "info" | "low" | "medium" | "high" | "critical";
export type RiskLevel = "low" | "medium" | "high" | "critical";
/** verified: derived from data PAYZEN checked · heuristic: a pattern that is often, not always, a problem */
export type Basis = "verified" | "heuristic";

export interface RiskIndicator {
  code: string;
  severity: Severity;
  basis: Basis;
  /** What was found and why it matters. */
  message: string;
  /** Rule that produced it, e.g. "permission.grant" or "provider:<name>". */
  rule: string;
  /** What the user can do about it. */
  recommendation?: string;
}

export type PermissionKind = "erc20_allowance" | "operator_all" | "permit" | "permit2_allowance";

export interface PermissionFact {
  kind: PermissionKind;
  token: string | null;
  spender: string;
  amount: string | null;
  unlimited: boolean;
  /** True when the call removes this permission (amount 0, approved = false, Permit2 lockdown). */
  revokes: boolean;
  /** Permit2 allowances: unix seconds. */
  expiration?: number;
}

/** A threat-intelligence provider's statement about an address. */
export interface ThreatSignal {
  address: string;
  /** Provider's category, passed through unchanged (e.g. "phishing", "drainer"). */
  category: string;
  /** confirmed: the provider lists it as malicious · suspected: the provider flags it as possibly malicious */
  confidence: "confirmed" | "suspected";
  description: string;
  reference: string | null;
}

export interface RiskFacts {
  family: "EVM" | "SOLANA" | "TRON" | "BITCOIN";
  network: { id: string; name: string; isTestnet: boolean };
  action: "native_transfer" | "token_transfer" | "token_approval" | "nft_operator_approval" | "permit_signature" | "contract_call";
  /** Contract called, or the destination of a plain transfer. */
  to: string;
  /** Where value or permission ends up: the transfer recipient or the spender. */
  recipient: string;
  decodedFunction: string | null;
  /** Contract call whose calldata couldn't be decoded. */
  undecodedCall: boolean;
  permissions: PermissionFact[];
  /** null when it couldn't be checked (RPC unavailable, or not applicable). */
  recipientIsContract: boolean | null;
  contactName: string | null;
  ownAccount: boolean;
  previouslyPaid: boolean;
  /** Name of a known address the recipient imitates (same visible start and end). */
  lookalikeOf: string | null;
  asset: { symbol: string; contractAddress: string | null } | null;
  amountBase: bigint | null;
  balanceBase: bigint | null;
  /** Signals from the configured threat-intelligence provider, if any. */
  threats: ThreatSignal[];
  threatProvider: string | null;
}

export interface RiskRule {
  /** Stable id, shown on every indicator it produces. */
  id: string;
  /** One line for docs and reviewers: what the rule looks for. */
  description: string;
  evaluate(facts: RiskFacts): Omit<RiskIndicator, "rule">[];
}
