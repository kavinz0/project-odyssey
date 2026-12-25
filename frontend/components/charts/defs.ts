import { CONSTRAINTS } from "@/lib/columns";
import {
  commandedAcceleration, estimationError, relativeSpeed, trackingError, velocityEstimationError, type History,
} from "@/lib/history";
import type { Scenario } from "@/lib/types";
import type { ChartDef, SeriesDef } from "./time-chart";

export const C = {
  truth: "#248bff",
  target: "#40c6b0",
  estimate: "#36d8f2",
  reference: "#c3cedd",
  measured: "#8093ac",
  r: "#c9803a",
  v: "#3e8fe0",
  h: "#b7689c",
  band: "rgb(154 135 255 / 0.20)",
  bandEdge: "rgb(154 135 255 / 0.55)",
};

const col = (k: Parameters<History["col"]>[0]) => (h: History) => h.col(k);
const times = (k: Parameters<History["col"]>[0], f: number, tag: string) => (h: History) =>
  h.derived(`${k}*${tag}`, () => h.col(k).map((v) => v * f));
const abs = (k: Parameters<History["col"]>[0]) => (h: History) => h.derived(`abs:${k}`, () => h.col(k).map(Math.abs));

const triple = (a: [string, string, string], names: Parameters<History["col"]>[0][]): SeriesDef[] => [
  { key: names[0], label: a[0], short: "R", color: C.r, get: col(names[0]) },
  { key: names[1], label: a[1], short: "V", color: C.v, get: col(names[1]) },
  { key: names[2], label: a[2], short: "H", color: C.h, get: col(names[2]) },
];
const RVH: [string, string, string] = ["Radial", "Along-track", "Cross-track"];

const unguided = "No navigation or guidance in a free-drift run.";

/** Error of one estimated component inside the filter's own 3-sigma band. */
const consistency = (axis: "x" | "y" | "z", name: string, vel = false): ChartDef => {
  const p = vel ? (`v${axis}` as const) : axis;
  const s = vel ? (`sv${axis}` as const) : (`s${axis}` as const);
  const e = vel ? (`ev${axis}` as const) : (`e${axis}` as const);
  return {
    key: `consistency-${p}`,
    title: `${name} ${vel ? "velocity" : "position"} error`,
    unit: vel ? "m/s" : "m",
    term: vel ? "velocityEstimationError" : "estimationError",
    read: "The line should stay inside the shaded band nearly all the time. The band is what the filter believes about itself.",
    empty: unguided,
    series: [
      { key: "hi", label: "+3σ", color: C.bandEdge, width: 1, get: times(s, 3, "3"), quiet: true, band: C.band },
      { key: "lo", label: "−3σ", color: C.bandEdge, width: 1, get: times(s, -3, "-3"), quiet: true },
      { key: "err", label: "Estimate minus truth", color: C.estimate, get: (h) => h.difference(e, p) },
    ],
  };
};

