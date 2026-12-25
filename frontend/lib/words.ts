/** Recorded states in plain words. */
import { distance, fixed, grouped } from "./format";

const len = (v: number) => (Math.abs(v) >= 10_000 ? `${fixed(Math.abs(v) / 1000, 1)} km` : Math.abs(v) >= 10 ? `${grouped(Math.abs(v))} m` : `${fixed(Math.abs(v), 1)} m`);

/**
 * Where the chaser is as seen from the target, largest part first. Parts below 2 % of the distance and below 5 cm are left out.
 * LVLH: x up, y along the direction of flight, z along the orbit normal, which points to the left of the direction of flight.
 */
export function place(x: number, y: number, z: number): string {
  if (![x, y, z].every(Number.isFinite)) return "Unknown";
  const d = Math.hypot(x, y, z);
  const parts = [
    { v: y, w: y >= 0 ? "ahead" : "behind" },
    { v: x, w: x >= 0 ? "above" : "below" },
    { v: z, w: z >= 0 ? "to the left" : "to the right" },
  ].filter((p) => Math.abs(p.v) >= Math.max(0.05, d * 0.02));
  if (!parts.length) return "At the target";
  return parts
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v))
    .map((p) => `${len(p.v)} ${p.w}`)
    .join(", ");
}
/** A distance as it is read out loud: no more digits than the eye can follow. */
export function brief(v: number, unit: "auto" | "m" | "km" = "auto"): [string, string] {
  if (!Number.isFinite(v)) return ["–", "m"];
  const a = Math.abs(v);
  if (unit === "km" || (unit === "auto" && a >= 10_000)) return [fixed(v / 1000, a >= 1e5 ? 0 : a >= 1e4 ? 1 : 3), "km"];
  return [a >= 100 ? grouped(v) : fixed(v, a >= 10 ? 1 : 2), "m"];
}
export const far = (v: number) => distance(v).join(" ");

/** What the spacecraft is doing in each phase of the engine. */
export const DOING: Record<number, string> = {
  0: "Drifting without engines",
  1: "Finding its position",
  2: "Flying to the hold point",
  3: "Flying through the corridor",
  4: "Lining up with the port",
  5: "Closing the last metres",
  6: "Goal reached",
  7: "Backing away",
  8: "Ended without success",
  9: "Holding its position",
};
/** The closing speed in a word. Below 5 mm/s the distance counts as constant. */
export const trend = (rate: number) => (!Number.isFinite(rate) ? "" : rate < -0.005 ? "getting closer" : rate > 0.005 ? "moving apart" : "distance steady");
