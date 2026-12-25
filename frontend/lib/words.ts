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
export const far = (v: number) => distance(v).join(" ");
