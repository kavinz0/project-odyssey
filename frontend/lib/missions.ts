/**
 * The guided missions. A mission is a preset of the engine, a few decisions that are real scenario values, and goals.
 * Everything that is judged here comes from the finished run: the engine flies it, this file only compares numbers.
 */
import { PHASE } from "./columns";
import { duration, fixed, grouped, met } from "./format";
import type { TermKey } from "./glossary";
import type { History } from "./history";
import type { CameraMode, Layers } from "./scene-store";
import { flatten } from "./results";
import type { EngineStatus, Metrics, OperatorCommand, Outcome, Preset, Scenario, Vec3 } from "./types";

export type MissionId = "first-orbit" | "closing-the-gap" | "rendezvous" | "final-approach" | "docking" | "research-challenge";
export type Value = number | string;
export type Values = Record<string, Value>;

/** A decision the student makes before launch. It is one or two settings of the scenario. */
export interface Choice {
  id: string;
  label: string;
  term: TermKey;
  help: string;
  initial: Value;
  /** A slider. */
  range?: { min: number; max: number; step: number; unit: string; digits: number; low: string; high: string };
  /** Or a short list. */
  options?: { value: string; label: string; hint: string }[];
  read: (c: Scenario) => Value;
  write: (c: Scenario, v: Value) => void;
}

/** The recorded state at the playhead. */
export interface Look {
  h: History;
  i: number;
  t: number;
  duration: number;
  config: Scenario;
  status: EngineStatus | null;
  hold: Vec3 | null;
}

export interface Step {
  id: string;
  title: string;
  text: string;
  why: string;
  term: TermKey;
  /** Share of the step that is done, 0 to 1, from the recorded state. */
  progress: (x: Look) => number;
  /** The number behind the bar. */
  reading: (x: Look) => string;
}

export interface Criterion {
  id: string;
  label: string;
  term?: TermKey;
  value: string;
  goal: string;
  ok: boolean;
}

export interface Flight {
  config: Scenario;
  history: History;
  metrics: Partial<Metrics>;
  outcome: Outcome | null;
  reasons: string[];
  commands: OperatorCommand[];
}

export interface Result {
  /** False when settings outside the mission were changed. Such a flight is shown but not counted. */
  counted: boolean;
  note?: string;
  passed: boolean;
  /** 0 not passed, 1 passed, 2 and 3 with one or both precision goals. */
  grade: 0 | 1 | 2 | 3;
  goals: Criterion[];
  precision: Criterion[];
  /** One sentence on what happened and one on what to try. */
  summary: string;
  advice: string;
  /** The figure that is kept as personal best. Lower is better. */
  score: { label: string; value: number; shown: string } | null;
}

export const GRADE = ["Not yet", "Passed", "Good", "Excellent"] as const;
export type Difficulty = "Beginner" | "Intermediate" | "Advanced" | "Expert";

export interface Mission {
  id: MissionId;
  number: number;
  name: string;
  difficulty: Difficulty;
  minutes: number;
  concept: string;
  tagline: string;
  /** Situation and task, in the words of the briefing. */
  story: string[];
  goal: string;
  learn: string[];
  /** Terms and lesson that go with the concept. */
  terms: TermKey[];
  lesson: string;
  /** What the student should take away. Shown after the flight. */
  takeaway: string;
  next: MissionId | null;
  camera: CameraMode;
  layers: Partial<Layers>;
  preset: string;
  base: (c: Scenario) => void;
  choices: Choice[];
  /** Keeps decisions possible together. `changed` is the one the student has just moved, so the other one gives way. */
  settle?: (v: Values, changed: string) => Values;
  steps: Step[];
  judge: (f: Flight) => Omit<Result, "counted" | "passed" | "grade" | "note">;
}

const clamp = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const num = (v: Value) => Number(v);

/** Angle in radians that the target has flown around the Earth, summed over the recorded states. */
export const angleFlown = (h: History) =>
  h.derived("angle", () => {
    const [x, y, z] = [h.col("trx"), h.col("try"), h.col("trz")];
    const out = new Float64Array(h.rows);
    for (let i = 1; i < h.rows; i++) {
      const d = x[i] * x[i - 1] + y[i] * y[i - 1] + z[i] * z[i - 1];
      const n = Math.hypot(x[i], y[i], z[i]) * Math.hypot(x[i - 1], y[i - 1], z[i - 1]);
      out[i] = out[i - 1] + Math.acos(Math.min(1, d / n));
    }
    return out;
  });

/** Time in seconds until the target has gone once around, or null if the run ends before that. */
export function measuredPeriod(h: History): number | null {
  const a = angleFlown(h);
  const i = a.findIndex((v) => v >= 2 * Math.PI);
  if (i < 1) return null;
  const f = (2 * Math.PI - a[i - 1]) / (a[i] - a[i - 1]);
  const t = h.col("t");
  return t[i - 1] + f * (t[i] - t[i - 1]);
}

