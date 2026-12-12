/**
 * Fiat currencies PAYZEN can value holdings in and hold as manual cash balances.
 *
 * To add one: append a row. `decimals` is the ISO 4217 minor unit (JPY and KRW have none).
 * The market-data provider must quote crypto prices in it and publish an exchange rate for it,
 * otherwise values in that currency show as unavailable (never estimated).
 */
export interface FiatCurrencyInfo {
  code: string;
  name: string;
  /** ISO 4217 minor units */
  decimals: number;
}

export const FIAT_CATALOGUE = [
  { code: "USD", name: "US Dollar", decimals: 2 },
  { code: "EUR", name: "Euro", decimals: 2 },
  { code: "GBP", name: "British Pound", decimals: 2 },
  { code: "INR", name: "Indian Rupee", decimals: 2 },
  { code: "AED", name: "UAE Dirham", decimals: 2 },
  { code: "JPY", name: "Japanese Yen", decimals: 0 },
  { code: "CAD", name: "Canadian Dollar", decimals: 2 },
  { code: "AUD", name: "Australian Dollar", decimals: 2 },
  { code: "CHF", name: "Swiss Franc", decimals: 2 },
  { code: "SGD", name: "Singapore Dollar", decimals: 2 },
  { code: "CNY", name: "Chinese Yuan", decimals: 2 },
  { code: "HKD", name: "Hong Kong Dollar", decimals: 2 },
  { code: "NZD", name: "New Zealand Dollar", decimals: 2 },
  { code: "SEK", name: "Swedish Krona", decimals: 2 },
  { code: "KRW", name: "South Korean Won", decimals: 0 },
] as const satisfies readonly FiatCurrencyInfo[];

export type Currency = (typeof FIAT_CATALOGUE)[number]["code"];

export const CURRENCIES = FIAT_CATALOGUE.map((c) => c.code) as unknown as readonly [Currency, ...Currency[]];

const BY_CODE = new Map<string, FiatCurrencyInfo>(FIAT_CATALOGUE.map((c) => [c.code, c]));

export const isCurrency = (code: string): code is Currency => BY_CODE.has(code);

export function currencyInfo(code: Currency): FiatCurrencyInfo {
  return BY_CODE.get(code)!;
}

/** Minor-unit places for a currency (2 unless ISO 4217 says otherwise). */
export const currencyDecimals = (code: Currency) => currencyInfo(code).decimals;
