/**
 * Arithmetic for practice (simulated) buy and sell orders, on decimal strings.
 * No money and no coins move: these figures are never mixed with wallet balances.
 */
export interface PracticeOrder {
  id: string;
  coinId: string;
  symbol: string;
  side: "buy" | "sell";
  /** Coin quantity */
  quantity: string;
  /** Market price used */
  price: string;
  /** Value in `currency` */
  amount: string;
  currency: string;
  at: string;
}

const SCALE = 18;
const ONE = 10n ** BigInt(SCALE);

/** Non-negative decimal string → integer units, extra places cut off. */
function units(value: string): bigint {
  const [int = "0", frac = ""] = value.split(".");
  return BigInt(int || "0") * ONE + BigInt(frac.slice(0, SCALE).padEnd(SCALE, "0"));
}

/** Units → decimal string with at most `dp` places (cut, never rounded up). */
function decimal(n: bigint, dp: number): string {
  const frac = (n % ONE).toString().padStart(SCALE, "0").slice(0, dp).replace(/0+$/, "");
  return `${n / ONE}${frac ? `.${frac}` : ""}`;
}

/** How much coin `amount` of money buys at `price`. */
export function quantityFor(amount: string, price: string): string {
  const p = units(price);
  return p === 0n ? "0" : decimal((units(amount) * ONE) / p, 8);
}

/** What `quantity` of coin is worth at `price`. */
export const valueOf = (quantity: string, price: string) => decimal((units(quantity) * units(price)) / ONE, 2);

/** The practice balance after one more order. It never goes below zero. */
export function applyOrder(balance: string, side: PracticeOrder["side"], quantity: string): string {
  const next = units(balance) + (side === "buy" ? units(quantity) : -units(quantity));
  return decimal(next > 0n ? next : 0n, 8);
}

export const isPositive = (value: string) => units(value) > 0n;
export const exceeds = (a: string, b: string) => units(a) > units(b);
