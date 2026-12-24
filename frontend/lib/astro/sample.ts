import type { History } from "../history";
import { lvlhQuaternion, slerp } from "./math";

/** Interpolated state at one instant. The object and its arrays are reused every frame. */
export class Sample {
  valid = false;
  t = 0;
  index = -1;
  target = new Float64Array(3);
  targetV = new Float64Array(3);
  /** Chaser position minus target position, ECI axes, metres. */
  rel = new Float64Array(3);
  chaserV = new Float64Array(3);
  hasChaser = false;
  qTarget = [0, 0, 0, 1];
  qChaser = [0, 0, 0, 1];
  /** LVLH to ECI. */
  qLvlh = [0, 0, 0, 1];
  lvlh = new Float64Array(3);
  lvlhV = new Float64Array(3);
  est = new Float64Array(3);
  estV = new Float64Array(3);
  acc = new Float64Array(3);
  sunlit = 1;
}

const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];

const TP = ["trx", "try", "trz"] as const;
const TV = ["tvx", "tvy", "tvz"] as const;
const CP = ["crx", "cry", "crz"] as const;
const CV = ["cvx", "cvy", "cvz"] as const;
const LP = ["x", "y", "z"] as const;
const LV = ["vx", "vy", "vz"] as const;
const EP = ["ex", "ey", "ez"] as const;
const EV = ["evx", "evy", "evz"] as const;
const AC = ["ax", "ay", "az"] as const;
const CQ = ["cqx", "cqy", "cqz", "cqw"] as const;
const TQ = ["tqx", "tqy", "tqz", "tqw"] as const;

/** Cubic Hermite in position using the recorded velocities; the velocity is its derivative. */
export function sampleAt(h: History, t: number, s: Sample): Sample {
  const i = h.index(t);
  s.valid = i >= 0;
  s.t = t;
  s.index = i;
  if (i < 0) return s;
  const j = Math.min(i + 1, h.rows - 1);
  const t0 = h.at("t", i);
  const dt = h.at("t", j) - t0;
  const u = dt > 0 ? Math.min(1, Math.max(0, (t - t0) / dt)) : 0;
  const h00 = (1 + 2 * u) * (1 - u) ** 2;
  const h10 = u * (1 - u) ** 2 * dt;
  const h01 = u * u * (3 - 2 * u);
  const h11 = u * u * (u - 1) * dt;
  s.hasChaser = Number.isFinite(h.at("crx", i));
  for (let k = 0; k < 3; k++) {
    const p0 = h.at(TP[k], i);
    const p1 = h.at(TP[k], j);
    const v0 = h.at(TV[k], i);
    const v1 = h.at(TV[k], j);
    // Offsets from p0 keep the arithmetic well conditioned.
    s.target[k] = p0 + h01 * (p1 - p0) + h10 * v0 + h11 * v1;
    s.targetV[k] = v0 + u * (v1 - v0);
    if (s.hasChaser) {
      const d0 = h.at(CP[k], i) - p0;
      const d1 = h.at(CP[k], j) - p1;
      const w0 = h.at(CV[k], i);
      const w1 = h.at(CV[k], j);
      s.rel[k] = h00 * d0 + h01 * d1 + h10 * (w0 - v0) + h11 * (w1 - v1);
      s.chaserV[k] = w0 + u * (w1 - w0);
      const a0 = h.at(LV[k], i);
      const a1 = h.at(LV[k], j);
      s.lvlh[k] = h00 * h.at(LP[k], i) + h01 * h.at(LP[k], j) + h10 * a0 + h11 * a1;
      s.lvlhV[k] = a0 + u * (a1 - a0);
      s.est[k] = h.at(EP[k], i) + u * (h.at(EP[k], j) - h.at(EP[k], i));
      s.estV[k] = h.at(EV[k], i) + u * (h.at(EV[k], j) - h.at(EV[k], i));
      s.acc[k] = h.at(AC[k], i);
    } else {
      s.rel[k] = 0;
    }
  }
  if (Number.isFinite(h.at("tqw", i))) {
    for (let k = 0; k < 4; k++) {
      P0[k] = h.at(TQ[k], i);
      P1[k] = h.at(TQ[k], j);
    }
    slerp(P0, P1, u, s.qTarget);
  }
  if (Number.isFinite(h.at("cqw", i))) {
    for (let k = 0; k < 4; k++) {
      P0[k] = h.at(CQ[k], i);
      P1[k] = h.at(CQ[k], j);
    }
    slerp(P0, P1, u, s.qChaser);
  }
  lvlhQuaternion(s.target, s.targetV, s.qLvlh);
  const l0 = h.at("sunlit", i);
  s.sunlit = Number.isFinite(l0) ? l0 + u * (h.at("sunlit", j) - l0) : 1;
  return s;
}
