import { describe, expect, it } from "vitest";
import { LedgerError, replay, unrealized, type LedgerEntry } from "../../src/modules/portfolio/ledger.js";

let n = 0;
const at = (day: number) => new Date(Date.UTC(2026, 0, day));
const e = (type: LedgerEntry["type"], quantity: string, unitPrice: string | null = null, day = ++n, fee: string | null = null): LedgerEntry => ({ id: `e${n}`, type, quantity, unitPrice, fee, occurredAt: at(day) });

describe("manual portfolio ledger (average cost)", () => {
  it("averages buys including fees", () => {
    const p = replay([e("BUY", "1", "30000", 1, "10"), e("BUY", "0.5", "40000", 2)]);
    expect(p.quantity.toFixed()).toBe("1.5");
    expect(p.costBasis.toFixed()).toBe("50010");
    expect(p.averageCost!.toFixed(2)).toBe("33340.00");
    expect(p.invested.toFixed()).toBe("50010");
    expect(p.basisComplete).toBe(true);
  });

  it("realizes profit on a sell at the average cost and keeps the average for the rest", () => {
    const p = replay([e("BUY", "2", "100", 1), e("BUY", "2", "200", 2), e("SELL", "1", "300", 3, "5")]);
    // average 150; sold 1 at 300 minus fee 5 → 145 realized
    expect(p.realizedPnl.toFixed()).toBe("145");
    expect(p.quantity.toFixed()).toBe("3");
    expect(p.averageCost!.toFixed()).toBe("150");
    expect(p.realizedComplete).toBe(true);
  });

  it("is exact where floating point is not (0.1 + 0.2)", () => {
    const p = replay([e("BUY", "0.1", "1", 1), e("BUY", "0.2", "1", 2)]);
    expect(p.quantity.toFixed()).toBe("0.3");
    expect(p.costBasis.toFixed()).toBe("0.3");
  });

  it("replays in time order, not entry order", () => {
    const sell = e("SELL", "1", "50", 10);
    const buy = e("BUY", "1", "40", 5);
    expect(replay([sell, buy]).realizedPnl.toFixed()).toBe("10");
  });

  it("rejects taking the balance below zero", () => {
    expect(() => replay([e("BUY", "1", "10", 1), e("SELL", "1.0000001", "10", 2)])).toThrow(LedgerError);
    expect(() => replay([e("WITHDRAWAL", "1", null, 1)])).toThrow(/below zero/);
  });

  it("marks the basis incomplete when units arrive without a price, and does not guess", () => {
    const p = replay([e("BUY", "1", "100", 1), e("DEPOSIT", "1", null, 2)]);
    expect(p.basisComplete).toBe(false);
    expect(p.averageCost).toBeNull();
    expect(unrealized(p, "150")).toBeNull();
    const sold = replay([e("BUY", "1", "100", 1), e("DEPOSIT", "1", null, 2), e("SELL", "1", "150", 3)]);
    expect(sold.realizedComplete).toBe(false);
  });

  it("accepts a cost price on transfers in", () => {
    const p = replay([e("TRANSFER_IN", "2", "10", 1)]);
    expect(p.basisComplete).toBe(true);
    expect(p.averageCost!.toFixed()).toBe("10");
    expect(p.invested.toFixed()).toBe("0");
  });

  it("restores a complete basis once the position is closed", () => {
    const p = replay([e("DEPOSIT", "1", null, 1), e("WITHDRAWAL", "1", null, 2), e("BUY", "3", "5", 3)]);
    expect(p.basisComplete).toBe(true);
    expect(p.averageCost!.toFixed()).toBe("5");
  });

  it("applies signed adjustments", () => {
    const p = replay([e("BUY", "4", "10", 1), e("ADJUSTMENT", "-1", null, 2)]);
    expect(p.quantity.toFixed()).toBe("3");
    expect(p.averageCost!.toFixed()).toBe("10");
    expect(replay([e("BUY", "1", "10", 1), e("ADJUSTMENT", "0.5", null, 2)]).basisComplete).toBe(false);
  });

  it("rejects zero, negative and malformed quantities", () => {
    expect(() => replay([e("BUY", "0", "1")])).toThrow(/greater than zero/);
    expect(() => replay([e("BUY", "-1", "1")])).toThrow(LedgerError);
    expect(() => replay([e("BUY", "1", "-1")])).toThrow(/negative/);
  });

  it("computes unrealized P&L against the remaining cost", () => {
    const p = replay([e("BUY", "2", "100", 1)]);
    const u = unrealized(p, "130")!;
    expect(u.value.toFixed()).toBe("260");
    expect(u.pnl.toFixed()).toBe("60");
    expect(u.pct!.toFixed()).toBe("30");
  });
});
