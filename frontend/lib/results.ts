import { duration, fixed, grouped, sig } from "./format";
import type { Metrics, Scenario } from "./types";

type Key = { [K in keyof Metrics]-?: Metrics[K] extends number | null ? K : never }[keyof Metrics];
export interface MetricDef {
  key: Key;
  label: string;
  unit: string;
  show: (v: number) => string;
}
const m = (key: Key, label: string, unit: string, show: (v: number) => string = (v) => sig(v, 3)): MetricDef => ({ key, label, unit, show });

/** Stored figures of a finished run, in reading order. All are computed by the engine from the full history. */
export const METRIC_GROUPS: { title: string; items: MetricDef[] }[] = [
  {
    title: "Motion",
    items: [
      m("duration_s", "Mission length", "", duration),
      m("final_separation_m", "Final separation", "m"),
      m("min_separation_m", "Smallest separation", "m"),
      m("max_separation_m", "Largest separation", "m"),
      m("final_relative_speed_mps", "Final relative speed", "m/s"),
    ],
  },
  {
    title: "Docking",
    items: [
      m("final_gap_m", "Final port distance", "m"),
      m("final_lateral_offset_m", "Final lateral offset", "m"),
      m("final_closing_speed_mps", "Final closing speed", "m/s"),
      m("final_lateral_speed_mps", "Final lateral speed", "m/s"),
      m("final_orientation_error_deg", "Final orientation error", "deg"),
      m("final_roll_error_deg", "Final roll error", "deg"),
    ],
  },
  {
    title: "Guidance",
    items: [
      m("rms_tracking_error_m", "RMS tracking error", "m"),
      m("max_tracking_error_m", "Largest tracking error", "m"),
      m("rms_velocity_tracking_error_mps", "RMS velocity tracking error", "m/s"),
      m("settling_time_s", "Time to stay below 1 m", "s", (v) => grouped(v)),
      m("delta_v_mps", "Total Δv", "m/s"),
      m("propellant_kg", "Propellant used", "kg"),
      m("guidance_mean_us", "Computing time per guidance step", "µs"),
    ],
  },
  {
    title: "Estimation",
    items: [
      m("rms_estimation_error_m", "RMS position error", "m"),
      m("rms_velocity_estimation_error_mps", "RMS velocity error", "m/s"),
      m("mean_nees", "Mean NEES, 6 expected", ""),
      m("mean_nis", "Mean NIS", ""),
      m("nees_inside_95", "NEES inside the 95 % band", "%", (v) => fixed(v * 100, 1)),
    ],
  },
  {
    title: "Numerics",
    items: [
      m("energy_drift", "Relative energy drift, target", ""),
      m("momentum_drift", "Relative momentum drift, target", ""),
      m("rows", "Recorded states", "", (v) => grouped(v)),
    ],
  },
];

type Leaf = string | number | boolean | null;
/** Every setting as "path: value". Vectors stay together. */
export function flatten(o: unknown, at = "", out: Record<string, string> = {}): Record<string, string> {
  if (Array.isArray(o) && o.every((x) => typeof x !== "object")) out[at] = o.join(", ");
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) flatten(v, at ? `${at}.${k}` : k, out);
  else out[at] = typeof o === "number" ? String(o) : String((o as Leaf) ?? "none");
  return out;
}

/** "guidance.max_accel_mps2" as words. */
export const settingName = (path: string) =>
  path
    .split(".")
    .map((p) => p.replace(/_(m|mps|mps2|s|deg|dps|hz|kg)$/, "").replaceAll("_", " "))
    .join(", ")
    .replace(/^./, (c) => c.toUpperCase());

/** Settings that are not the same in all configurations. Names and notes are left out. */
export function differences(configs: Scenario[]): { path: string; values: string[] }[] {
  const flat = configs.map((c) => flatten(c));
  const paths = [...new Set(flat.flatMap((f) => Object.keys(f)))].filter((p) => p !== "name" && p !== "description");
  return paths
    .map((path) => ({ path, values: flat.map((f) => f[path] ?? "not set") }))
    .filter((d) => new Set(d.values).size > 1);
}
