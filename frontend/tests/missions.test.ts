/** Missions, grading and progress. The presets are the ones of the engine, stored in fixtures/presets.json. */
import { describe, expect, it } from "vitest";
import type { Experiment } from "@/lib/api";
import { LIMIT_TERM, TERMS } from "@/lib/glossary";
import { History } from "@/lib/history";
import { LESSONS } from "@/lib/lessons";
import { changedOutside, configure, currentStep, evaluate, initialValues, measuredPeriod, missionById, missionOfSource, MISSIONS, readValues, type Flight, type Values } from "@/lib/missions";
import { recommended, useProgress } from "@/lib/progress";
import { design, judgeResearch, questions } from "@/lib/research";
import type { Preset } from "@/lib/types";
import { place } from "@/lib/words";
import raw from "./fixtures/presets.json";

const presets = raw as unknown as Preset[];
const get = (id: string) => missionById(id)!;
const flown = MISSIONS.filter((m) => m.id !== "research-challenge");

/** A circular orbit with the given period, one state per 10 s. */
const orbit = (T: number, end: number) => {
  const n = Math.floor(end / 10) + 1;
  const t = Array.from({ length: n }, (_, i) => i * 10);
  const a = (2 * Math.PI) / T;
  const zero = t.map(() => 0);
  return History.fromColumns(n, { t, trx: t.map((s) => 7e6 * Math.cos(a * s)), try: t.map((s) => 7e6 * Math.sin(a * s)), trz: zero, y: zero, phase: zero });
};
const flight = (id: string, v: Values, f: Partial<Flight>): Flight => ({
  config: configure(get(id), presets, v)!, history: orbit(5600, 6000), metrics: { violation_count: 0 }, outcome: "docked", reasons: [], commands: [], ...f,
});

describe("mission definitions", () => {
  it("are numbered, linked in order and point to existing lessons and terms", () => {
    MISSIONS.forEach((m, i) => {
      expect(m.number).toBe(i + 1);
      expect(m.next).toBe(MISSIONS[i + 1]?.id ?? null);
      expect(LESSONS.map((l) => l.slug)).toContain(m.lesson);
      for (const t of [...m.terms, ...m.choices.map((c) => c.term), ...m.steps.map((s) => s.term)]) expect(TERMS).toHaveProperty(t);
    });
  });
  it("explain every term with existing lessons and cover every limit", () => {
    for (const t of Object.values(TERMS)) {
      for (const k of ["name", "simple", "why", "technical", "unit"] as const) expect(t[k], `${t.name}.${k}`).toBeTruthy();
      if (t.lesson) expect(LESSONS.map((l) => l.slug)).toContain(t.lesson);
    }
    for (const t of Object.values(LIMIT_TERM)) expect(TERMS).toHaveProperty(t);
  });
  it.each(flown)("$name: decisions are written to the scenario and read back", (m) => {
    const c = configure(m, presets, initialValues(m))!;
    expect(readValues(m, c)).toEqual(initialValues(m));
    for (const ch of m.choices) {
      const other = ch.options ? ch.options[0].value : ch.range!.max;
      expect(readValues(m, configure(m, presets, { ...initialValues(m), [ch.id]: other })!)[ch.id]).toBe(other);
    }
  });
  it("keep the contact speed at or below the approach speed", () => {
    const settle = get("final-approach").settle!;
    expect(settle({ approach: 0.1, contact: 0.14 }, "approach")).toEqual({ approach: 0.1, contact: 0.1 });
    expect(settle({ approach: 0.1, contact: 0.14 }, "contact")).toEqual({ approach: 0.15, contact: 0.14 });
    expect(settle({ approach: 0.3, contact: 0.14 }, "contact")).toEqual({ approach: 0.3, contact: 0.14 });
  });
  it("are recognised by the source of a run", () => {
    expect(missionOfSource("mission:docking")?.name).toBe("Docking");
    expect(missionOfSource("preset:full-mission")).toBeNull();
    expect(missionOfSource(null)).toBeNull();
  });
});

