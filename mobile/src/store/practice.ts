import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { applyOrder, type PracticeOrder } from "@/lib/practice";

interface Practice {
  /** Practice coins held, by coin id. Kept apart from the history so trimming it changes nothing. */
  balances: Record<string, string>;
  /** The newest 50 orders */
  orders: PracticeOrder[];
  add: (order: Omit<PracticeOrder, "id" | "at">) => void;
  clear: () => void;
}

/** Practice trading, kept on this phone only. Not secret, and never mixed with wallet balances. */
export const usePractice = create<Practice>()(
  persist(
    (set) => ({
      balances: {},
      orders: [],
      add: (order) =>
        set((s) => ({
          balances: { ...s.balances, [order.coinId]: applyOrder(s.balances[order.coinId] ?? "0", order.side, order.quantity) },
          orders: [{ ...order, id: `${Date.now()}-${s.orders.length}`, at: new Date().toISOString() }, ...s.orders].slice(0, 50),
        })),
      clear: () => set({ balances: {}, orders: [] }),
    }),
    { name: "pz.practice", version: 1, storage: createJSONStorage(() => AsyncStorage) },
  ),
);
