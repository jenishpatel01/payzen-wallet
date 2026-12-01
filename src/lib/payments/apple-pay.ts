"use client";

/**
 * Apple Pay capability detection and integration notes.
 *
 * A visible Apple Pay button does not make Apple Pay work. A real flow needs:
 *  1. A payment processor that supports Apple Pay AND crypto purchases in the
 *     user's country, with PAYZEN onboarded as a merchant (KYC/AML on their side).
 *  2. An Apple Pay merchant ID and a verified domain
 *     (/.well-known/apple-developer-merchantid-domain-association served by PAYZEN).
 *  3. Merchant validation: on `onvalidatemerchant` the browser sends the
 *     validationURL to PAYZEN's backend, which calls Apple / the processor with
 *     the merchant identity certificate. That certificate never ships to the browser.
 *  4. On `onpaymentauthorized` the encrypted Apple Pay token goes straight to the
 *     processor (via the backend). PAYZEN never decrypts or stores it.
 *  5. Order status comes from the processor's webhook, not from the browser.
 *
 * Until a processor is connected, PAYZEN only detects whether the device could
 * use Apple Pay and runs the flow in clearly labelled simulated mode.
 */

export type ApplePayAvailability = "checking" | "available" | "unsupported";

interface ApplePaySessionStatic {
  canMakePayments?: () => boolean;
}

export function detectApplePay(): Exclude<ApplePayAvailability, "checking"> {
  if (typeof window === "undefined") return "unsupported";
  const session = (window as unknown as { ApplePaySession?: ApplePaySessionStatic }).ApplePaySession;
  try {
    // Requires Safari on an Apple device over HTTPS. Says nothing about cards or merchant setup.
    return session?.canMakePayments?.() ? "available" : "unsupported";
  } catch {
    return "unsupported";
  }
}

export const APPLE_PAY_REQUIREMENTS = [
  "A payment processor that supports Apple Pay and crypto purchases in your country",
  "Apple Pay merchant ID and a verified PAYZEN domain",
  "Server-side merchant validation (certificate stays on the backend)",
  "Payment token sent to the processor, never stored by PAYZEN",
  "Order status confirmed by the processor's webhook",
] as const;