describe("grading", () => {
  it("measures the period from the flown angle", () => {
    expect(measuredPeriod(orbit(5760, 6000))! / 60).toBeCloseTo(96, 3);
    expect(measuredPeriod(orbit(5760, 5000))).toBeNull();
  });
  it("follows the numbers of the flight", () => {
    const grade = (T: number) => evaluate(get("first-orbit"), flight("first-orbit", {}, { history: orbit(T * 60, 6300), outcome: "propagation_complete" }), presets).grade;
    expect([92.9, 95.6, 95.8, 96.05].map(grade)).toEqual([0, 1, 2, 3]);
  });
  it("passes a docking only when every goal is met", () => {
    const m = get("docking");
    const run = (f: Partial<Flight>) => evaluate(m, flight("docking", initialValues(m), f), presets);
    expect(run({ metrics: { delta_v_mps: 2.6, final_lateral_offset_m: 0.01, violation_count: 0 } }).grade).toBe(3);
    expect(run({ metrics: { delta_v_mps: 4.7, violation_count: 0 } }).passed).toBe(false);
    expect(run({ metrics: { delta_v_mps: 2.6, violation_count: 1 } }).passed).toBe(false);
    expect(run({ outcome: "docking_failed", metrics: { delta_v_mps: 2.6, violation_count: 0 } }).passed).toBe(false);
    // Missing figures never count as met.
    expect(run({ metrics: {} }).passed).toBe(false);
  });
  it("does not count flights with other settings or with reduced noise", () => {
    const m = get("docking");
    const f = flight("docking", initialValues(m), { metrics: { delta_v_mps: 2.6, violation_count: 0 } });
    expect(changedOutside(m, presets, f.config)).toEqual([]);
    expect(evaluate(m, f, presets).counted).toBe(true);
    const wider = structuredClone(f.config);
    wider.constraints.corridor_half_angle_deg += 10;
    expect(evaluate(m, { ...f, config: wider }, presets).counted).toBe(false);
    const quiet = (scale: number) => evaluate(m, { ...f, commands: [{ t: 10, kind: "set_noise_scale", params: { scale } }] as unknown as Flight["commands"] }, presets).counted;
    expect(quiet(0.2)).toBe(false);
    expect(quiet(3)).toBe(true);
  });
  it("finds the current step from the recorded state", () => {
    const m = get("first-orbit");
    const h = orbit(6000, 6300);
    const at = (i: number) => currentStep(m.steps, { h, i, t: i * 10, duration: 6300, config: configure(m, presets, {})!, status: null, hold: null });
    expect(at(0)).toMatchObject({ index: 0, progress: 0 });
    expect(at(75).index).toBe(0);
    expect(at(200).index).toBe(1);
    expect(at(450).index).toBe(2);
    expect(at(610)).toMatchObject({ index: 2, total: 1 });
  });
});

describe("progress", () => {
  const m = get("docking");
  const f = (dv: number, seed: string) => ({ flight: flight("docking", { ...initialValues(m), law: seed }, { metrics: { delta_v_mps: dv, violation_count: 0, final_closing_speed_mps: 0.05, final_lateral_offset_m: 0.03 } }) });
  const store = () => useProgress.getState();
  const fly = (id: string, dv: number, law = "lqr") => {
    const x = f(dv, law).flight;
    return store().record("docking", id, evaluate(m, x, presets), x);
  };
  it("counts a flight once and keeps the best", () => {
    store().clear();
    expect(recommended(store().records)?.id).toBe("first-orbit");
    expect(fly("a", 4.7)!.milestones.map((x) => x.id)).toEqual(["first-flight"]);
    expect(fly("a", 4.7)).toBeNull();
    expect(store().records.docking).toMatchObject({ attempts: 1, passed: false, best: null });
    expect(fly("b", 3.5)!.milestones.map((x) => x.id)).toContain("second-look");
    expect(fly("c", 2.8)!.best).toBe(true);
    expect(fly("d", 3.9)!.best).toBe(false);
    expect(store().records.docking).toMatchObject({ attempts: 4, passed: true, grade: 3, best: { run: "c" } });
  });
  it("needs three laws for the milestone", () => {
    store().clear();
    fly("a", 3, "lqr");
    expect(fly("b", 3, "pid")!.milestones.map((x) => x.id)).not.toContain("three-laws");
    expect(fly("c", 3, "proportional")!.milestones.map((x) => x.id)).toContain("three-laws");
  });
});

describe("research challenge", () => {
  const laws = ["lqr", "pid"] as const;
  const s = (mean: number, sd: number) => ({ mean, sd, min: mean - sd, max: mean + sd, n: 3 });
  const e = (dvPid: number) => ({
    id: "e", name: "x", model_version: "1", config: presets[0].config, cases: [],
    plan: laws.flatMap((algorithm) => [1, 3].flatMap((noise_scale) => [1, 2, 3].map((seed) => ({ algorithm, noise_scale, seed })))),
    completed: [...Array(12).keys()],
    groups: laws.flatMap((algorithm) => [1, 3].map((noise_scale) => ({
      algorithm, noise_scale, runs: 3, succeeded: 3,
      stats: { delta_v_mps: s(algorithm === "lqr" ? 4 : dvPid, 0.1), rms_tracking_error_m: s((algorithm === "lqr" ? 0.1 : 0.3) * noise_scale, 0.01) },
    }))),
  }) as unknown as Experiment;
  it("checks the design", () => {
    expect(design(e(3)).every((c) => c.ok)).toBe(true);
    expect(design({ ...e(3), completed: [0] }).at(-1)!.ok).toBe(false);
  });
  it("takes the answers from the data", () => {
    expect(questions(e(3)).map((q) => q.answer)).toEqual(["pid", "yes", "pid"]);
    expect(questions(e(3.95)).map((q) => q.answer)).toEqual(["pid", "no", "pid"]);
    expect(judgeResearch(e(3), { cheapest: "pid", chance: "yes", noise: "pid" }).passed).toBe(true);
    expect(judgeResearch(e(3), { cheapest: "lqr", chance: "yes", noise: "pid" }).passed).toBe(false);
  });
});

it("describes a relative position in words", () => {
  expect(place(-300, -6000, 0)).toBe("6,000 m behind, 300 m below");
  expect(place(0, 12_000, 0)).toBe("12.0 km ahead");
  expect(place(2, 0, -5)).toBe("5.0 m to the right, 2.0 m above");
  expect(place(0, 0, 0)).toBe("At the target");
  expect(place(NaN, 0, 0)).toBe("Unknown");
});
