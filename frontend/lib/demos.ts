/** Small models behind the interactive parts of the documentation. They illustrate; the engine does not use them. */
import { add, cross, dot, norm, type Arr } from "./astro/math";
import { MU } from "./astro/orbit";

export interface State {
  r: number[];
  v: number[];
}

/** Position and velocity from orbital elements, angles in radians. */
export function stateFrom(a: number, e: number, i: number, raan: number, argp: number, nu: number): State {
  const p = a * (1 - e * e);
  const r = p / (1 + e * Math.cos(nu));
  const k = Math.sqrt(MU / p);
  const [cO, sO, co, so, ci, si] = [Math.cos(raan), Math.sin(raan), Math.cos(argp), Math.sin(argp), Math.cos(i), Math.sin(i)];
  const P = [cO * co - sO * so * ci, sO * co + cO * so * ci, so * si];
  const Q = [-cO * so - sO * co * ci, -sO * so + cO * co * ci, co * si];
  const mix = (x: number, y: number) => P.map((q, j) => x * q + y * Q[j]);
  return { r: mix(r * Math.cos(nu), r * Math.sin(nu)), v: mix(-k * Math.sin(nu), k * (e + Math.cos(nu))) };
}

/** Exact two-body motion over dt for a closed orbit, by Kepler's equation in the change of eccentric anomaly. */
export function kepler(s: State, dt: number): State {
  const R = norm(s.r);
  const a = 1 / (2 / R - dot(s.v, s.v) / MU);
  const sa = Math.sqrt(a);
  const sigma = dot(s.r, s.v) / Math.sqrt(MU);
  const n = Math.sqrt(MU / a ** 3);
  const M = n * dt;
  let E = M;
  for (let k = 0; k < 30; k++) {
    const f = E - (1 - R / a) * Math.sin(E) + (sigma / sa) * (1 - Math.cos(E)) - M;
    const step = f / (1 - (1 - R / a) * Math.cos(E) + (sigma / sa) * Math.sin(E));
    E -= step;
    if (Math.abs(step) < 1e-14 * Math.max(1, Math.abs(E))) break;
  }
  const [sE, c1] = [Math.sin(E), 2 * Math.sin(E / 2) ** 2];
  const f = 1 - (a / R) * c1;
  const g = (a * sigma * c1 + R * sa * sE) / Math.sqrt(MU);
  const r = s.r.map((x, j) => f * x + g * s.v[j]);
  const Rn = norm(r);
  const fd = (-Math.sqrt(MU * a) / (Rn * R)) * sE;
  const gd = 1 - (a / Rn) * c1;
  return { r, v: s.r.map((x, j) => fd * x + gd * s.v[j]) };
}

const axes = (t: State) => {
  const R = norm(t.r);
  const h = cross(t.r, t.v);
  const H = norm(h);
  const x = t.r.map((q) => q / R);
  const z = h.map((q) => q / H);
  return { x, y: cross(z, x), z, rate: H / (R * R) };
};

/** Chaser position in the target's LVLH frame. */
export function toLvlh(target: State, chaser: Arr): number[] {
  const f = axes(target);
  const d = [0, 1, 2].map((k) => chaser[k] - target.r[k]);
  return [dot(d, f.x), dot(d, f.y), dot(d, f.z)];
}

/** Inertial state of a chaser given in the target's LVLH frame; the frame's rotation is added. */
export function fromLvlh(target: State, p: Arr, v: Arr): State {
  const f = axes(target);
  const out = (q: Arr) => [0, 1, 2].map((k) => q[0] * f.x[k] + q[1] * f.y[k] + q[2] * f.z[k]);
  const turned = [v[0] - f.rate * p[1], v[1] + f.rate * p[0], v[2]];
  return { r: add(target.r, out(p)), v: add(target.v, out(turned)) };
}

