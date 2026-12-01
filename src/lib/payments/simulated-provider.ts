import type { TradeCurrency } from "@/lib/market/types";
import type { NetworkId } from "@/lib/types";
import type { OnRampProvider, OrderLimits, PaymentMethod, PurchaseOrder, Quote, QuoteRequest, WithdrawalMethod } from "./types";

/**
 * SIMULATED on-ramp / off-ramp provider.
 *
 * Used whenever no real provider is connected. It prices orders from the
 * LIVE market price passed in, applies an illustrative fee schedule, and
 * returns orders in the "simulated" state. It never charges a payment
 * method, never delivers crypto and never touches a balance or a blockchain.
 */

const QUOTE_TTL_MS = 60_000;
const SPREAD_PCT = 0.5;

/** Illustrative network fee per order, in USD, by network. Shown as an estimate. */
const NETWORK_FEE_USD: Record<NetworkId, number> = {
  bitcoin: 2.5,
  ethereum: 1.8,
  bnb: 0.08,
  solana: 0.01,
  polygon: 0.02,
  arbitrum: 0.05,
  optimism: 0.05,
  base: 0.03,
  avalanche: 0.06,
  tron: 0.9,
};

/** Rough display conversion for the illustrative network fee only (not used for prices). */
const USD_TO: Record<TradeCurrency, number> = { USD: 1, INR: 84 };

const LIMITS: Record<TradeCurrency, OrderLimits> = { INR: { min: 500, max: 200_000 }, USD: { min: 10, max: 2_500 } };
const SELL_LIMITS: Record<TradeCurrency, OrderLimits> = { INR: { min: 500, max: 200_000 }, USD: { min: 10, max: 2_500 } };

const round = (v: number, dp = 2) => Math.round(v * 10 ** dp) / 10 ** dp;
const uid = (p: string) => `${p}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

export const simulatedProvider: OnRampProvider = {
  id: "simulated",
  name: "PAYZEN simulator",
  mode: "simulated",

  paymentMethods(currency): PaymentMethod[] {
    const methods: PaymentMethod[] = [
      { id: "apple_pay", kind: "apple_pay", label: "Apple Pay", detail: "Pay with a card in your Apple Wallet", feePct: 2.5, settlement: "Instant", available: true },
      { id: "debit_card", kind: "debit_card", label: "Debit card", detail: "Visa, Mastercard, RuPay", feePct: 2.5, settlement: "Instant", available: true },
      { id: "credit_card", kind: "credit_card", label: "Credit card", detail: "Visa, Mastercard. Your bank may treat this as a cash advance", feePct: 3.5, settlement: "Instant", available: true },
    ];
    if (currency === "INR") methods.splice(1, 0, { id: "upi", kind: "upi", label: "UPI", detail: "Pay from any UPI app", feePct: 1, settlement: "Usually within minutes", available: true });
    else methods.push({ id: "bank_transfer", kind: "bank_transfer", label: "Bank transfer", detail: "ACH / wire", feePct: 0.5, settlement: "1 to 3 business days", available: true });
    return methods;
  },

  withdrawalMethods(currency): WithdrawalMethod[] {
    return currency === "INR"
      ? [
          { id: "bank_transfer", kind: "bank_transfer", label: "Bank account", detail: "IMPS / NEFT to a verified account", feePct: 1, settlement: "Usually same day" },
          { id: "upi", kind: "upi", label: "UPI", detail: "To your verified UPI ID", feePct: 1, settlement: "Usually within minutes" },
        ]
      : [{ id: "bank_transfer", kind: "bank_transfer", label: "Bank account", detail: "ACH to a verified account", feePct: 1, settlement: "1 to 3 business days" }];
  },

  limits(side, currency) {
    return side === "buy" ? LIMITS[currency] : SELL_LIMITS[currency];
  },

  quote(req: QuoteRequest): Quote {
    if (!(req.marketPrice > 0)) throw new Error("A live market price is required for a quote.");
    const methods = req.side === "buy" ? this.paymentMethods(req.currency) : this.withdrawalMethods(req.currency);
    const method = methods.find((m) => m.id === req.methodId);
    if (!method) throw new Error("Choose a payment method.");
    const networkFee = round(NETWORK_FEE_USD[req.network] * USD_TO[req.currency]);
    const now = Date.now();
    const base = { id: uid("Q"), mode: "simulated" as const, provider: this.name, assetId: req.assetId, symbol: req.symbol, network: req.network, currency: req.currency, spreadPct: SPREAD_PCT, methodId: req.methodId, expiresAt: new Date(now + QUOTE_TTL_MS).toISOString() };
    if (req.side === "buy") {
      const fiat = req.amount;
      const providerFee = round((fiat * method.feePct) / 100);
      const rate = req.marketPrice * (1 + SPREAD_PCT / 100);
      const net = Math.max(0, fiat - providerFee - networkFee);
      return { ...base, side: "buy", rate, fiatAmount: fiat, cryptoAmount: net / rate, providerFee, networkFee, total: fiat };
    }
    const crypto = req.amount;
    const rate = req.marketPrice * (1 - SPREAD_PCT / 100);
    const gross = round(crypto * rate);
    const providerFee = round((gross * method.feePct) / 100);
    return { ...base, side: "sell", rate, fiatAmount: gross, cryptoAmount: crypto, providerFee, networkFee, total: Math.max(0, round(gross - providerFee - networkFee)) };
  },

  async submit(quote, opts = {}): Promise<PurchaseOrder> {
    const created = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 1800));
    const methods = quote.side === "buy" ? this.paymentMethods(quote.currency) : this.withdrawalMethods(quote.currency);
    const methodLabel = methods.find((m) => m.id === quote.methodId)?.label ?? quote.methodId;
    const expired = Date.now() > new Date(quote.expiresAt).getTime();
    const failureReason = expired ? "The quote expired before it was confirmed. Get a new quote and try again." : opts.simulateDecline ? "The payment was declined (simulated decline for testing)." : undefined;
    return {
      id: uid("ORD"),
      side: quote.side,
      mode: "simulated",
      status: failureReason ? "failed" : "simulated",
      quote,
      methodLabel,
      createdAt: created,
      updatedAt: new Date().toISOString(),
      failureReason,
      reference: uid("SIM"),
    };
  },
};