/** Smallest distance reached up to each state. */
const closest = (h: History) =>
  h.derived("closest", () => {
    let m = Infinity;
    return h.col("range").map((v) => (m = Math.min(m, v)));
  });
/** Smallest distance to the hold point up to each state. */
const toHold = (h: History, p: Vec3) =>
  h.derived(`hold:${p.join()}`, () => {
    const [x, y, z] = [h.col("x"), h.col("y"), h.col("z")];
    let m = Infinity;
    return x.map((v, i) => (m = Math.min(m, Math.hypot(v - p[0], y[i] - p[1], z[i] - p[2]))));
  });
/** Largest share of a limit that was used on the whole flight. The model range is a property of the equations, not of the flying. */
export function largestShare(h: History): number {
  let m = 0;
  for (const c of ["c_corridor", "c_closing_speed", "c_orientation", "c_keep_out", "c_range_bound", "c_navigation"] as const)
    for (const v of h.col(c)) if (v > m) m = v;
  return m;
}

const phase = (x: Look) => x.h.at("phase", x.i);
const ended = (p: number) => p === PHASE.completed || p === PHASE.failed || p === PHASE.aborted;

const FIX: Step = {
  id: "fix",
  title: "Find out where you are",
  text: "Tern collects its first sensor readings and works out its position.",
  why: "A transfer is only as good as the position it starts from. The uncertainty has to shrink before the engines may fire.",
  term: "nav3s",
  progress: (x) => (phase(x) >= PHASE.rendezvous ? 1 : 0),
  reading: (x) => (Number.isFinite(x.h.at("nav3s", x.i)) ? `Uncertainty ${fixed(x.h.at("nav3s", x.i), 1)} m` : "Waiting for readings"),
};
const CROSS: Step = {
  id: "cross",
  title: "Fly to the hold point",
  text: "Reduce the distance to the hold point behind Meridian and stop there.",
  why: "The path is curved because Tern flies through a rotating frame. The first burn aims, the second one stops.",
  term: "holdPoint",
  progress: (x) => {
    if (phase(x) >= PHASE.approach) return 1;
    if (!x.hold) return 0;
    const d = toHold(x.h, x.hold);
    return Math.min(0.99, clamp(1 - d[x.i] / d[0]));
  },
  reading: (x) => (x.hold ? `${grouped(Math.hypot(x.h.at("x", x.i) - x.hold[0], x.h.at("y", x.i) - x.hold[1], x.h.at("z", x.i) - x.hold[2]))} m to the hold point` : ""),
};
const CORRIDOR: Step = {
  id: "corridor",
  title: "Approach the target",
  text: "Reduce the distance to Meridian while staying inside the approach corridor.",
  why: "The speed limit falls with the distance, so that Tern could stop at any moment.",
  term: "corridor",
  progress: (x) => {
    if (phase(x) >= PHASE.alignment) return 1;
    if (phase(x) < PHASE.approach) return 0;
    const g = x.config.guidance;
    return Math.min(0.99, clamp((g.hold_distance_m - x.h.at("gap", x.i)) / (g.hold_distance_m - g.alignment_distance_m)));
  },
  reading: (x) => `${fixed(x.h.at("gap", x.i), 1)} m between the ports`,
};
const ALIGN: Step = {
  id: "align",
  title: "Line up with the port",
  text: "Hold still in front of the port until position, direction and speed are all right.",
  why: "The docking rings fit only when they meet almost flat and almost in the middle.",
  term: "orientation",
  progress: (x) => (phase(x) >= PHASE.validation ? 1 : phase(x) === PHASE.alignment ? 0.5 : 0),
  reading: (x) => `${fixed(x.h.at("lateral", x.i) * 100, 1)} cm off centre, ${fixed(x.h.at("orient", x.i), 2)}° crooked`,
};
const CONTACT: Step = {
  id: "contact",
  title: "Touch gently",
  text: "Close the last metres slowly and let the two ports meet.",
  why: "Too fast bends the ring. Too slow and the latches do not catch.",
  term: "contactSpeed",
  progress: (x) => {
    if (phase(x) === PHASE.completed) return 1;
    if (phase(x) !== PHASE.validation) return 0;
    return Math.min(0.99, clamp(1 - x.h.at("gap", x.i) / x.config.guidance.alignment_distance_m));
  },
  reading: (x) => `${fixed(Math.max(0, x.h.at("gap", x.i)), 2)} m left at ${fixed(x.h.at("closing", x.i), 3)} m/s`,
};

