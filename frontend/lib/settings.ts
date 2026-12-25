"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Quality = "low" | "balanced" | "high";

/** What the interface shows. Both modes read the same run; neither changes the simulation. */
export type Mode = "guided" | "engineering";

export interface Settings {
  mode: Mode;
  quality: Quality;
  /** Reduce quality by itself when the frame rate stays low. */
  adaptive: boolean;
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
      mode: "guided",
      quality: "high",
      adaptive: true,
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

/** True in Engineering mode. */
export const useEngineering = () => useSettings((s) => s.mode === "engineering");
