/**
 * PAYZEN domain models.
 *
 * These types are the contract between the UI and the (future) backend /
 * blockchain layer. Every screen consumes these shapes; the mock services in
 * `src/lib/services` return them today and real adapters can return them later.
 */

export type NetworkId =
  | "ethereum"
  | "base"
  | "arbitrum"
  | "polygon"
  | "solana"
  | "bitcoin"
  | "bnb"
  | "optimism"
  | "avalanche"
  | "tron";

/** Alias used by the multi-chain / markets code. */
export type BlockchainNetwork = Network;

export interface Network {
  id: NetworkId;
  name: string;
  shortName: string;
  /** Brand-neutral accent used for the network monogram */
  accent: string;
  /** Official logo from the Trust Wallet assets repository (public/logos) */
  logo: string;
  nativeSymbol: string;
  /** Average confirmation time in seconds (display only) */
  avgConfirmSeconds: number;
  kind: "evm" | "solana" | "utxo" | "tvm";
  explorerName: string;
}

export interface Asset {
  symbol: string;
  name: string;
  /** Monogram colour for the token badge */
  accent: string;
  /** Official logo from the Trust Wallet assets repository (public/logos) */
  logo: string;
  priceUsd: number;
  change24h: number;
  /** 7-day sparkline values (relative, oldest first) */
  spark: number[];
  marketCapUsd: number;
  volume24hUsd: number;
  networks: NetworkId[];
  decimals: number;
}

export interface Holding {
  symbol: string;
  network: NetworkId;
  amount: number;
  /** Average cost basis per unit in USD, used for P&L */
  costBasisUsd: number;
}

export interface Wallet {
  id: string;
  name: string;
  kind: "self-custody" | "hardware" | "watch-only";
  address: string;
  /** Colour token for the wallet card */
  tone: "emerald" | "graphite" | "silver";
  holdings: Holding[];
  createdAt: string;
  backedUp: boolean;
}

export type TxDirection = "in" | "out" | "swap" | "approval" | "contract";
export type TxStatus = "pending" | "confirmed" | "failed";

export interface Transaction {
  id: string;
  hash: string;
  walletId: string;
  direction: TxDirection;
  status: TxStatus;
  network: NetworkId;
  symbol: string;
  amount: number;
  /** For swaps: the asset received */
  toSymbol?: string;
  toAmount?: number;
  counterparty: string;
  counterpartyLabel?: string;
  feeUsd: number;
  usdValue: number;
  timestamp: string;
  note?: string;
  category?: SpendCategory;
}

export type SpendCategory =
  | "Transfers"
  | "Payments"
  | "Subscriptions"
  | "DeFi"
  | "Shopping"
  | "Payroll"
  | "Other";

export interface Contact {
  id: string;
  name: string;
  handle?: string;
  address: string;
  network: NetworkId;
  initials: string;
  tone: string;
  lastPaidAt?: string;
  favorite?: boolean;
}

export type RiskLevel = "low" | "medium" | "high";

export interface TokenApproval {
  id: string;
  spender: string;
  spenderAddress: string;
  symbol: string;
  network: NetworkId;
  /** null = unlimited allowance */
  allowance: number | null;
  approvedAt: string;
  lastUsedAt?: string;
  risk: RiskLevel;
  verified: boolean;
  reason?: string;
}

export interface ConnectedApp {
  id: string;
  name: string;
  domain: string;
  network: NetworkId;
  permissions: string[];
  connectedAt: string;
  lastActiveAt: string;
  risk: RiskLevel;
}

export interface Device {
  id: string;
  name: string;
  platform: "ios" | "android" | "macos" | "windows" | "web";
  location: string;
  lastActiveAt: string;
  current?: boolean;
  trusted: boolean;
}

export interface SecurityAlert {
  id: string;
  title: string;
  detail: string;
  severity: RiskLevel;
  createdAt: string;
  resolved: boolean;
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  kind: "transaction" | "security" | "payment" | "market" | "system";
  createdAt: string;
  read: boolean;
}

export interface PaymentRequest {
  id: string;
  from: string;
  amount: number;
  symbol: string;
  note: string;
  status: "open" | "paid" | "expired" | "declined";
  createdAt: string;
  direction: "incoming" | "outgoing";
}

export interface RecurringPayment {
  id: string;
  recipient: string;
  recipientHandle?: string;
  amount: number;
  symbol: string;
  network: NetworkId;
  frequency: "weekly" | "biweekly" | "monthly" | "quarterly";
  nextRun: string;
  startedAt: string;
  active: boolean;
  label: string;
}

export interface PaymentLink {
  id: string;
  label: string;
  amount?: number;
  symbol: string;
  url: string;
  uses: number;
  createdAt: string;
  active: boolean;
}

export interface SwapRoute {
  id: string;
  provider: string;
  hops: string[];
  outputAmount: number;
  feeUsd: number;
  etaSeconds: number;
  priceImpact: number;
  bridge?: string;
  risk: RiskLevel;
  tags: ("best-return" | "fastest" | "cheapest")[];
  crossChain: boolean;
}

export interface PricePoint {
  t: number;
  value: number;
}

export type TimeRange = "1D" | "1W" | "1M" | "3M" | "1Y" | "ALL";

/** Fiat display currencies supported by the preferences panel */
export type FiatCurrency = "USD" | "EUR" | "GBP" | "INR" | "AED" | "SGD";

export interface CopilotMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /** Optional structured analysis attached to assistant replies */
  analysis?: TxAnalysis;
}

/** Plain-language breakdown of a transaction, produced before signing */
export interface TxAnalysis {
  title: string;
  summary: string;
  action: string;
  asset: string;
  counterparty: string;
  counterpartyVerified: boolean;
  permissions: string[];
  feeUsd: number;
  feeExplanation: string;
  risk: RiskLevel;
  riskReasons: string[];
  recommendation: string;
}