const STOP: Step = {
  id: "stop",
  title: "Hold still",
  text: "Stay at the hold point with less than 0.1 m/s for 20 seconds.",
  why: "Only a spacecraft that has really stopped may ask for permission to come closer.",
  term: "relativeVelocity",
  progress: (x) => (phase(x) === PHASE.completed ? 1 : 0),
  reading: (x) => `${fixed(Math.hypot(x.h.at("vx", x.i), x.h.at("vy", x.i), x.h.at("vz", x.i)), 2)} m/s relative speed`,
};
const DRIFT: Step = {
  id: "drift",
  title: "Watch the free drift",
  text: "No engine runs. Gravity alone moves both spacecraft.",
  why: "Seen from the target, a drifting spacecraft follows a curve and not a straight line.",
  term: "freeDrift",
  progress: (x) => clamp(x.t / x.duration),
  reading: (x) => `${met(Math.max(0, x.duration - x.t))} left`,
};
const KEEP: Step = {
  id: "keep",
  title: "Hold the position",
  text: "Stay at one place next to the target until the time is over.",
  why: "Orbital motion pulls the spacecraft away all the time, so holding still needs small corrections.",
  term: "trackingError",
  progress: (x) => clamp(x.t / x.duration),
  reading: (x) => `${met(Math.max(0, x.duration - x.t))} left`,
};
/** Steps of a run that is not one of the missions. */
export const stepsFor = (c: Scenario): Step[] =>
  c.objective === "free_drift" ? [DRIFT] : c.objective === "station_keeping" ? [FIX, KEEP] : c.objective === "dock" ? [FIX, CROSS, CORRIDOR, ALIGN, CONTACT] : [FIX, CROSS, STOP];

const transfer = (initial: number): Choice => ({
  id: "transfer",
  label: "Transfer time",
  term: "transferTime",
  help: "How long the flight to the hold point may take.",
  initial,
  range: { min: 15, max: 90, step: 5, unit: "min", digits: 0, low: "Quick", high: "Patient" },
  read: (c) => Math.round((c.guidance.transfer_time_min_s + c.guidance.transfer_time_max_s) / 120),
  write: (c, v) => {
    // The planner needs a window; two seconds leave it no choice.
    c.guidance.transfer_time_min_s = num(v) * 60 - 1;
    c.guidance.transfer_time_max_s = num(v) * 60 + 1;
  },
});
const approach = (initial: number): Choice => ({
  id: "approach",
  label: "Highest approach speed",
  term: "approachSpeed",
  help: "How fast Tern may fly through the corridor.",
  initial,
  range: { min: 0.1, max: 0.6, step: 0.05, unit: "m/s", digits: 2, low: "Careful", high: "Brisk" },
  read: (c) => c.guidance.max_approach_speed_mps,
  write: (c, v) => {
    c.guidance.max_approach_speed_mps = +num(v).toFixed(3);
  },
});

const clean = (f: Flight): Criterion => {
  const n = f.metrics.violation_count ?? 0;
  return { id: "limits", label: "Safety limits", term: "corridor", value: n ? `${n} exceeded` : "All kept", goal: "None exceeded", ok: n === 0 };
};
const docked = (f: Flight): Criterion => ({
  id: "docked",
  label: "Docking",
  value: f.outcome === "docked" ? "Docked" : f.outcome === "docking_failed" ? "Contact refused" : f.outcome === "aborted" ? "Aborted" : "No contact",
  goal: "Docked",
  ok: f.outcome === "docked",
});
const most = (id: string, label: string, term: TermKey, v: number | null | undefined, limit: number, unit: string, digits: number): Criterion => ({
  id, label, term, value: `${digits ? fixed(v, digits) : grouped(v ?? NaN)} ${unit}`, goal: `At most ${fixed(limit, digits)} ${unit}`, ok: v !== null && v !== undefined && v <= limit,
});
const mark = (label: string, v: number | null | undefined, digits: number, unit: string): Result["score"] =>
  v === null || v === undefined || !Number.isFinite(v) ? null : { label, value: v, shown: `${fixed(v, digits)} ${unit}` };

/** Mean motion of a circular orbit, for start speeds that belong to a height difference. */
const meanMotion = (c: Scenario) => Math.sqrt(3.986004418e14 / (6_378_137 + c.orbit.altitude_m) ** 3);

const PERIOD_GOAL = 96;