export type Method = "euler" | "verlet" | "rk4";
export interface Integration {
  x: number[];
  y: number[];
  /** Distance to the exact position at the end, metres. */
  error: number;
  /** Relative change of the orbital energy. */
  energy: number;
  /** Evaluations of the acceleration. */
  work: number;
}
/** A circular orbit integrated with a fixed step. */
export function integrate(method: Method, radius: number, stepsPerOrbit: number, orbits: number): Integration {
  const v0 = Math.sqrt(MU / radius);
  const T = (2 * Math.PI * radius) / v0;
  const h = T / stepsPerOrbit;
  const N = Math.round(stepsPerOrbit * orbits);
  let s = [radius, 0, 0, v0];
  const x = [s[0]];
  const y = [s[1]];
  const acc = (px: number, py: number) => {
    const k = -MU / Math.hypot(px, py) ** 3;
    return [k * px, k * py];
  };
  const f = (q: number[]) => [q[2], q[3], ...acc(q[0], q[1])];
  const plus = (q: number[], d: number[], k: number) => q.map((v, j) => v + k * d[j]);
  let a = acc(s[0], s[1]);
  for (let i = 0; i < N; i++) {
    if (method === "euler") s = plus(s, f(s), h);
    else if (method === "verlet") {
      const [vx, vy] = [s[2] + (h / 2) * a[0], s[3] + (h / 2) * a[1]];
      const [px, py] = [s[0] + h * vx, s[1] + h * vy];
      a = acc(px, py);
      s = [px, py, vx + (h / 2) * a[0], vy + (h / 2) * a[1]];
    } else {
      const k1 = f(s);
      const k2 = f(plus(s, k1, h / 2));
      const k3 = f(plus(s, k2, h / 2));
      const k4 = f(plus(s, k3, h));
      s = s.map((q, j) => q + (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
    }
    x.push(s[0]);
    y.push(s[1]);
  }
  const u = (2 * Math.PI * N) / stepsPerOrbit;
  const E = (q: number[]) => (q[2] ** 2 + q[3] ** 2) / 2 - MU / Math.hypot(q[0], q[1]);
  const E0 = -MU / (2 * radius);
  return {
    x, y,
    error: Math.hypot(s[0] - radius * Math.cos(u), s[1] - radius * Math.sin(u)),
    energy: (E(s) - E0) / Math.abs(E0),
    work: N * (method === "rk4" ? 4 : 1),
  };
}

/** Repeatable random numbers with a normal distribution. */
export function gaussian(seed: number): () => number {
  let a = (seed * 0x9e3779b1) >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

/** Running mean of noisy readings of one constant distance. */
export function averaging(truth: number, sigma: number, n: number, seed: number) {
  const g = gaussian(seed);
  const z: number[] = [];
  const mean: number[] = [];
  const bound: number[] = [];
  let sum = 0;
  for (let k = 1; k <= n; k++) {
    z.push(truth + sigma * g());
    sum += z[k - 1];
    mean.push(sum / k);
    bound.push((3 * sigma) / Math.sqrt(k));
  }
  return { z, mean, bound };
}

export interface FilterRun {
  t: number[];
  /** Estimate minus truth. */
  error: number[];
  /** Measurement minus truth. */
  noise: number[];
  bound: number[];
  nis: number;
  rms: number;
  inside: number;
}
/** One-axis Kalman filter for position and velocity. The truth is pushed by a random acceleration. */
export function filter1d(o: { q: number; r: number; trueQ: number; trueR: number; seed: number; steps?: number; dt?: number }): FilterRun {
  const { q, r, trueQ, trueR, seed, steps = 300, dt = 1 } = o;
  const g = gaussian(seed);
  let [x, v] = [0, 0.2];
  let [ex, ev] = [2, 0];
  let [pxx, pxv, pvv] = [4, 0, 0.25];
  const out: FilterRun = { t: [], error: [], noise: [], bound: [], nis: 0, rms: 0, inside: 0 };
  for (let k = 1; k <= steps; k++) {
    const a = trueQ * g();
    x += v * dt + (a * dt * dt) / 2;
    v += a * dt;
    // predict
    ex += ev * dt;
    const [q11, q12, q22] = [(q * q * dt ** 4) / 4, (q * q * dt ** 3) / 2, q * q * dt * dt];
    [pxx, pxv, pvv] = [pxx + 2 * dt * pxv + dt * dt * pvv + q11, pxv + dt * pvv + q12, pvv + q22];
    // update
    const z = x + trueR * g();
    const S = pxx + r * r;
    const y = z - ex;
    const [k1, k2] = [pxx / S, pxv / S];
    ex += k1 * y;
    ev += k2 * y;
    [pxx, pxv, pvv] = [(1 - k1) * pxx, (1 - k1) * pxv, pvv - k2 * pxv];
    out.t.push(k * dt);
    out.error.push(ex - x);
    out.noise.push(z - x);
    out.bound.push(3 * Math.sqrt(pxx));
    out.nis += (y * y) / S / steps;
    if (Math.abs(ex - x) <= 3 * Math.sqrt(pxx)) out.inside += 1 / steps;
  }
  const late = out.error.slice(30);
  out.rms = Math.sqrt(late.reduce((s, e) => s + e * e, 0) / late.length);
  return out;
}

/** Second-order feedback on one axis with a thrust limit: a = -w^2 x - 2 z w v. */
export function feedback(o: { w: number; zeta: number; limit: number; x0: number; tEnd: number }) {
  const { w, zeta, limit, x0, tEnd } = o;
  const dt = 0.1;
  const out = { t: [0], x: [x0], a: [0], deltaV: 0, overshoot: 0, settled: null as number | null, saturated: 0 };
  let [x, v] = [x0, 0];
  let lastOut = 0;
  for (let k = 1; k * dt <= tEnd; k++) {
    const want = -w * w * x - 2 * zeta * w * v;
    const a = Math.max(-limit, Math.min(limit, want));
    if (a !== want) out.saturated += dt;
    x += v * dt + (a * dt * dt) / 2;
    v += a * dt;
    out.deltaV += Math.abs(a) * dt;
    out.overshoot = Math.max(out.overshoot, -x * Math.sign(x0));
    if (Math.abs(x) > 0.02 * Math.abs(x0)) lastOut = k * dt;
    if (k % 10 === 0) {
      out.t.push(k * dt);
      out.x.push(x);
      out.a.push(a);
    }
  }
  out.settled = lastOut < tEnd - 1 ? lastOut : null;
  return out;
}
