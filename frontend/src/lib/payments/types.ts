import type { NetworkId } from "@/lib/types";
import type { TradeCurrency } from "@/lib/market/types";

/**
 * Payment / on-ramp domain types.
 *
 * PAYZEN never sees card numbers: card and Apple Pay details are entered in
 * the payment processor's own hosted UI (or the Apple Pay sheet) and only an
 * opaque order id comes back. There is deliberately no type here that could
 * hold a card number, CVV or Apple Pay token.
 */

export type PaymentMethodKind = "apple_pay" | "upi" | "debit_card" | "credit_card" | "bank_transfer";
export type WithdrawalMethodKind = "bank_transfer" | "upi";

export interface PaymentMethod {
  id: string;
  kind: PaymentMethodKind;
  label: string;
  detail: string;
  /** Percentage fee the provider charges for this method (illustrative in simulated mode) */
  feePct: number;
  settlement: string;
  available: boolean;
  unavailableReason?: string;
}

export interface WithdrawalMethod {
  id: string;
  kind: WithdrawalMethodKind;
  label: string;
  detail: string;
  feePct: number;
  settlement: string;
}

/** "simulated" = no provider connected; nothing is charged, nothing is delivered. */
export type ProviderMode = "simulated" | "live";

export interface QuoteRequest {
  side: "buy" | "sell";
  assetId: string;
  symbol: string;
  network: NetworkId;
  currency: TradeCurrency;
  /** Live market price in `currency`; quotes are never produced without one */
  marketPrice: number;
  /** Buy: fiat to spend. Sell: crypto to sell. */
  amount: number;
  methodId: string;
}

export interface Quote {
  id: string;
  side: "buy" | "sell";
  mode: ProviderMode;
  provider: string;
  assetId: string;
  symbol: string;
  network: NetworkId;
  currency: TradeCurrency;
  /** Price per unit used for this quote (market price adjusted by provider spread) */
  rate: number;
  spreadPct: number;
  /** Buy: fiat paid. Sell: fiat before fees. */
  fiatAmount: number;
  /** Buy: crypto received. Sell: crypto sold. */
  cryptoAmount: number;
  providerFee: number;
  networkFee: number;
  /** Buy: total charged. Sell: total paid out. */
  total: number;
  methodId: string;
  expiresAt: string;
}

export type OrderStatus = "processing" | "simulated" | "completed" | "failed";

/** A buy or sell order. In simulated mode, "simulated" is the terminal success state: nothing moved. */
export interface PurchaseOrder {
  id: string;
  side: "buy" | "sell";
  mode: ProviderMode;
  status: OrderStatus;
  quote: Quote;
  methodLabel: string;
  createdAt: string;
  updatedAt: string;
  failureReason?: string;
  /** Provider order reference. Real orders get one from the provider; simulated orders say SIM- */
  reference: string;
}

export interface OrderLimits {
  min: number;
  max: number;
}

/**
 * Contract every on-ramp / off-ramp adapter implements. A live adapter talks
 * to PAYZEN's backend, which holds provider credentials and performs KYC,
 * Apple Pay merchant validation and webhooks; never to the provider directly
 * from the browser with a secret.
 */
export interface OnRampProvider {
  id: string;
  name: string;
  mode: ProviderMode;
  paymentMethods(currency: TradeCurrency): PaymentMethod[];
  withdrawalMethods(currency: TradeCurrency): WithdrawalMethod[];
  limits(side: "buy" | "sell", currency: TradeCurrency): OrderLimits;
  quote(req: QuoteRequest): Quote;
  submit(quote: Quote, opts?: { simulateDecline?: boolean }): Promise<PurchaseOrder>;
}
