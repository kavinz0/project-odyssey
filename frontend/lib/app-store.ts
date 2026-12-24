"use client";
import { create } from "zustand";
import { api, type Health } from "./api";
import type { Severity } from "./types";

export interface Notice {
  id: number;
  at: number;
  severity: Severity;
  title: string;
  detail?: string;
  link?: string;
}

interface AppState {
  health: Health | null;
  /** null until the first answer. */
  online: boolean | null;
  notices: Notice[];
  unread: number;
  search: boolean;
  nav: boolean;
  setSearch: (v: boolean) => void;
  setNav: (v: boolean) => void;
  notify: (n: Omit<Notice, "id" | "at">) => void;
  readAll: () => void;
  clearNotices: () => void;
  ping: () => Promise<void>;
}

let id = 0;
export const useApp = create<AppState>((set) => ({
  health: null,
  online: null,
  notices: [],
  unread: 0,
  search: false,
  nav: false,
  setSearch: (search) => set({ search }),
  setNav: (nav) => set({ nav }),
  notify: (n) =>
    set((s) => ({ notices: [{ ...n, id: ++id, at: Date.now() }, ...s.notices].slice(0, 50), unread: s.unread + 1 })),
  readAll: () => set({ unread: 0 }),
  clearNotices: () => set({ notices: [], unread: 0 }),
  ping: async () => {
    try {
      const health = await api.health();
      set({ health, online: true });
    } catch {
      set({ online: false });
    }
  },
}));
