"use client";
import { create } from "zustand";
import { mission } from "./mission";
import type { Playback } from "./playback";

export type CameraMode =
  | "free" | "target" | "chaser" | "both" | "earth" | "relative" | "plane" | "top" | "docking" | "dockcam";

export const CAMERA_MODES: { value: CameraMode; label: string; hint: string }[] = [
  { value: "free", label: "Free orbit", hint: "Around the target, pan and zoom freely" },
  { value: "both", label: "Both spacecraft", hint: "Keeps both in frame" },
  { value: "target", label: "Target track", hint: "Follows the target" },
  { value: "chaser", label: "Chaser track", hint: "Follows the chaser" },
  { value: "relative", label: "Relative motion", hint: "Trajectories in the LVLH frame" },
  { value: "plane", label: "Orbital plane", hint: "Seen along the orbit normal, flight direction right" },
  { value: "top", label: "Top-down", hint: "From above, down to the Earth, flight direction right" },
  { value: "docking", label: "Docking inspection", hint: "The two ports from the side" },
  { value: "dockcam", label: "Docking camera", hint: "Along the chaser's docking axis" },
  { value: "earth", label: "Earth overview", hint: "The whole orbit, inertial axes" },
];

export const LAYERS = [
  { key: "history", label: "Flown path", color: "#248bff" },
  { key: "predicted", label: "Free-drift prediction", color: "#36d8f2" },
  { key: "reference", label: "Reference path", color: "#c3cedd" },
  { key: "distance", label: "Distance line", color: "#aab8cb" },
  { key: "orbits", label: "Orbits", color: "#40c6b0" },
  { key: "corridor", label: "Approach corridor", color: "#ffb84a" },
  { key: "keepOut", label: "Keep-out sphere", color: "#ffb84a" },
  { key: "uncertainty", label: "3-sigma position", color: "#9a87ff" },
  { key: "vectors", label: "Velocity and thrust", color: "#248bff" },
  { key: "axes", label: "Orbit axes (R, V, H)" },
  { key: "body", label: "Body axes (x, y, z)" },
  { key: "grid", label: "Orbital plane grid" },
  { key: "labels", label: "Labels" },
] as const;

export type LayerKey = (typeof LAYERS)[number]["key"];
export type Layers = Record<LayerKey, boolean>;

export const DEFAULT_LAYERS: Layers = {
  history: true, predicted: true, reference: true, distance: true, orbits: true, corridor: true, keepOut: false, uncertainty: true,
  vectors: false, axes: true, body: false, grid: false, labels: true,
};

export type CraftId = "target" | "chaser";
export interface Selection {
  craft: CraftId;
  part: string | null;
}

interface SceneState {
  source: Playback;
  mode: CameraMode;
  /** Changes on every request to go to the preset of the current mode. */
  resetNonce: number;
  layers: Layers;
  /** Asks the camera to look at a part. The number changes with every request. */
  aim: { craft: CraftId; part: string; n: number } | null;
  selection: Selection | null;
  hover: Selection | null;
  setSource: (p: Playback) => void;
  setMode: (m: CameraMode) => void;
  resetCamera: () => void;
  toggleLayer: (k: LayerKey) => void;
  setLayers: (p: Partial<Layers>) => void;
  select: (s: Selection | null) => void;
  aimAt: (craft: CraftId, part: string) => void;
}

export const useScene = create<SceneState>((set) => ({
  source: mission,
  mode: "both",
  resetNonce: 0,
  layers: DEFAULT_LAYERS,
  aim: null,
  selection: null,
  hover: null,
  setSource: (source) => set({ source }),
  setMode: (mode) => set((s) => ({ mode, resetNonce: s.resetNonce + 1 })),
  resetCamera: () => set((s) => ({ resetNonce: s.resetNonce + 1 })),
  toggleLayer: (k) => set((s) => ({ layers: { ...s.layers, [k]: !s.layers[k] } })),
  setLayers: (p) => set((s) => ({ layers: { ...s.layers, ...p } })),
  select: (selection) => set({ selection }),
  aimAt: (craft, part) => set((s) => ({ aim: { craft, part, n: (s.aim?.n ?? 0) + 1 } })),
}));
