import { CONSTRAINTS } from "./columns";
import { estimationError, velocityEstimationError, type History } from "./history";

const finite = (a: Float64Array) => a.filter(Number.isFinite);
const mean = (a: Float64Array) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
export const rms = (a: Float64Array) => Math.sqrt(mean(finite(a).map((v) => v * v)));

/** Share of the component errors that lie inside the filter's own 3-sigma, over all three axes. */
export function insideBand(h: History): number {
  let inside = 0;
  let n = 0;
  for (const [t, x, s] of [["x", "ex", "sx"], ["y", "ey", "sy"], ["z", "ez", "sz"]] as const) {
    const [a, b, d] = [h.col(t), h.col(x), h.col(s)];
    for (let i = 0; i < a.length; i++) {
      if (!Number.isFinite(d[i]) || !Number.isFinite(b[i])) continue;
      n++;
      if (Math.abs(a[i] - b[i]) <= 3 * d[i]) inside++;
    }
  }
  return n ? inside / n : NaN;
}

/** Totals of the navigation over every sample computed so far. */
export function filterTotals(h: History) {
  const e = estimationError(h);
  const st = h.col("mstat");
  const count = [0, 0, 0, 0];
  for (const v of st) if (v >= 0 && v <= 3) count[v]++;
  // The gate removes outliers on purpose, so the expected mean applies to accepted measurements.
  const [nees, nis] = [finite(h.col("nees")), finite(h.col("nis").filter((_, i) => st[i] === 1))];
  return {
    position: rms(e), velocity: rms(velocityEstimationError(h)), worst: finite(e).reduce((m, v) => Math.max(m, v), 0),
    inside: insideBand(h), nees: mean(nees), nis: mean(nis), count,
  };
}

export interface LimitUse {
  key: (typeof CONSTRAINTS)[number]["key"];
  id: string;
  label: string;
  /** Largest share of the limit that was used, and when. NaN if the limit never applied. */
  peak: number;
  at: number;
  /** Seconds during which the limit applied, and seconds beyond it. */
  applied: number;
  beyond: number;
}

/** How far every safety limit was used over the flight. */
export function limitUse(h: History): LimitUse[] {
  const t = h.col("t");
  return CONSTRAINTS.map(({ key, id, label }) => {
    const u = h.col(key);
    const r: LimitUse = { key, id, label, peak: NaN, at: NaN, applied: 0, beyond: 0 };
    for (let i = 0; i < u.length; i++) {
      if (!Number.isFinite(u[i])) continue;
      const dt = i ? t[i] - t[i - 1] : 0;
      r.applied += dt;
      if (u[i] > 1) r.beyond += dt;
      if (!(u[i] <= r.peak)) [r.peak, r.at] = [u[i], t[i]];
    }
    return r;
  });
}

/** Smallest distance between the two spacecraft and its time. */
export function closestPass(h: History): { d: number; t: number } {
  const r = h.col("range");
  let k = -1;
  for (let i = 0; i < r.length; i++) if (Number.isFinite(r[i]) && (k < 0 || r[i] < r[k])) k = i;
  return k < 0 ? { d: NaN, t: NaN } : { d: r[k], t: h.at("t", k) };
}
