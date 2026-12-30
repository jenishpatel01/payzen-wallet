/**
 * Fiat currency catalogue, the same list as backend/src/common/currencies.ts.
 * `decimals` is the ISO 4217 minor unit. 
 */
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
] as const;

export type FiatCurrency = (typeof FIAT_CATALOGUE)[number]["code"];

export const isFiatCurrency = (c: string): c is FiatCurrency => FIAT_CATALOGUE.some((f) => f.code === c);

export const currencyName = (c: FiatCurrency) => FIAT_CATALOGUE.find((f) => f.code === c)?.name ?? c;

export const currencyDecimals = (c: string) => FIAT_CATALOGUE.find((f) => f.code === c)?.decimals ?? 2;
