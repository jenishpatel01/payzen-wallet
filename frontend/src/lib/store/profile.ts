"use client";

import { create } from "zustand";
import { BACKEND_ENABLED, errorMessage } from "@/lib/api/client";
import { usersApi } from "@/lib/api/endpoints";
import { toast } from "@/lib/store/toast";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEMO_USER } from "@/lib/data/account";
import type { AvatarPreset } from "@/lib/avatar-presets";

/**
 * User-editable profile. In live mode it mirrors the account (GET /users/me) and the picture is a
 * server URL; in the offline demo it is stored only in this browser, the picture as a small data URL.
 */
export interface ProfileData {
  name: string;
  email: string;
  bio: string;
  location: string;
  /** The picture: a server URL (live), a resized data URL (demo), or null */
  avatar: string | null;
  /** A built-in avatar instead of a picture */
  avatarPreset: AvatarPreset | null;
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
      avatarPreset: null,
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
      partialize: (s) => ({ name: s.name, email: s.email, bio: s.bio, location: s.location, avatar: s.avatar, avatarPreset: s.avatarPreset }),
      // Rehydrated after mount (see <Providers />) to keep SSR and hydration identical.
      skipHydration: true,
    },
  ),
);