export const MISSIONS: Mission[] = [
  {
    id: "first-orbit",
    number: 1,
    name: "First orbit",
    difficulty: "Beginner",
    minutes: 5,
    concept: "Orbital motion",
    tagline: "Choose a height and find out how long one trip around the Earth takes.",
    story: [
      "Meridian is about to begin its work. The ground team wants it to go around the Earth 15 times a day, so one orbit has to take 96 minutes.",
      "There is no engine to help you. In orbit a spacecraft falls around the Earth all the time, and its height alone decides how long that takes.",
    ],
    goal: "Pick the altitude that makes one orbit last 96 minutes, give or take half a minute.",
    learn: ["Why a spacecraft stays up without pushing", "How altitude, speed and orbital period belong together"],
    terms: ["altitude", "orbitalSpeed", "period"],
    lesson: "two-body",
    takeaway: "The higher the orbit, the slower the spacecraft and the longer the trip. This is Kepler's third law, and it is the key to every rendezvous: a lower spacecraft always overtakes a higher one.",
    next: "closing-the-gap",
    camera: "earth",
    layers: { predicted: false, uncertainty: false, axes: false, corridor: false },
    preset: "relative-ellipse",
    base: (c) => {
      c.name = "First orbit";
      c.orbit.eccentricity = 0;
      c.relative = { position_m: [0, -60, 0], velocity_mps: [0, 0, 0] };
      c.timing.duration_s = 6300;
    },
    choices: [
      {
        id: "altitude",
        label: "Altitude",
        term: "altitude",
        help: "Height above the surface. The International Space Station flies at about 420 km.",
        initial: 420,
        range: { min: 300, max: 900, step: 5, unit: "km", digits: 0, low: "Low", high: "High" },
        read: (c) => c.orbit.altitude_m / 1000,
        write: (c, v) => {
          c.orbit.altitude_m = num(v) * 1000;
        },
      },
    ],
    steps: [
      { id: "quarter", title: "Fly the first quarter", text: "Watch Meridian fall around the Earth. No engine is running.", why: "It moves sideways so fast that the ground curves away below it as quickly as it falls.", from: 0, to: 90 },
      { id: "half", title: "Reach the far side", text: "Keep going until half of the circle is done.", why: "On a circular orbit the speed stays the same all the way round.", from: 90, to: 180 },
      { id: "full", title: "Complete the orbit", text: "Return to the starting point and read the time.", why: "The time for 360 degrees is the orbital period. Compare it with the 96 minutes you want.", from: 180, to: 360 },
    ].map(({ from, to, ...s }) => ({
      ...s,
      term: s.id === "full" ? ("period" as const) : s.id === "half" ? ("orbitalSpeed" as const) : ("orbitProgress" as const),
      progress: (x: Look) => clamp(((angleFlown(x.h)[x.i] * 180) / Math.PI - from) / (to - from)),
      reading: (x: Look) => `${fixed(Math.min(360, (angleFlown(x.h)[x.i] * 180) / Math.PI), 0)}° of 360° after ${met(Math.min(x.t, measuredPeriod(x.h) ?? Infinity))}`,
    })),
    judge: (f) => {
      const T = measuredPeriod(f.history);
      const m = T === null ? null : T / 60;
      const off = m === null ? null : Math.abs(m - PERIOD_GOAL);
      const near = (id: string, lim: number): Criterion => ({
        id, label: "Time for one orbit", term: "period", value: `${fixed(m, 2)} min`, goal: `${PERIOD_GOAL} min ± ${lim}`, ok: off !== null && off <= lim,
      });
      return {
        goals: [{ id: "orbit", label: "Full circle", term: "orbitProgress", value: m === null ? "Not finished" : "Completed", goal: "360°", ok: m !== null }, near("period", 0.5)],
        precision: [near("quarter-minute", 0.25), near("six-seconds", 0.1)],
        summary: m === null ? "The run ended before Meridian had gone once around the Earth." : `At ${fixed(f.config.orbit.altitude_m / 1000, 0)} km one orbit took ${fixed(m, 2)} minutes.`,
        advice:
          m === null
            ? "Let the simulation run to its end."
            : off! <= 0.1
              ? "That is as exact as the slider allows. Meridian will pass 15 times a day."
              : m < PERIOD_GOAL
                ? `That is ${fixed(PERIOD_GOAL - m, 2)} minutes too short. Meridian has to go slower and take the longer way round. Should it fly higher or lower?`
                : `That is ${fixed(m - PERIOD_GOAL, 2)} minutes too long. Which way do you have to move the orbit to make it shorter?`,
        score: mark("Distance from 96 minutes", off, 2, "min"),
      };
    },
  },
  {
    id: "closing-the-gap",
    number: 2,
    name: "Closing the gap",
    difficulty: "Beginner",
    minutes: 6,
    concept: "Relative motion",
    tagline: "Catch up with Meridian from 6 km behind, without using an engine.",
    story: [
      "Tern is 6 km behind Meridian and its engines are switched off for the whole orbit. It can still catch up.",
      "A lower orbit is faster. If Tern starts a little below Meridian, it gains some distance with every minute. The deeper it starts, the more it gains, but the farther below it will pass.",
    ],
    goal: "Pass Meridian within 800 m in one orbit, and never closer than 300 m.",
    learn: ["Why the lower spacecraft overtakes the higher one", "How to read distance and closing speed", "What free drift is"],
    terms: ["relativePosition", "relativeVelocity", "freeDrift"],
    lesson: "relative-motion",
    takeaway: "Per orbit, a spacecraft gains about 9.4 times the height difference (3π times, to be exact). In orbit you speed up along the track by going lower, not by pushing forward.",
    next: "rendezvous",
    camera: "plane",
    layers: { grid: true, uncertainty: false, corridor: false, orbits: false },
    preset: "relative-ellipse",
    base: (c) => {
      c.name = "Closing the gap";
      c.timing.duration_s = 5580;
    },
    choices: [
      {
        id: "below",
        label: "Start height below Meridian",
        term: "radial",
        help: "Tern starts on a circular orbit this much lower than Meridian.",
        initial: 300,
        range: { min: 100, max: 1500, step: 20, unit: "m", digits: 0, low: "Just below", high: "Far below" },
        read: (c) => Math.round(-c.relative.position_m[0]),
        write: (c, v) => {
          const dh = num(v);
          // The speed that keeps this height: 1.5 n per metre, from the linear equations.
          c.relative = { position_m: [-dh, -6000, 0], velocity_mps: [0, 1.5 * meanMotion(c) * dh, 0] };
        },
      },
    ],
    steps: [
      {
        id: "half-way",
        title: "Let the lower orbit pull ahead",
        text: "Drift until half of the 6 km gap is gone.",
        why: "Tern is lower, so it goes around faster. Nothing is pushing it.",
        term: "alongTrack",
        progress: (x) => clamp((6000 + x.h.at("y", x.i)) / 3000),
        reading: (x) => `${grouped(Math.abs(x.h.at("y", x.i)))} m behind`,
      },
      {
        id: "pass",
        title: "Pass close to Meridian",
        text: "Come within 800 m before the orbit is over.",
        why: "Straight below Meridian the distance is smallest. It is then equal to the height difference.",
        term: "distance",
        progress: (x) => {
          const c = closest(x.h);
          return x.h.at("y", x.i) < -3000 ? 0 : clamp((4000 - c[x.i]) / 3200);
        },
        reading: (x) => `Closest so far ${grouped(closest(x.h)[x.i])} m`,
      },
      {
        id: "orbit",
        title: "Finish the orbit",
        text: "Let the full orbit run and see where Tern ends up.",
        why: "Nobody stops Tern, so it would now pull ahead of Meridian. Stopping takes an engine, and that is the next mission.",
        term: "freeDrift",
        progress: (x) => clamp(x.t / x.duration),
        reading: (x) => `${met(Math.max(0, x.duration - x.t))} left`,
      },
    ],
    judge: (f) => {
      const d = f.metrics.min_separation_m ?? null;
      const dh = -f.config.relative.position_m[0];
      return {
        goals: [
          most("within", "Closest pass", "distance", d, 800, "m", 0),
          { id: "clear", label: "Safe distance", term: "keepOut", value: `${grouped(d ?? NaN)} m`, goal: "At least 300 m", ok: d !== null && d >= 300 },
        ],
        precision: [most("p700", "Closest pass", "distance", d, 700, "m", 0), most("p660", "Closest pass", "distance", d, 660, "m", 0)],
        summary: `Starting ${fixed(dh, 0)} m below, Tern came as close as ${grouped(d ?? NaN)} m.`,
        advice:
          d === null
            ? "Let the simulation run to its end."
            : d <= 660
              ? "Tern arrived under Meridian just as the orbit ended. That is close to the best a pure drift can do."
              : f.history.at("y", f.history.rows - 1) < -100
                ? "Tern was still behind when the orbit ended. It needs a faster orbit. Which orbits are faster?"
                : "Tern arrived early and passed far below. It gained more than it needed. Try a height that arrives just in time.",
        score: mark("Closest pass", d, 0, "m"),
      };
    },
  },
  {
    id: "rendezvous",
    number: 3,
    name: "Rendezvous",
    difficulty: "Intermediate",
    minutes: 8,
    concept: "Approach planning and navigation",
    tagline: "Fly to a hold point 500 m behind Meridian and stop there on little fuel.",
    story: [
      "Now the engines work. Tern has to stop 500 m behind Meridian and wait for permission to go on.",
      "You decide how much time the transfer gets and how Tern works out its position. A hurried flight wastes fuel, and a bad position fix wastes time.",
    ],
    goal: "Stop at the hold point within 80 minutes, use at most 2 m/s of Δv, and stay out of the keep-out sphere.",
    learn: ["Why a patient transfer costs less fuel", "What a Kalman filter does with noisy readings", "What Δv means"],
    terms: ["transferTime", "deltaV", "filter", "nav3s"],
    lesson: "guidance",
    takeaway: "Around two thirds of an orbit is cheap, because orbital motion does most of the work. Much faster has to fight it, and close to a full orbit the transfer becomes expensive again. A filter makes the same sensor many times better.",
    next: "final-approach",
    camera: "plane",
    layers: { grid: true, keepOut: true, corridor: false, orbits: false },
    preset: "simple-rendezvous",
    base: (c) => {
      c.name = "Rendezvous";
    },
    choices: [
      transfer(40),
      {
        id: "estimator",
        label: "Position from",
        term: "filter",
        help: "What Tern does with the noisy readings of its sensor.",
        initial: "raw",
        options: [
          { value: "raw", label: "Single readings", hint: "Believes each reading as it comes" },
          { value: "kalman", label: "Kalman filter", hint: "Mixes readings with a prediction of the motion" },
        ],
        read: (c) => c.navigation.estimator,
        write: (c, v) => {
          c.navigation.estimator = v as "raw" | "kalman";
        },
      },
    ],
    steps: [
      FIX,
      CROSS,
      STOP,
    ],
    judge: (f) => {
      const m = f.metrics;
      const T = f.history.end;
      const there = f.outcome === "rendezvous_achieved";
      const time = Math.round((f.config.guidance.transfer_time_min_s + 1) / 60);
      const dv = m.delta_v_mps ?? null;
      const raw = f.config.navigation.estimator === "raw";
      return {
        goals: [
          { id: "there", label: "Hold point", term: "holdPoint", value: there ? "Reached" : "Not reached", goal: "Reached and stopped", ok: there },
          most("time", "Time needed", "missionTime", T / 60, 80, "min", 0),
          most("dv", "Δv used", "deltaV", dv, 2, "m/s", 2),
          clean(f),
        ],
        precision: [most("dv15", "Δv used", "deltaV", dv, 1.5, "m/s", 2), most("nav", "Average navigation error", "estimationError", m.rms_estimation_error_m, 1, "m", 2)],
        summary: `With a transfer of ${time} minutes Tern ${there ? "stopped at the hold point" : "did not reach the hold point"} after ${duration(T)} and used ${fixed(dv, 2)} m/s.`,
        advice: (m.violation_count ?? 0) > 0
          ? "Tern flew through the keep-out sphere. A transfer this long swings past Meridian. Give it a little less time."
          : raw && T - time * 60 > 900
            ? "Tern waited more than 20 minutes for a position that was good enough to start. A filter would have been ready after a few seconds."
            : dv !== null && dv > 1.5
              ? time < 60
                ? "Look at the curve of the path: Tern fought against orbital motion. What happens if it gets more time?"
                : "This transfer is close to a full orbit, and there the cost climbs again. Try a little less time."
              : "A cheap and well planned transfer. Compare its path with a quick one to see where the fuel goes.",
        score: mark("Δv used", there ? dv : null, 2, "m/s"),
      };
    },
  },
  {
    id: "final-approach",
    number: 4,
    name: "Final approach",
    difficulty: "Intermediate",
    minutes: 8,
    concept: "Corridors and speed limits",
    tagline: "Fly the last 240 m through a narrow corridor, fast enough and gentle enough.",
    story: [
      "Tern waits 240 m behind Meridian. Between it and the port lies the approach corridor, a funnel that gets narrower towards the end.",
      "The speed limit falls with every metre. You set how fast Tern may fly through the corridor and how fast it touches.",
    ],
    goal: "Dock within 25 minutes without exceeding a single limit.",
    learn: ["Why an approach gets slower and slower", "What the corridor protects", "Which conditions a contact has to meet"],
    terms: ["corridor", "speedLimit", "contactSpeed", "lateralOffset"],
    lesson: "docking",
    takeaway: "The speed limit is 0.10 m/s at the port and grows by 0.01 m/s for every metre of distance. So the corridor can be flown briskly, but the last metres have to be slow. That is how real approaches are planned too.",
    next: "docking",
    camera: "docking",
    layers: { corridor: true, uncertainty: false, predicted: false },
    preset: "guidance-comparison",
    base: (c) => {
      c.name = "Final approach";
    },
    choices: [
      approach(0.3),
      {
        id: "contact",
        label: "Contact speed",
        term: "contactSpeed",
        help: "The speed Tern aims for when the ports touch.",
        initial: 0.14,
        range: { min: 0.02, max: 0.2, step: 0.01, unit: "m/s", digits: 2, low: "Soft", high: "Firm" },
        read: (c) => c.guidance.contact_speed_mps,
        write: (c, v) => {
          c.guidance.contact_speed_mps = +num(v).toFixed(3);
        },
      },
    ],
    // The engine refuses a contact that is faster than the approach.
    settle: (v, changed) => {
      const [a, c] = [num(v.approach), num(v.contact)];
      if (c <= a) return v;
      return changed === "contact" ? { ...v, approach: +(Math.ceil(c / 0.05 - 1e-9) * 0.05).toFixed(2) } : { ...v, contact: a };
    },
    steps: [
      { ...CROSS, title: "Settle at the hold point", text: "Come to rest on the approach axis, 200 m from Meridian.", why: "The corridor may only be entered from a calm start." },
      CORRIDOR,
      ALIGN,
      CONTACT,
    ],
    judge: (f) => {
      const m = f.metrics;
      const T = f.history.end;
      const hit = f.outcome === "docked" || f.outcome === "docking_failed";
      return {
        goals: [docked(f), clean(f), { id: "time", label: "Time to contact", term: "missionTime", value: hit ? `${fixed(T / 60, 1)} min` : "No contact", goal: "At most 25 min", ok: hit && T <= 1500 }],
        precision: [
          most("soft", "Contact speed", "contactSpeed", hit ? m.final_closing_speed_mps : null, 0.07, "m/s", 3),
          most("centre", "Lateral offset at contact", "lateralOffset", hit ? m.final_lateral_offset_m : null, 0.02, "m", 3),
        ],
        summary: hit
          ? `Tern touched the port after ${fixed(T / 60, 1)} minutes at ${fixed(m.final_closing_speed_mps, 3)} m/s${f.outcome === "docked" ? " and docked." : ", and the port refused the contact."}`
          : "Tern did not reach the port in the time it had.",
        advice: !hit
          ? "The corridor is long. A higher approach speed saves minutes, and the limit far from the port allows it."
          : (m.final_closing_speed_mps ?? 0) > 0.1
            ? "The limit at the port is 0.10 m/s, and Tern came in faster. Plan a softer contact."
            : T > 1500
              ? "A clean contact, but late. Where in the corridor could Tern fly faster without breaking a limit?"
              : "A clean approach. Try whether a slower corridor brings the ring closer to the centre.",
        score: mark("Lateral offset at contact", f.outcome === "docked" ? (m.final_lateral_offset_m ?? 0) * 100 : null, 1, "cm"),
      };
    },
  },
  {
    id: "docking",
    number: 5,
    name: "Docking",
    difficulty: "Advanced",
    minutes: 10,
    concept: "The complete rendezvous",
    tagline: "Plan and fly everything: transfer, corridor, alignment and contact.",
    story: [
      "This is the whole flight. Tern starts 2.5 km behind and 300 m below Meridian, crosses to the hold point, flies down the corridor and docks.",
      "You choose the transfer time, the approach speed and the control law that steers the engines. All of them use fuel, and the budget is tight.",
    ],
    goal: "Dock with at most 4 m/s of Δv and without exceeding a limit.",
    learn: ["How the phases of a rendezvous fit together", "What a control law is and why there is more than one", "How to balance fuel against time"],
    terms: ["controlLaw", "deltaV", "phase", "trackingError"],
    lesson: "guidance",
    takeaway: "Every law docks. They differ in how tightly they hold the path and what that costs. Holding the path to the centimetre far from the port is wasted fuel; close to the port it is what you pay for.",
    next: "research-challenge",
    camera: "both",
    layers: { corridor: true, keepOut: false },
    preset: "full-mission",
    base: (c) => {
      c.name = "Docking";
    },
    choices: [
      transfer(40),
      approach(0.6),
      {
        id: "law",
        label: "Control law",
        term: "controlLaw",
        help: "The rule that turns a position error into thrust.",
        initial: "lqr",
        options: [
          { value: "proportional", label: "Proportional", hint: "Pushes back in proportion to the error" },
          { value: "pid", label: "PID", hint: "Also remembers errors that stay" },
          { value: "lqr", label: "LQR", hint: "Weighs error against thrust, holds the path tightly" },
          { value: "cw_targeting", label: "CW targeting", hint: "Short burns that aim with the equations of motion" },
          { value: "mpc", label: "MPC", hint: "Plans ahead over a few minutes again and again" },
        ],
        read: (c) => c.guidance.algorithm,
        write: (c, v) => {
          c.guidance.algorithm = v as Scenario["guidance"]["algorithm"];
        },
      },
    ],
    steps: [FIX, CROSS, CORRIDOR, ALIGN, CONTACT],
    judge: (f) => {
      const m = f.metrics;
      const dv = m.delta_v_mps ?? null;
      const time = Math.round((f.config.guidance.transfer_time_min_s + 1) / 60);
      return {
        goals: [docked(f), clean(f), most("dv", "Δv used", "deltaV", dv, 4, "m/s", 2)],
        precision: [
          most("dv3", "Δv used", "deltaV", dv, 3, "m/s", 2),
          most("centre", "Lateral offset at contact", "lateralOffset", f.outcome === "docked" ? m.final_lateral_offset_m : null, 0.04, "m", 3),
        ],
        summary: `Tern ${f.outcome === "docked" ? "docked" : "did not dock"} after ${duration(f.history.end)} and used ${fixed(dv, 2)} m/s.`,
        advice:
          f.outcome !== "docked"
            ? "Look at the timeline for the moment the flight went wrong, and read which limit was reported."
            : (dv ?? 9) > 4 && time < 50
              ? "The transfer was in a hurry. In the third mission more time saved fuel, and it does here too."
              : (dv ?? 9) > 4 && time > 75
                ? "The transfer was so long that it became expensive again. Two thirds of an orbit is a good place to look."
                : (dv ?? 9) > 3
                  ? "A clean docking. Another control law holds the path less tightly and spends less. Which one?"
                  : "An economical docking. In the research challenge you can find out whether that was skill or a lucky seed.",
        score: mark("Δv used", f.outcome === "docked" ? dv : null, 2, "m/s"),
      };
    },
  },
  {
    id: "research-challenge",
    number: 6,
    name: "Research challenge",
    difficulty: "Expert",
    minutes: 20,
    concept: "Experiment and evidence",
    tagline: "Compare control laws in an experiment and draw a conclusion from the data.",
    story: [
      "One flight proves little. Its noise may have been kind. An engineer repeats the flight with other random numbers and asks whether a difference is larger than chance.",
      "Set up an experiment with at least two control laws, two noise levels and three seeds. The engine flies every combination. Then you answer three questions with your own data.",
    ],
    goal: "Run a fair comparison and answer the questions so that your data supports them.",
    learn: ["Why results have to be repeated", "How to change one thing at a time", "How to tell a real difference from luck"],
    terms: ["seed", "noise", "standardDeviation"],
    lesson: "estimation",
    takeaway: "A difference counts when it is larger than the scatter. That is true for control laws, for medicine and for everything else that is measured.",
    next: null,
    camera: "both",
    layers: {},
    preset: "guidance-comparison",
    base: () => {},
    choices: [],
    steps: [],
    judge: () => ({ goals: [], precision: [], summary: "", advice: "", score: null }),
  },
];

