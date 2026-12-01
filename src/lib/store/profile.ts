"use client";

import { create } from "zustand";
import { BACKEND_ENABLED, errorMessage } from "@/lib/api/client";
import { usersApi } from "@/lib/api/endpoints";
import { toast } from "@/lib/store/toast";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEMO_USER } from "@/lib/data/account";

/**
 * User-editable profile. Stored only in this browser (localStorage); a real
 * backend would own it. The profile photo is kept as a small resized data URL.
 */
export interface ProfileData {
  name: string;
  email: string;
  bio: string;
  location: string;
  /** Resized square image as a data URL, or null for initials */
  avatar: string | null;
}

interface ProfileState extends ProfileData {
  /** UI flag for the global "Edit profile" sheet (not persisted) */
  editorOpen: boolean;
  openEditor: () => void;
  closeEditor: () => void;
  save: (p: Partial<ProfileData>) => void;
}

export const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase() || "?";

export const useProfile = create<ProfileState>()(
  persist(
    (set) => ({
      name: DEMO_USER.name,
      email: DEMO_USER.email,
      bio: "Building my financial world, one block at a time.",
      location: DEMO_USER.country,
      avatar: null,
      editorOpen: false,
      openEditor: () => set({ editorOpen: true }),
      closeEditor: () => set({ editorOpen: false }),
      save: (p) => {
        set(p);
        if (!BACKEND_ENABLED) return;
        void usersApi
          .updateProfile({ displayName: p.name, bio: p.bio ?? null, location: p.location ?? null })
          .catch((e) => toast.danger("Couldn't save your profile", errorMessage(e)));
      },
    }),
    {
      name: "payzen-profile",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ name: s.name, email: s.email, bio: s.bio, location: s.location, avatar: s.avatar }),
      // Rehydrated after mount (see <Providers />) to keep SSR and hydration identical.
      skipHydration: true,
    },
  ),
);
