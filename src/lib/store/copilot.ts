"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { CopilotMessage } from "@/lib/types";

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  messages: CopilotMessage[];
}

interface CopilotState {
  conversations: Conversation[];
  activeId: string | null;
  start: () => string;
  select: (id: string) => void;
  append: (id: string, m: CopilotMessage) => void;
  remove: (id: string) => void;
  clearAll: () => void;
}

const uid = () => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** Copilot response history, kept on this device only (localStorage). */
export const useCopilot = create<CopilotState>()(
  persist(
    (set) => ({
      conversations: [],
      activeId: null,
      start: () => {
        const id = uid();
        set((s) => ({ conversations: [{ id, title: "New conversation", createdAt: new Date().toISOString(), messages: [] }, ...s.conversations].slice(0, 20), activeId: id }));
        return id;
      },
      select: (activeId) => set({ activeId }),
      append: (id, m) =>
        set((s) => ({
          conversations: s.conversations.map((c) =>
            c.id === id ? { ...c, title: c.messages.length === 0 && m.role === "user" ? m.content.slice(0, 48) : c.title, messages: [...c.messages, m] } : c,
          ),
        })),
      remove: (id) => set((s) => ({ conversations: s.conversations.filter((c) => c.id !== id), activeId: s.activeId === id ? null : s.activeId })),
      clearAll: () => set({ conversations: [], activeId: null }),
    }),
    { name: "payzen-copilot", version: 1, storage: createJSONStorage(() => localStorage), skipHydration: true },
  ),
);