export const missionById = (id: string | null | undefined) => MISSIONS.find((m) => m.id === id) ?? null;
export const SOURCE = "mission:";
export const missionOfSource = (source: string | null | undefined) => (source?.startsWith(SOURCE) ? missionById(source.slice(SOURCE.length)) : null);

export const initialValues = (m: Mission): Values => Object.fromEntries(m.choices.map((c) => [c.id, c.initial]));

/** The scenario the engine will fly for these decisions. */
export function configure(m: Mission, presets: Preset[], values: Values): Scenario | null {
  const p = presets.find((x) => x.id === m.preset);
  if (!p) return null;
  const c = structuredClone(p.config);
  m.base(c);
  c.description = m.goal;
  for (const ch of m.choices) ch.write(c, values[ch.id] ?? ch.initial);
  return c;
}
export const readValues = (m: Mission, c: Scenario): Values => Object.fromEntries(m.choices.map((ch) => [ch.id, ch.read(c)]));

/** Paths of the settings that differ from what the mission allows. */
export function changedOutside(m: Mission, presets: Preset[], c: Scenario): string[] {
  const own = configure(m, presets, readValues(m, c));
  if (!own) return [];
  const a = flatten(own);
  const b = flatten(c);
  return Object.keys(a).filter((k) => !["name", "description", "seed", "model_version"].includes(k) && a[k] !== b[k]);
}

