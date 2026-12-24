/** Small calculations made for display. The engine does not use any of them. */
import { rotate, type Arr } from "./astro/math";

/** Position rows (3 by 6) of the Clohessy-Wiltshire transition matrix. x radial, y along-track, z cross-track. */
export function cwPositionRows(n: number, t: number): number[][] {
  const nt = n * t;
  const s = Math.sin(nt);
  const c = Math.cos(nt);
  const c1 = 2 * Math.sin(nt / 2) ** 2; // 1 - cos, without cancellation
  return [
    [4 - 3 * c, 0, 0, s / n, (2 * c1) / n, 0],
    [6 * (s - nt), 1, 0, (-2 * c1) / n, (4 * s - 3 * nt) / n, 0],
    [0, 0, c, 0, 0, s / n],
  ];
}

const apply = (m: number[][], s: Arr) => m.map((r) => r.reduce((a, v, k) => a + v * s[k], 0));

export interface Approach {
  /** Seconds from now. */
  dt: number;
  distance: number;
  position: number[];
  /** Standard deviation of that distance, NaN without a covariance. */
  sigma: number;
}

/**
 * Smallest distance to the target within `horizon` if thrust stopped now, from the linear model.
 * cov: [xx, yy, zz, xy, xz, yz, vxx, vyy, vzz]. Position-velocity terms are not recorded, so they count as zero.
 */
export function closestApproach(n: number, state: Arr, horizon: number, cov?: Arr): Approach {
  const at = (t: number) => Math.hypot(...apply(cwPositionRows(n, t), state));
  const N = 720;
  let best = 0;
  let min = Infinity;
  for (let i = 0; i <= N; i++) {
    const d = at((horizon * i) / N);
    if (d < min) [min, best] = [d, i];
  }
  // Golden-section search inside the neighbouring samples.
  let [a, b] = [Math.max(0, best - 1), Math.min(N, best + 1)].map((i) => (horizon * i) / N);
  const g = (Math.sqrt(5) - 1) / 2;
  for (let k = 0; k < 40; k++) {
    const c = b - g * (b - a);
    const d = a + g * (b - a);
    if (at(c) < at(d)) b = d;
    else a = c;
  }
  let dt = (a + b) / 2;
  for (const edge of [0, horizon]) if (at(edge) <= at(dt)) dt = edge;
  const m = cwPositionRows(n, dt);
  const position = apply(m, state);
  const distance = Math.hypot(...position);
  let sigma = NaN;
  if (cov && distance > 0) {
    const u = position.map((v) => v / distance);
    const w = [0, 1, 2, 3, 4, 5].map((k) => u[0] * m[0][k] + u[1] * m[1][k] + u[2] * m[2][k]);
    const [xx, yy, zz, xy, xz, yz, vx, vy, vz] = cov;
    const q =
      w[0] ** 2 * xx + w[1] ** 2 * yy + w[2] ** 2 * zz + 2 * (w[0] * w[1] * xy + w[0] * w[2] * xz + w[1] * w[2] * yz) +
      w[3] ** 2 * vx + w[4] ** 2 * vy + w[5] ** 2 * vz;
    sigma = Math.sqrt(Math.max(0, q));
  }
  return { dt, distance, position, sigma };
}

/** Axes of the k-sigma ellipse of a 2 by 2 covariance. The angle is from the first coordinate to the long axis. */
export function covarianceEllipse(xx: number, yy: number, xy: number, k = 3): { a: number; b: number; angle: number } {
  const m = (xx + yy) / 2;
  const d = Math.hypot((xx - yy) / 2, xy);
  return { a: k * Math.sqrt(Math.max(0, m + d)), b: k * Math.sqrt(Math.max(0, m - d)), angle: Math.atan2(2 * xy, xx - yy) / 2 };
}

export interface PortView {
  /** Port-to-port distance along the target port axis, metres. */
  gap: number;
  /** Offset of the chaser port in the target port plane, target body y and z, metres. */
  y: number;
  z: number;
  /** Direction of the chaser docking axis against the ideal one, degrees, same two axes. */
  ay: number;
  az: number;
  /** Degrees about the docking axis. */
  roll: number;
}

const X = [1, 0, 0];
const Y = [0, 1, 0];
const Z = [0, 0, 1];
const dot3 = (a: Arr, b: Arr) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const DEG = 180 / Math.PI;

/** The two docking ports as seen from the target port. Mirrors docking/geometry.py; a test compares both. */
export function portView(rel: Arr, qChaser: Arr, qTarget: Arr, armChaser: number, armTarget: number): PortView {
  const [xt, yt, zt] = [X, Y, Z].map((v) => rotate(qTarget, v, [0, 0, 0]));
  const xc = rotate(qChaser, X, [0, 0, 0]);
  const zc = rotate(qChaser, Z, [0, 0, 0]);
  const d = [0, 1, 2].map((i) => rel[i] + armChaser * xc[i] - armTarget * xt[i]);
  const k = dot3(zc, xt);
  const zp = zc.map((v: number, i: number) => v - k * xt[i]);
  const cross = [zt[1] * zp[2] - zt[2] * zp[1], zt[2] * zp[0] - zt[0] * zp[2], zt[0] * zp[1] - zt[1] * zp[0]];
  const along = -dot3(xc, xt);
  return {
    gap: dot3(d, xt),
    y: dot3(d, yt),
    z: dot3(d, zt),
    ay: Math.atan2(dot3(xc, yt), along) * DEG,
    az: Math.atan2(dot3(xc, zt), along) * DEG,
    roll: Math.atan2(dot3(cross, xt), dot3(zt, zp)) * DEG,
  };
}
