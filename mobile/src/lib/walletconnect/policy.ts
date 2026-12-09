/**
 * WalletConnect rules for PAYZEN acting as the wallet. Pure functions (tested
 * without the SDK). Nothing here signs: it decides what may be shown, approved
 * or refused, and turns dApp requests into something the user can review.
 *
 * - Only EVM testnets PAYZEN has enabled can be shared; a dApp that REQUIRES
 *   anything else (mainnet, another chain family) is refused.
 * - Only three methods: personal_sign, eth_signTypedData_v4 and
 *   eth_sendTransaction. Everything else is answered "unsupported".
 * - Typed data (EIP-712) must name, in its domain, a chain this session approved and this build
 *   signs for. A permit is valid off-chain, so a mainnet-domain permit signed here could move real
 *   funds held by the same recovery phrase elsewhere; it is refused, not just warned about.
 * - Each request is reviewed in the app and needs Face ID / fingerprint.
 */
import { SIGNABLE_EVM_CHAIN_IDS } from "@/lib/wallet/chains/evm";

export const WC_METHODS = ["personal_sign", "eth_signTypedData_v4", "eth_sendTransaction"] as const;
export const WC_EVENTS = ["accountsChanged", "chainChanged"] as const;
export type WcMethod = (typeof WC_METHODS)[number];

type Ns = { chains?: string[]; methods?: string[]; events?: string[] };
export interface ProposalLike {
  requiredNamespaces?: Record<string, Ns>;
  optionalNamespaces?: Record<string, Ns>;
}

export interface ProposalDecision {
  ok: boolean;
  /** Why it must be refused (shown to the user). */
  reason?: string;
  /** CAIP-2 chains PAYZEN will share, e.g. "eip155:11155111". */
  chains: string[];
  /** Chains the dApp asked for that PAYZEN won't share. */
  unsupported: string[];
  methods: WcMethod[];
}

const chainsOf = (ns: Record<string, Ns> | undefined, key: string) => [...(ns?.[key]?.chains ?? []), ...Object.keys(ns ?? {}).filter((k) => k.startsWith(`${key}:`))];

/** Decides what a session proposal gets, given the EVM testnet chain ids enabled on PAYZEN. */
export function evaluateProposal(p: ProposalLike, enabledChainIds: number[]): ProposalDecision {
  const enabled = new Set(enabledChainIds.map((id) => `eip155:${id}`));
  const required = Object.keys(p.requiredNamespaces ?? {});
  const foreign = required.filter((k) => k !== "eip155" && !k.startsWith("eip155:"));
  const requiredChains = chainsOf(p.requiredNamespaces, "eip155");
  const optionalChains = chainsOf(p.optionalNamespaces, "eip155");
  const requested = [...new Set([...requiredChains, ...optionalChains])];
  const unsupported = requested.filter((c) => !enabled.has(c));
  const chains = requested.filter((c) => enabled.has(c));
  const requiredMethods = [...new Set(Object.values(p.requiredNamespaces ?? {}).flatMap((n) => n.methods ?? []))];
  const missingMethods = requiredMethods.filter((m) => !(WC_METHODS as readonly string[]).includes(m));
  const methods = WC_METHODS.filter((m) => [...requiredMethods, ...Object.values(p.optionalNamespaces ?? {}).flatMap((n) => n.methods ?? [])].includes(m));
  const base = { chains, unsupported, methods: methods.length ? methods : [...WC_METHODS] };
  if (foreign.length) return { ok: false, reason: `This app requires ${foreign.join(", ")}, which PAYZEN doesn't support through WalletConnect.`, ...base };
  const missingRequired = requiredChains.filter((c) => !enabled.has(c));
  if (missingRequired.length) return { ok: false, reason: `This app requires ${missingRequired.map(chainLabel).join(", ")}. PAYZEN only connects test networks (mainnet is disabled).`, ...base };
  if (missingMethods.length) return { ok: false, reason: `This app requires ${missingMethods.join(", ")}, which PAYZEN doesn't allow.`, ...base };
  if (!chains.length) return { ok: false, reason: "This app didn't ask for any test network PAYZEN supports.", ...base };
  return { ok: true, ...base };
}

const KNOWN: Record<string, string> = {
  "eip155:1": "Ethereum mainnet",
  "eip155:11155111": "Ethereum Sepolia",
  "eip155:84532": "Base Sepolia",
  "eip155:421614": "Arbitrum Sepolia",
  "eip155:11155420": "OP Sepolia",
  "eip155:80002": "Polygon Amoy",
  "eip155:97": "BNB Smart Chain Testnet",
  "eip155:43113": "Avalanche Fuji",
};
export const chainLabel = (caip: string) => KNOWN[caip] ?? caip;
export const chainIdOf = (caip: string) => (/^eip155:(\d+)$/.test(caip) ? Number(caip.split(":")[1]) : null);

