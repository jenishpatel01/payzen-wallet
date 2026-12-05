"use client";

import { create } from "zustand";
import type { PurchaseOrder } from "@/lib/payments/types";

/**
 * Buy / sell orders placed in this session.
 *
 * In memory only (like the wallet store). Simulated orders are history
 * entries, nothing more: they never change balances and never appear as
 * blockchain transactions.
 */
interface OrdersState {
  orders: PurchaseOrder[];
  add: (o: PurchaseOrder) => void;
}

export const useOrders = create<OrdersState>()((set) => ({
  orders: [],
  add: (o) => set((s) => ({ orders: [o, ...s.orders] })),
}));
