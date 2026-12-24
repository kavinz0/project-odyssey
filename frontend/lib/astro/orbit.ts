/**
 * Display helpers. They draw osculating orbits and free-drift predictions between recorded states.
 * They never feed a result: every number in a chart or report comes from the Python engine.
 */
import { cross, dot, norm, type Arr } from "./math";

export const MU = 3.986004418e14;
export const R_EARTH = 6_378_137;
export const OMEGA_EARTH = 7.292115e-5;

export interface Elements {
  a: number;
  e: number;
  /** Radians. raan and argp are null where they are undefined (equatorial, circular). */
  i: number;
  raan: number | null;
  argp: number | null;
  nu: number;
  period: number | null;
  perigee: number;
  apogee: number | null;
  energy: number;
  h: number;
}

const wrap = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

export function elements(r: Arr, v: Arr): Elements {
  const R = norm(r);
  const V2 = dot(v, v);
  const h = cross(r, v);
  const H = norm(h);
  const rv = dot(r, v);
  const ev = [0, 1, 2].map((k) => ((V2 - MU / R) * r[k] - rv * v[k]) / MU);
  const e = norm(ev);
  const energy = V2 / 2 - MU / R;
  const a = -MU / (2 * energy);
  const i = Math.acos(Math.min(1, Math.max(-1, h[2] / H)));
  const node = [-h[1], h[0], 0];
  const N = norm(node);
  const eq = N / H < 1e-9;
  const circ = e < 1e-9;
  const angle = (p: Arr, q: Arr, s: number) => {
    const c = Math.acos(Math.min(1, Math.max(-1, dot(p, q) / (norm(p) * norm(q)))));
    return s < 0 ? 2 * Math.PI - c : c;
  };
  return {
    a,
    e,
    i,
    raan: eq ? null : wrap(Math.atan2(node[1], node[0])),
    argp: eq || circ ? null : angle(node, ev, ev[2]),
    nu: circ ? (eq ? wrap(Math.atan2(r[1], r[0])) : angle(node, r, r[2])) : angle(ev, r, rv),
    period: a > 0 ? 2 * Math.PI * Math.sqrt(a ** 3 / MU) : null,
    perigee: a * (1 - e) - R_EARTH,
    apogee: a > 0 ? a * (1 + e) - R_EARTH : null,
    energy,
    h: H,
  };
}

/**
 * Points of the osculating ellipse relative to the current position, written as x, y, z triplets into `out`.
 * Samples are packed near the spacecraft (cubic spacing), so the curve stays smooth when the camera is metres away.
 * Working relative to the spacecraft avoids subtracting two large numbers.
 */
export function orbitAround(r: Arr, v: Arr, n: number, out: Float64Array): boolean {
  const R = norm(r);
  const a = 1 / (2 / R - dot(v, v) / MU);
  if (!(a > 0)) return false;
  const sigma = dot(r, v) / Math.sqrt(MU);
  const sa = Math.sqrt(a);
  for (let k = 0; k <= n; k++) {
    const u = (2 * k) / n - 1;
    const dE = Math.PI * u * (0.02 + 0.98 * u * u);
    // Lagrange coefficients in eccentric anomaly change; 1 - cos is written with sin^2 to keep precision.
    const s = Math.sin(dE);
    const c1 = 2 * Math.sin(dE / 2) ** 2;
    const f1 = -(a / R) * c1; // f - 1
    const g = (a * sigma * c1 + R * sa * s) / Math.sqrt(MU);
    out[3 * k] = f1 * r[0] + g * v[0];
    out[3 * k + 1] = f1 * r[1] + g * v[1];
    out[3 * k + 2] = f1 * r[2] + g * v[2];
  }
  return true;
}

/** Clohessy-Wiltshire free motion from state s = [x, y, z, vx, vy, vz] after time t. Position only. */
export function cwPosition(n: number, s: Arr, t: number, out: Arr): Arr {
  const nt = n * t;
  const S = Math.sin(nt);
  const c1 = 2 * Math.sin(nt / 2) ** 2; // 1 - cos
  const [x, y, z, vx, vy, vz] = [s[0], s[1], s[2], s[3], s[4], s[5]];
  out[0] = (1 + 3 * c1) * x + (S / n) * vx + ((2 * c1) / n) * vy;
  out[1] = 6 * (S - nt) * x + y - ((2 * c1) / n) * vx + ((4 * S - 3 * nt) / n) * vy;
  out[2] = (1 - c1) * z + (S / n) * vz;
  return out;
}

/** Geocentric latitude and longitude in radians of an ECI position, given the Earth rotation angle. */
export function subpoint(r: Arr, theta: number): { lat: number; lon: number } {
  const lon = Math.atan2(r[1], r[0]) - theta;
  return { lat: Math.asin(r[2] / norm(r)), lon: Math.atan2(Math.sin(lon), Math.cos(lon)) };
}
