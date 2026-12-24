/** The formulas repeated in the interface, compared with values computed by the Python engine. */
import { describe, expect, it } from "vitest";
import { closestApproach, cwPositionRows, portView } from "@/lib/analysis";
import { cwPosition, elements, orbitAround } from "@/lib/astro/orbit";
import { parseHistory } from "@/lib/binary";
import { COLUMNS } from "@/lib/columns";
import { fromLvlh, kepler, stateFrom, toLvlh } from "@/lib/demos";
import { History } from "@/lib/history";
import fx from "./fixtures/engine.json";

const near = (got: ArrayLike<number>, want: ArrayLike<number>, tol: number) => {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i++) expect(Math.abs(got[i] - want[i]), `component ${i}: ${got[i]} against ${want[i]}`).toBeLessThanOrEqual(tol);
};
const bytes = () => Uint8Array.from(atob(fx.history.message), (c) => c.charCodeAt(0));

it("knows the recorded columns in the order of the engine", () => {
  expect([...COLUMNS]).toEqual(fx.columns);
});

describe("orbits", () => {
  it.each(fx.orbits)("elements to state and back, case %#", (o) => {
    const [a, e, i, raan, argp, nu] = o.elements;
    const s = stateFrom(a, e, i, raan, argp, nu);
    near(s.r, o.r, 1e-5);
    near(s.v, o.v, 1e-8);
    const el = elements(o.r, o.v);
    near([el.a, el.e, el.i, el.raan!], [a, e, i, raan], 1e-2);
    expect(el.e).toBeCloseTo(e, 9);
    expect(el.i).toBeCloseTo(i, 9);
    expect(el.raan).toBeCloseTo(raan, 9);
    expect(el.argp).toBeCloseTo(argp, 6);
    expect(el.nu).toBeCloseTo(nu, 6);
  });
  it.each(fx.orbits)("moves along the orbit like the engine, case %#", (o) => {
    const s = kepler({ r: o.r, v: o.v }, o.dt);
    near(s.r, o.r1, 1e-4);
    near(s.v, o.v1, 1e-7);
  });
  it("draws an orbit that passes through the spacecraft and closes", () => {
    const { r, v } = fx.orbits[1];
    const out = new Float64Array(3 * 181);
    expect(orbitAround(r, v, 180, out)).toBe(true);
    const el = elements(r, v);
    for (let k = 0; k <= 180; k += 9) {
      const p = [0, 1, 2].map((j) => out[3 * k + j] + r[j]);
      const R = Math.hypot(...p);
      expect(R).toBeGreaterThan(el.perigee + 6_378_137 - 1);
      expect(R).toBeLessThan(el.apogee! + 6_378_137 + 1);
    }
    near(out.subarray(0, 3), out.subarray(540, 543), 1e-3);
  });
});

describe("relative motion", () => {
  it.each(fx.relative)("LVLH to inertial and back, case %#", (c) => {
    const s = fromLvlh(fx.target, c.rho, c.rate);
    near(s.r, c.rc, 1e-5);
    near(s.v, c.vc, 1e-8);
    near(toLvlh(fx.target, c.rc), c.rho, 1e-5);
  });
  it.each(fx.coast)("Clohessy-Wiltshire drift, case %#", (c) => {
    near(cwPosition(fx.mean_motion, c.state, c.t, [0, 0, 0]), c.at.slice(0, 3), 1e-8);
    const rows = cwPositionRows(fx.mean_motion, c.t);
    near(rows.map((r) => r.reduce((s, q, k) => s + q * c.state[k], 0)), c.at.slice(0, 3), 1e-8);
  });
  it.each(fx.coast)("closest approach, case %#", (c) => {
    const got = closestApproach(fx.mean_motion, c.state, c.horizon);
    expect(got.distance).toBeCloseTo(c.distance, 3);
    expect(Math.abs(got.dt - c.dt)).toBeLessThan(0.5);
  });
  it("gives the closest distance a spread from the covariance", () => {
    const cov = [4, 9, 1, 0, 0, 0, 1e-4, 1e-4, 1e-4];
    const now = closestApproach(fx.mean_motion, [100, 0, 0, 5, 0, 0], 60, cov);
    expect(now.dt).toBe(0);
    expect(now.sigma).toBeCloseTo(2, 9);
  });
});

it.each(fx.ports)("sees the docking port like the engine, case %#", (c) => {
  const p = portView(c.rho, c.qc, c.qt, c.chaser, c.target);
  expect(p.gap).toBeCloseTo(c.gap, 9);
  expect(Math.hypot(p.y, p.z)).toBeCloseTo(c.lateral, 9);
  expect((Math.abs(p.roll) * Math.PI) / 180).toBeCloseTo(Math.abs(c.roll_error), 9);
  const tilt = Math.atan(Math.hypot(Math.tan((p.ay * Math.PI) / 180), Math.tan((p.az * Math.PI) / 180)));
  expect(tilt).toBeCloseTo(c.orientation_error, 6);
});

describe("history block", () => {
  it("is read without loss", () => {
    const { header, data } = parseHistory(bytes().buffer);
    expect(header.rows).toBe(fx.history.rows);
    const h = History.from(data);
    expect([...h.col("t")]).toEqual(fx.history.t);
    expect([...h.col("x")]).toEqual(fx.history.x);
    expect([...h.col("phase")]).toEqual(fx.history.phase);
  });
  it("is refused when it is something else", () => {
    const b = bytes();
    b[0] = 0;
    expect(() => parseHistory(b.buffer)).toThrow(/unknown history format/);
  });
});
