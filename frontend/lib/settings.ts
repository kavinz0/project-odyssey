"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Quality = "low" | "balanced" | "high";

export interface Settings {
  quality: Quality;
  /** Reduce quality by itself when the frame rate stays low. */
  adaptive: boolean;
  railOpen: boolean;
  distanceUnit: "auto" | "m" | "km";
  angleUnit: "deg" | "rad";
  timeFormat: "met" | "utc";
  exportFormat: "pdf" | "csv";
  frame: "lvlh" | "eci";
  set: (p: Partial<Settings>) => void;
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      quality: "high",
      adaptive: true,
      railOpen: false,
      distanceUnit: "auto",
      angleUnit: "deg",
      timeFormat: "met",
      exportFormat: "pdf",
      frame: "lvlh",
      set: (p) => set(p),
    }),
    { name: "odyssey.settings", version: 1 },
  ),
);