/** Every standard time history. Built per scenario because limits come from it. */
export function chartDefs(c: Scenario | null) {
  const free = c?.objective === "free_drift";
  const d = c?.docking;
  const defs = {
    separation: {
      key: "separation", title: "Separation", term: "distance", read: "The distance has to fall towards zero, and the curve has to get flat before contact.", unit: "m", log: true,
      series: [{ key: "range", label: "Range", color: C.truth, get: col("range") }],
    },
    separationLinear: {
      key: "separationLinear", title: "Separation", term: "distance", read: "A curve that falls means that Tern catches up. Its lowest point is the closest pass.", unit: "m", zeroBased: true,
      series: [{ key: "range", label: "Range", color: C.truth, get: col("range") }],
    },
    rangeRate: {
      key: "rangeRate", title: "Range rate", term: "rangeRate", read: "Below zero the spacecraft come closer. A good approach brings this line back to zero gently.", unit: "m/s", minSpan: 0.01,
      series: [{ key: "rrate", label: "Range rate", color: C.truth, get: col("rrate") }],
    },
    position: { key: "position", title: "Relative position", term: "relativePosition", read: "Three directions of one position. All three lines have to end near zero for a docking.", unit: "m", series: triple(RVH, ["x", "y", "z"]) },
    velocity: { key: "velocity", title: "Relative velocity", term: "relativeVelocity", read: "Steps in these lines are engine burns. Smooth curves between them are the work of gravity.", unit: "m/s", minSpan: 0.01, series: triple(RVH, ["vx", "vy", "vz"]) },
    speed: {
      key: "speed", title: "Relative speed", term: "relativeVelocity", read: "How fast Tern moves past Meridian, whatever the direction.", unit: "m/s", zeroBased: true, minSpan: 0.01,
      series: [{ key: "speed", label: "Speed", color: C.truth, get: relativeSpeed }],
    },
    estimation: {
      key: "estimation", title: "Position estimation error", term: "estimationError", read: "The solid line is the real mistake, the dashed line is what the filter expects at most. Solid should stay below dashed.", unit: "m", log: true, floor: 1e-3, empty: unguided,
      series: [
        { key: "sig", label: "3σ, largest axis", color: "#9a87ff", dash: true, width: 1.5, get: col("nav3s") },
        { key: "err", label: "Error", color: C.estimate, get: estimationError },
      ],
    },
    velocityEstimation: {
      key: "velocityEstimation", title: "Velocity estimation error", term: "velocityEstimationError", read: "How wrong the estimated velocity is. It falls as more measurements come in.", unit: "m/s", log: true, floor: 1e-5, empty: unguided,
      series: [{ key: "err", label: "Error", color: C.estimate, get: velocityEstimationError }],
    },
    tracking: {
      key: "tracking", title: "Tracking error", term: "trackingError", read: "How far Tern is from the path it wants to fly. Peaks follow the burns; low and flat is good.", unit: "m", log: true, floor: 1e-3, empty: "No reference to follow in this run.",
      series: [{ key: "err", label: "Distance to reference", color: C.truth, get: trackingError }],
    },
    orientation: {
      key: "orientation", title: "Orientation error", term: "orientation", read: "The angle between where the port points and where it should point. It has to be under the dashed limit at contact.", unit: "deg", zeroBased: true, minSpan: 1,
      limits: d && !free ? [{ value: d.orientation_tolerance_deg, label: "Docking limit" }] : [],
      series: [
        { key: "orient", label: "Pointing", color: C.truth, get: col("orient") },
        { key: "roll", label: "Roll", color: C.r, get: abs("roll") },
      ],
    },
    constraints: {
      key: "constraints", title: "Limit in use", axis: "Share of the limit", read: "Each line shows how much of a safety limit is used up. At 1 the limit is reached.", unit: "1 = limit", zeroBased: true, minSpan: 1.1, digits: 3,
      limits: [{ value: 1, label: "Limit" }],
      series: [
        { key: "corridor", label: "Corridor", color: C.r, get: col("c_corridor") },
        { key: "speed", label: "Closing speed", short: "Speed", color: C.v, get: col("c_closing_speed") },
        { key: "orient", label: "Orientation", short: "Angle", color: C.h, get: col("c_orientation") },
      ],
      empty: "Limits apply in the approach phases only.",
    },
    acceleration: {
      key: "acceleration", title: "Thrust acceleration", term: "thrust", read: "Tall peaks are the two large burns. The small ones hold Tern on its path.", unit: "m/s²", zeroBased: true, minSpan: 0.001, empty: "No thrust in a free-drift run.",
      series: [{ key: "a", label: "Magnitude", color: C.truth, get: commandedAcceleration }],
    },
    deltaV: {
      key: "deltaV", title: "Accumulated Δv", term: "deltaV", read: "The bill for all engine use so far. It can only go up; flat stretches cost nothing.", unit: "m/s", zeroBased: true, minSpan: 0.01,
      series: [{ key: "dv", label: "Δv", color: C.truth, get: col("dv") }],
    },
    gap: {
      key: "gap", title: "Port-to-port distance", term: "gap", read: "The space left between the two docking rings. Zero is contact.", unit: "m", log: true, floor: 1e-2,
      series: [{ key: "gap", label: "Gap", color: C.truth, get: col("gap") }],
    },
    lateral: {
      key: "lateral", title: "Lateral offset", term: "lateralOffset", read: "How far Tern is to the side of the centre line. It has to be under the dashed limit at contact.", unit: "m", zeroBased: true,
      limits: d ? [{ value: d.lateral_tolerance_m, label: "Tolerance at contact" }] : [],
      series: [{ key: "lateral", label: "Offset", color: C.truth, get: col("lateral") }],
    },
    closing: {
      key: "closing", title: "Closing speed", term: "closing", read: "Speed along the docking axis. It is stepped down on the way in and has to be under the dashed limit at contact.", unit: "m/s", minSpan: 0.05,
      limits: d ? [{ value: d.max_closing_speed_mps, label: "Limit at contact" }] : [],
      series: [{ key: "closing", label: "Closing", color: C.truth, get: col("closing") }],
    },
    altitude: {
      key: "altitude", title: "Altitude", term: "altitude", read: "Height of both orbits above the Earth. The lower spacecraft is the faster one.", unit: "m",
      series: [
        { key: "t", label: "Target", color: C.target, get: col("talt") },
        { key: "c", label: "Chaser", color: C.truth, get: col("calt") },
      ],
    },
    cwError: {
      key: "cwError", title: "Linear model error", term: "linearModel", read: "How wrong the simplified equations of motion become. They are good nearby and drift off with distance and time.", unit: "m", log: true, floor: 1e-3, empty: "Only recorded for free-drift runs.",
      series: [{ key: "e", label: "CW prediction minus truth", color: C.reference, get: (h) => h.distance(["x", "y", "z"], ["cwpx", "cwpy", "cwpz"]) }],
    },
    nis: {
      key: "nis", title: "Innovation, normalised (NIS)", axis: "NIS", term: "nis", read: "Each dot is one measurement. Dots scattered around the expected value mean the filter judges its sensors correctly.", unit: "", zeroBased: true, robust: true, empty: unguided, digits: 3,
      series: [{ key: "nis", label: "Per measurement", color: C.measured, points: true, get: col("nis") }],
    },
    nees: {
      key: "nees", title: "Estimation error, normalised (NEES)", axis: "NEES", term: "nees", read: "A check of honesty: if the line stays under the dashed bound nearly all the time, the filter is no more certain than it should be.", unit: "", zeroBased: true, empty: unguided, digits: 3,
      limits: [{ value: 14.45, label: "95 % upper bound" }],
      series: [{ key: "nees", label: "NEES, 6 states", color: C.estimate, get: col("nees") }],
    },
    errX: consistency("x", "Radial"),
    errY: consistency("y", "Along-track"),
    errZ: consistency("z", "Cross-track"),
    errVx: consistency("x", "Radial", true),
    errVy: consistency("y", "Along-track", true),
    errVz: consistency("z", "Cross-track", true),
  } satisfies Record<string, ChartDef>;
  return defs;
}

export type ChartKey = keyof ReturnType<typeof chartDefs>;

/** Limit usage as separate series for every constraint, for analysis pages. */
export const constraintSeries = CONSTRAINTS.map((k) => ({ key: k.key, label: k.short, get: col(k.key) }));
