import { Decimal } from "../../common/amounts.js";

/**
 * Manual portfolio ledger: replays a holding's active entries in time order and derives its
 * position. Pure and exact (decimal.js, never floats).
 *
 * Cost basis uses the AVERAGE COST method, in the holding's cost currency:
 *   - BUY q at p (fee f):            quantity += q, cost += q·p + f, invested += q·p + f
 *   - DEPOSIT / TRANSFER_IN q:       quantity += q; adds q·p + f to cost when a cost price p is given,
 *                                    otherwise the basis becomes INCOMPLETE
 *   - SELL q at p (fee f):           realized += q·p − f − q·average; cost −= q·average
 *   - WITHDRAWAL / TRANSFER_OUT q:   cost −= q·average (no realized result: nothing was sold)
 *   - ADJUSTMENT ±q:                 like a deposit (+) or withdrawal (−) without a price
 *   average = cost / quantity
 * A BUY without a price also makes the basis incomplete. While the basis is incomplete, average
 * cost and unrealized P&L are reported as unknown rather than computed from partial data; a SELL
 * in that state makes realized P&L incomplete. Closing the position (quantity back to 0) clears
 * cost and makes the basis complete again, because later lots no longer depend on earlier ones.
 * Fees are in the cost currency. A quantity can never go below zero: such an entry is rejected.
 */

export const ENTRY_TYPES = ["BUY", "SELL", "DEPOSIT", "WITHDRAWAL", "TRANSFER_IN", "TRANSFER_OUT", "ADJUSTMENT"] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

/** Types a cash (fiat) holding may use: cash is not bought or sold against itself. */
export const FIAT_ENTRY_TYPES: readonly EntryType[] = ["DEPOSIT", "WITHDRAWAL", "TRANSFER_IN", "TRANSFER_OUT", "ADJUSTMENT"];

export interface LedgerEntry {
  id: string;
  type: EntryType;
  /** Positive for every type except ADJUSTMENT, which is signed */
  quantity: Decimal.Value;
  unitPrice?: Decimal.Value | null;
  fee?: Decimal.Value | null;
  occurredAt: Date;
  createdAt?: Date;
}

export interface Position {
  quantity: Decimal;
  /** Remaining cost of the open position; meaningful only when basisComplete */
  costBasis: Decimal;
  basisComplete: boolean;
  /** cost / quantity, or null when unknown or the position is closed */
  averageCost: Decimal | null;
  /** Sum of priced BUY costs including fees, ever */
  invested: Decimal;
  realizedPnl: Decimal;
  realizedComplete: boolean;
  entriesApplied: number;
}

export class LedgerError extends Error {
  constructor(
    readonly code: "INSUFFICIENT_QUANTITY" | "INVALID_ENTRY",
    readonly entryId: string,
    message: string,
  ) {
    super(message);
  }
}

const ZERO = new Decimal(0);
const dec = (v: Decimal.Value | null | undefined) => (v === null || v === undefined ? null : new Decimal(v));

/** Time order; entries at the same moment keep the order they were recorded in. */
export function orderEntries<T extends LedgerEntry>(entries: T[]): T[] {
  return [...entries].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
}

export function replay(entries: LedgerEntry[]): Position {
  let quantity = ZERO;
  let cost = ZERO;
  let basisComplete = true;
  let invested = ZERO;
  let realized = ZERO;
  let realizedComplete = true;

  const add = (q: Decimal, price: Decimal | null, fee: Decimal) => {
    quantity = quantity.add(q);
    if (price) cost = cost.add(q.mul(price)).add(fee);
    else basisComplete = false;
  };
  const remove = (e: LedgerEntry, q: Decimal) => {
    if (q.gt(quantity)) throw new LedgerError("INSUFFICIENT_QUANTITY", e.id, `This would take the balance below zero (holding ${quantity.toFixed()}, removing ${q.toFixed()})`);
    const share = quantity.isZero() ? ZERO : cost.mul(q).div(quantity);
    cost = cost.sub(share);
    quantity = quantity.sub(q);
    return share;
  };

  for (const e of orderEntries(entries)) {
    const q = new Decimal(e.quantity);
    const price = dec(e.unitPrice);
    const fee = dec(e.fee) ?? ZERO;
    if (!q.isFinite() || (e.type !== "ADJUSTMENT" && q.lte(0)) || q.isZero()) throw new LedgerError("INVALID_ENTRY", e.id, "Quantity must be greater than zero");
    if ((price && price.isNeg()) || fee.isNeg()) throw new LedgerError("INVALID_ENTRY", e.id, "Prices and fees cannot be negative");

    switch (e.type) {
      case "BUY":
        add(q, price, fee);
        if (price) invested = invested.add(q.mul(price)).add(fee);
        break;
      case "DEPOSIT":
      case "TRANSFER_IN":
        add(q, price, fee);
        break;
      case "SELL": {
        const basisKnown = basisComplete;
        const share = remove(e, q);
        if (price && basisKnown) realized = realized.add(q.mul(price)).sub(fee).sub(share);
        else realizedComplete = false;
        break;
      }
      case "WITHDRAWAL":
      case "TRANSFER_OUT":
        remove(e, q);
        break;
      case "ADJUSTMENT":
        if (q.gt(0)) add(q, null, ZERO);
        else remove(e, q.neg());
        break;
    }
    if (quantity.isZero()) {
      cost = ZERO;
      basisComplete = true;
    }
  }

  return {
    quantity,
    costBasis: cost,
    basisComplete,
    averageCost: basisComplete && quantity.gt(0) ? cost.div(quantity) : null,
    invested,
    realizedPnl: realized,
    realizedComplete,
    entriesApplied: entries.length,
  };
}

/** Unrealized result of an open position at a price, or null when the basis is incomplete. */
export function unrealized(position: Position, marketPrice: Decimal.Value | null) {
  if (marketPrice === null || !position.basisComplete || position.quantity.isZero()) return null;
  const value = position.quantity.mul(marketPrice);
  const pnl = value.sub(position.costBasis);
  return { value, pnl, pct: position.costBasis.gt(0) ? pnl.div(position.costBasis).mul(100) : null };
}
