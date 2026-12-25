import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { covarianceEllipse } from "@/lib/analysis";
import { averaging, feedback, filter1d, integrate } from "@/lib/demos";
import { brief, distance, duration, fixed, grouped, met, sig, slug } from "@/lib/format";
import { History } from "@/lib/history";
import { Playback, type PlaybackMeta } from "@/lib/playback";
import { differences, flatten, settingName } from "@/lib/results";
import type { Scenario } from "@/lib/types";

const ramp = (n: number, from = 0) => History.fromColumns(n, { t: Array.from({ length: n }, (_, k) => from + k), x: Array.from({ length: n }, (_, k) => 10 * (from + k)) });

describe("history", () => {
  it("finds the last row at or before a time", () => {
    const h = ramp(10);
    expect([-1, 0, 0.5, 8.999, 9, 50].map((t) => h.index(t))).toEqual([0, 0, 0, 8, 9, 9]);
    expect(new History().index(3)).toBe(-1);
  });
  it("appends blocks, keeps older views valid and grows", () => {
    const h = ramp(600);
    const block = History.fromColumns(600, { t: Array.from({ length: 600 }, (_, k) => 600 + k) });
    const all = new Float64Array(block.rows * (block as unknown as { cols: Float64Array[] })["cols"].length);
    (block as unknown as { cols: Float64Array[] })["cols"].forEach((c, k) => all.set(c.subarray(0, 600), k * 600));
    const epoch = h.epoch;
    h.append(all);
    expect(h.rows).toBe(1200);
    expect(h.at("t", 1199)).toBe(1199);
    expect(h.at("x", 599)).toBe(5990);
    expect(h.epoch).toBe(epoch);
  });
  it("cuts everything from a time on, so a command can replace the future", () => {
    const h = ramp(10);
    const epoch = h.epoch;
    h.truncate(6);
    expect(h.end).toBe(5);
    expect(h.epoch).toBe(epoch + 1);
    h.truncate(100);
    expect(h.epoch).toBe(epoch + 1);
  });
  it("recomputes derived columns only after a change", () => {
    const h = ramp(5);
    const fn = vi.fn((q: History) => q.col("x").map((v) => v * 2));
    expect(h.derived("d", fn)[4]).toBe(80);
    h.derived("d", fn);
    expect(fn).toHaveBeenCalledTimes(1);
    h.truncate(3);
    expect(h.derived("d", fn).length).toBe(3);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("playback", () => {
  let now = 0;
  let queue: ((t: number) => void)[] = [];
  const run = (ms: number, step = 20) => {
    for (const end = now + ms; now < end; ) {
      now += step;
      const q = queue;
      queue = [];
      q.forEach((f) => f(now));
    }
  };
  beforeEach(() => {
    now = 0;
    queue = [];
    vi.stubGlobal("requestAnimationFrame", (f: (t: number) => void) => queue.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => (queue = []));
    vi.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const make = (complete = true) => {
    const p = new Playback();
    p.load({ history: ramp(101), meta: {} as PlaybackMeta, config: null, duration: 100, complete });
    return p;
  };

  it("advances by wall time times speed", () => {
    const p = make();
    p.setSpeed(10);
    p.play();
    run(1000);
    expect(p.t).toBeCloseTo(10, 6);
    p.setSpeed(50);
    run(1000);
    expect(p.t).toBeCloseTo(60, 6);
  });
  it("does not jump after the tab was in the background", () => {
    const p = make();
    p.setSpeed(1);
    p.play();
    run(20);
    now += 60_000;
    run(20);
    expect(p.t).toBeLessThan(0.2);
  });
  it("stops at the end and starts again from the beginning", () => {
    const p = make();
    const end = vi.fn();
    p.onEnd = end;
    p.setSpeed(500);
    p.play();
    run(400);
    expect([p.t, p.playing, p.rate]).toEqual([100, false, 0]);
    expect(end).toHaveBeenCalledOnce();
    p.play();
    expect(p.t).toBe(0);
  });
  it("waits for more data while the run is not finished", () => {
    const p = make(false);
    p.setSpeed(500);
    p.play();
    run(400);
    expect([p.t, p.playing, p.waiting]).toEqual([100, true, true]);
  });
  it("keeps the playhead inside the recorded time", () => {
    const p = make();
    p.seek(-5);
    expect(p.t).toBe(0);
    p.seek(1e9);
    expect(p.t).toBe(100);
  });
});

describe("numbers as text", () => {
  it("uses a minus sign and never shows a negative zero", () => {
    expect(fixed(-1.234)).toBe("−1.23");
    expect(fixed(-0.001)).toBe("0.00");
    expect(grouped(-12345.6, 1)).toBe("−12,345.6");
  });
  it("shows a dash for missing values", () => {
    for (const v of [null, undefined, NaN, Infinity]) expect([fixed(v), grouped(v), sig(v), met(v), duration(v)]).toEqual(Array(5).fill("–"));
  });
  it("shortens numbers for a crowded legend", () => {
    expect([brief(-0.00188), brief(0.3267), brief(-51.412), brief(2e-4), brief(0), brief(null)]).toEqual(["−0.002", "0.327", "−51.4", "2.00×10⁻⁴", "0", "–"]);
  });
  it("keeps significant digits", () => {
    expect([sig(0.012345), sig(1234.5), sig(0), sig(6.02e23), sig(-4.5e-7, 2)]).toEqual(["0.0123", "1,235", "0", "6.02×10²³", "−4.5×10⁻⁷"]);
  });
  it("formats time and distance", () => {
    expect([met(3661), met(59.96, true), duration(45), duration(5400)]).toEqual(["1:01:01", "0:00:59.9", "45 s", "1 h 30 min"]);
    expect([distance(12.3456), distance(2500), distance(25_000)]).toEqual([["12.346", "m"], ["2,500.0", "m"], ["25.000", "km"]]);
  });
  it("makes safe file names", () => expect(slug("Mission: Ä/B  #2!")).toBe("mission-b-2"));
});

describe("comparing configurations", () => {
  const a = { name: "A", seed: 1, guidance: { algorithm: "pid", hold_m: [1, 2] } } as unknown as Scenario;
  const b = { name: "B", seed: 2, guidance: { algorithm: "pid", hold_m: [1, 3] } } as unknown as Scenario;
  it("lists only what differs, without the name", () => {
    expect(differences([a, b])).toEqual([
      { path: "seed", values: ["1", "2"] },
      { path: "guidance.hold_m", values: ["1, 2", "1, 3"] },
    ]);
    expect(differences([a, a])).toEqual([]);
  });
  it("keeps vectors together and names settings in words", () => {
    expect(flatten(a)["guidance.hold_m"]).toBe("1, 2");
    expect(settingName("navigation.sigma_position_m")).toBe("Navigation, sigma position");
  });
});

it("finds the axes of an error ellipse", () => {
  const e = covarianceEllipse(9, 1, 0, 1);
  expect([e.a, e.b, e.angle]).toEqual([3, 1, 0]);
  expect(covarianceEllipse(2, 2, 1, 1).angle).toBeCloseTo(Math.PI / 4, 12);
});

describe("demonstrations in the lessons", () => {
  it("RK4 is of fourth order and Euler gains energy", () => {
    const r = 6.8e6;
    const ratio = integrate("rk4", r, 200, 1).error / integrate("rk4", r, 400, 1).error;
    expect(ratio).toBeGreaterThan(14);
    expect(ratio).toBeLessThan(36);
    expect(integrate("euler", r, 200, 2).energy).toBeGreaterThan(0.05);
    expect(Math.abs(integrate("verlet", r, 200, 20).energy)).toBeLessThan(1e-3);
  });
  it("averaging improves with the square root of the number", () => {
    const rms = (n: number) => Math.sqrt(Array.from({ length: 300 }, (_, s) => (averaging(10, 1, n, s + 1).mean.at(-1)! - 10) ** 2).reduce((p, q) => p + q, 0) / 300);
    expect(rms(100)).toBeGreaterThan(0.08);
    expect(rms(100)).toBeLessThan(0.12);
  });
  it("the filter is consistent when it is told the truth and overconfident when it is not", () => {
    const mean = (r: number, q: number) => Array.from({ length: 40 }, (_, s) => filter1d({ q, r, trueQ: 0.02, trueR: 0.5, seed: s + 1 }).nis).reduce((p, v) => p + v, 0) / 40;
    expect(mean(0.5, 0.02)).toBeGreaterThan(0.93);
    expect(mean(0.5, 0.02)).toBeLessThan(1.07);
    expect(mean(0.2, 0.02)).toBeGreaterThan(2);
  });
  it("feedback settles, and overshoots only when damping is low", () => {
    const good = feedback({ w: 0.05, zeta: 1, limit: 0.1, x0: 10, tEnd: 400 });
    expect(good.settled).toBeGreaterThan(100);
    expect(good.settled).toBeLessThan(130);
    expect(good.overshoot).toBeLessThan(0.01);
    expect(feedback({ w: 0.05, zeta: 0.2, limit: 0.1, x0: 10, tEnd: 400 }).overshoot).toBeGreaterThan(4);
  });
});
