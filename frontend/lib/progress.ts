"use client";
/** What the student has done, kept in this browser. Entries come only from finished flights and experiments. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { MISSIONS, largestShare, type Flight, type MissionId, type Result, type Values } from "./missions";

export interface Record {
  attempts: number;
  passed: boolean;
  grade: 0 | 1 | 2 | 3;
  best: { value: number; shown: string; label: string; run: string; at: string } | null;
  last: { run: string; at: string; grade: 0 | 1 | 2 | 3 } | null;
  /** Control laws that have passed this mission. */
  laws: string[];
}

export interface Milestone {
  id: string;
  title: string;
  text: string;
  test: (x: Entry) => boolean;
}
interface Entry {
  mission: MissionId;
  result: Result;
  flight: Flight | null;
  /** The records including this flight. */
  records: Partial<{ [K in MissionId]: Record }>;
  before: Record | undefined;
}

const metric = (x: Entry, k: "delta_v_mps" | "final_closing_speed_mps" | "final_lateral_offset_m") => x.flight?.metrics[k] ?? Infinity;
const docked = (x: Entry) => x.flight?.outcome === "docked";

export const MILESTONES: Milestone[] = [
  { id: "first-flight", title: "First flight", text: "Fly any mission to its end", test: () => true },
  { id: "second-look", title: "Second look", text: "Pass a mission after a flight that did not", test: (x) => x.result.passed && !!x.before && !x.before.passed },
  { id: "fuel-saver", title: "Fuel saver", text: "Reach the hold point with 1.25 m/s or less", test: (x) => x.mission === "rendezvous" && x.result.passed && metric(x, "delta_v_mps") <= 1.25 },
  { id: "soft-touch", title: "Soft touch", text: "Dock at 0.04 m/s or less", test: (x) => docked(x) && x.result.passed && metric(x, "final_closing_speed_mps") <= 0.04 },
  { id: "bullseye", title: "Bullseye", text: "Dock within 1 cm of the centre", test: (x) => docked(x) && x.result.passed && metric(x, "final_lateral_offset_m") <= 0.01 },
  { id: "wide-margin", title: "Wide margin", text: "Dock without using more than 80 % of any limit", test: (x) => docked(x) && x.result.passed && largestShare(x.flight!.history) <= 0.8 },
  { id: "three-laws", title: "Three ways in", text: "Pass Docking with three control laws", test: (x) => (x.records.docking?.laws.length ?? 0) >= 3 },
  { id: "programme", title: "Full programme", text: "Pass all six missions", test: (x) => MISSIONS.every((m) => x.records[m.id]?.passed) },
];

interface ProgressState {
  records: Partial<{ [K in MissionId]: Record }>;
  milestones: { [id: string]: string };
  /** Runs that are already counted. */
  seen: string[];
  /** Last decisions per mission, so that a retry starts from them. */
  plans: Partial<{ [K in MissionId]: Values }>;
  /** What the last counted flight brought. Not stored. */
  news: { run: string; best: boolean; milestones: Milestone[] } | null;
  setPlan: (m: MissionId, v: Values) => void;
  /** Counts a finished flight once. Returns what is new. */
  record: (mission: MissionId, run: string, result: Result, flight: Flight | null) => { best: boolean; milestones: Milestone[] } | null;
  clear: () => void;
}

export const useProgress = create<ProgressState>()(
  persist(
    (set, get) => ({
      records: {},
      milestones: {},
      seen: [],
      plans: {},
      news: null,
      setPlan: (m, v) => set((s) => ({ plans: { ...s.plans, [m]: v } })),
      record: (mission, run, result, flight) => {
        const s = get();
        if (!result.counted || s.seen.includes(run)) return null;
        const before = s.records[mission];
        const at = new Date().toISOString();
        // A personal best is only kept for flights that met the goals.
        const better = result.passed && !!result.score && (!before?.best || result.score.value < before.best.value);
        const law = flight?.config.guidance.algorithm;
        const next: Record = {
          attempts: (before?.attempts ?? 0) + 1,
          passed: !!before?.passed || result.passed,
          grade: Math.max(before?.grade ?? 0, result.grade) as Record["grade"],
          best: better ? { ...result.score!, run, at } : (before?.best ?? null),
          last: { run, at, grade: result.grade },
          laws: result.passed && law ? [...new Set([...(before?.laws ?? []), law])] : (before?.laws ?? []),
        };
        const records = { ...s.records, [mission]: next };
        const won = MILESTONES.filter((m) => !s.milestones[m.id] && m.test({ mission, result, flight, records, before }));
        const news = { best: better && !!before?.best, milestones: won };
        set({ news: { run, ...news }, records, seen: [...s.seen, run].slice(-300), milestones: { ...s.milestones, ...Object.fromEntries(won.map((m) => [m.id, at])) } });
        return news;
      },
      clear: () => set({ records: {}, milestones: {}, seen: [], plans: {}, news: null }),
    }),
    { name: "odyssey.progress", version: 1, partialize: ({ records, milestones, seen, plans }) => ({ records, milestones, seen, plans }) },
  ),
);

/** The mission to fly next: the first that is not passed, in order. */
export const recommended = (records: ProgressState["records"]) => MISSIONS.find((m) => !records[m.id]?.passed) ?? null;
