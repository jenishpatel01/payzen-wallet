"use client";

import { create } from "zustand";

export type ToastTone = "success" | "info" | "warning" | "danger";

export interface Toast {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, "id">) => void;
  dismiss: (id: string) => void;
}

export const useToasts = create<ToastState>()((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = Math.random().toString(36).slice(2);
    set((s) => ({ toasts: [...s.toasts.slice(-2), { ...t, id }] }));
    setTimeout(() => get().dismiss(id), 4200);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Imperative helper usable from event handlers. */
export const toast = {
  success: (title: string, description?: string) => useToasts.getState().push({ title, description, tone: "success" }),
  info: (title: string, description?: string) => useToasts.getState().push({ title, description, tone: "info" }),
  warning: (title: string, description?: string) => useToasts.getState().push({ title, description, tone: "warning" }),
  danger: (title: string, description?: string) => useToasts.getState().push({ title, description, tone: "danger" }),
};