const isHex = (s: unknown): s is string => typeof s === "string" && /^0x([0-9a-fA-F]{2})*$/.test(s);
const isAddress = (s: unknown): s is string => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s);

/** personal_sign: [message (hex or text), address]. Returns readable text when the bytes are UTF-8. */
export function readPersonalSign(params: unknown): { address: string; text: string | null; hex: string } {
  const [msg, address] = Array.isArray(params) ? params : [];
  if (!isAddress(address) || typeof msg !== "string") throw new Error("Malformed personal_sign request");
  const hex = isHex(msg) ? msg : `0x${[...new TextEncoder().encode(msg)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  let text: string | null = null;
  try {
    const bytes = new Uint8Array((hex.slice(2).match(/../g) ?? []).map((h) => parseInt(h, 16)));
    const t = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    text = /[\u0000-\u0008\u000e-\u001f\u202a-\u202e\u2066-\u2069]/.test(t) ? null : t;
  } catch {
    text = null;
  }
  return { address, text, hex };
}

export interface TypedDataReview {
  address: string;
  data: { domain: Record<string, unknown>; types: Record<string, unknown>; primaryType: string; message: Record<string, unknown> };
  /** Always one of the session's chains that this build signs for (anything else is refused). */
  chainId: number;
  verifyingContract: string | null;
  /** Signatures that can move funds without a transaction (permits, orders, delegations). */
  dangerous: boolean;
  warnings: string[];
}

const DANGEROUS_TYPES = /permit|order|delegat|approv|authoriz|transferfrom|sell|swap|withdraw/i;
const SPENDER_FIELDS = ["spender", "operator", "delegate", "taker", "to", "recipient"];

/** eth_signTypedData_v4: [address, typedData JSON]. */
export function readTypedData(params: unknown, sessionChainIds: number[]): TypedDataReview {
  const [address, raw] = Array.isArray(params) ? params : [];
  if (!isAddress(address)) throw new Error("Malformed eth_signTypedData_v4 request");
  const data = (typeof raw === "string" ? JSON.parse(raw) : raw) as TypedDataReview["data"];
  if (!data || typeof data !== "object" || typeof data.primaryType !== "string" || !data.types || !data.message) throw new Error("Malformed typed data");
  const chainId = data.domain?.chainId != null ? Number(data.domain.chainId) : null;
  // Testnet-only applies to signatures too (Phase 7 finding P7-04): no chain, or a chain outside
  // the session or this build's signable testnets, is refused before anything is shown as signable.
  if (chainId === null || !Number.isSafeInteger(chainId)) throw new Error("This signature request doesn't say which network it's for, so PAYZEN won't sign it.");
  if (!sessionChainIds.includes(chainId) || !SIGNABLE_EVM_CHAIN_IDS.has(chainId))
    throw new Error(`This signature is for ${chainLabel(`eip155:${chainId}`)}, which this session wasn't approved for. PAYZEN signs for its test networks only.`);
  const verifyingContract = typeof data.domain?.verifyingContract === "string" ? data.domain.verifyingContract : null;
  const warnings: string[] = [];
  const msgKeys = Object.keys(data.message).map((k) => k.toLowerCase());
  const dangerous = DANGEROUS_TYPES.test(data.primaryType) || SPENDER_FIELDS.some((f) => msgKeys.includes(f) && f !== "to");
  if (dangerous) warnings.push(`"${data.primaryType}" signatures can let someone move your tokens without another confirmation. Only sign if you started this yourself and trust the app.`);
  return { address, data, chainId, verifyingContract, dangerous, warnings };
}

export interface SendTxRequest {
  from: string;
  to: string;
  data: string;
  valueBase: string;
}

/** eth_sendTransaction: [{ from, to, data?, value? }]. Gas and fees come from PAYZEN, not the dApp. */
export function readSendTransaction(params: unknown): SendTxRequest {
  const tx = (Array.isArray(params) ? params[0] : null) as Record<string, unknown> | null;
  if (!tx || !isAddress(tx.from)) throw new Error("Malformed eth_sendTransaction request");
  if (!isAddress(tx.to)) throw new Error("Contract creation and transactions without a recipient aren't supported");
  const data = tx.data ?? tx.input ?? "0x";
  if (!isHex(data)) throw new Error("Malformed transaction data");
  const value = tx.value === undefined ? 0n : BigInt(String(tx.value));
  if (value < 0n) throw new Error("Malformed value");
  return { from: tx.from, to: tx.to, data, valueBase: value.toString() };
}

/** A WalletConnect v2 pairing URI: wc:<topic>@2?relay-protocol=…&symKey=… */
export function isPairingUri(v: string) {
  return /^wc:[0-9a-f]{64}@2\?/i.test(v.trim()) && /[?&]symKey=[0-9a-f]{64}/i.test(v) && /[?&]relay-protocol=/.test(v);
}