export function evaluate(m: Mission, f: Flight, presets: Preset[]): Result {
  const r = m.judge(f);
  const passed = r.goals.every((g) => g.ok);
  const outside = changedOutside(m, presets, f.config);
  const helped = f.commands.find((c) => c.kind === "set_noise_scale" && Number(c.params.scale ?? c.params.noise_scale ?? 1) < 1);
  const note = outside.length
    ? "Settings that do not belong to this mission were changed, so this flight is not counted."
    : helped
      ? "The sensor noise was reduced during the flight, so it is not counted."
      : undefined;
  return { ...r, passed, grade: passed ? ((1 + r.precision.filter((p) => p.ok).length) as 1 | 2 | 3) : 0, counted: !note, note };
}

/** The step the flight is in: the first that is not complete. Steps are latched by the phase or by running extremes. */
export function currentStep(steps: Step[], x: Look): { index: number; progress: number; total: number } {
  const p = steps.map((s) => s.progress(x));
  const k = p.findIndex((v) => v < 1);
  const index = k < 0 ? steps.length - 1 : k;
  return { index, progress: p[index], total: (index + p[index]) / steps.length };
}
export const isOver = (x: Look) => ended(phase(x));

export const showValue = (c: Choice, v: Value) =>
  c.options ? (c.options.find((o) => o.value === v)?.label ?? String(v)) : `${fixed(Number(v), c.range!.digits)} ${c.range!.unit}`;
