/** Order of the recorded columns. A test compares this list with the Python engine. */
export const COLUMNS = [
  "t",
  "trx", "try", "trz", "tvx", "tvy", "tvz",
  "crx", "cry", "crz", "cvx", "cvy", "cvz",
  "x", "y", "z", "vx", "vy", "vz",
  "ex", "ey", "ez", "evx", "evy", "evz",
  "sx", "sy", "sz", "svx", "svy", "svz",
  "pxy", "pxz", "pyz",
  "mx", "my", "mz", "mstat", "nis", "nees",
  "n1", "n2", "n3", "ns1", "ns2", "ns3",
  "rx", "ry", "rz", "rvx", "rvy", "rvz",
  "ax", "ay", "az", "dv", "mass",
  "cqx", "cqy", "cqz", "cqw", "cwx", "cwy", "cwz",
  "tqx", "tqy", "tqz", "tqw",
  "gap", "lateral", "closing", "latspeed", "orient", "roll", "angrate",
  "range", "rrate", "talt", "calt", "tenergy", "tmomentum", "cenergy", "sunlit",
  "cwpx", "cwpy", "cwpz",
  "c_corridor", "c_closing_speed", "c_orientation", "c_keep_out", "c_range_bound", "c_navigation",
  "c_model_validity",
  "nav3s", "phase",
] as const;

export type Column = (typeof COLUMNS)[number];
export const WIDTH = COLUMNS.length;
export const COL = Object.fromEntries(COLUMNS.map((c, i) => [c, i])) as Record<Column, number>;

export const CONSTRAINTS = [
  { key: "c_corridor", id: "corridor", label: "Approach corridor", short: "Corridor" },
  { key: "c_closing_speed", id: "closing_speed", label: "Closing speed", short: "Closing speed" },
  { key: "c_orientation", id: "orientation", label: "Orientation error", short: "Orientation" },
  { key: "c_keep_out", id: "keep_out", label: "Keep-out sphere", short: "Keep-out" },
  { key: "c_navigation", id: "navigation", label: "Navigation 3-sigma", short: "Navigation" },
  { key: "c_range_bound", id: "range_bound", label: "Position bound", short: "Range bound" },
  { key: "c_model_validity", id: "model_validity", label: "Linear model range", short: "Linear model" },
] as const satisfies readonly { key: Column; id: string; label: string; short: string }[];

export const PHASE = {
  inactive: 0,
  initializing: 1,
  rendezvous: 2,
  approach: 3,
  alignment: 4,
  validation: 5,
  completed: 6,
  aborted: 7,
  failed: 8,
  stationKeeping: 9,
} as const;

export const PHASE_LABEL: Record<number, string> = {
  0: "Inactive",
  1: "Initializing",
  2: "Rendezvous",
  3: "Approach",
  4: "Alignment",
  5: "Validation",
  6: "Completed",
  7: "Aborted",
  8: "Failed",
  9: "Station keeping",
};
/** A free drift never leaves the inactive phase of the engine, so it is named after what happens. */
export const phaseLabel = (p: number, drift: boolean) => (p === 0 && drift ? "Free drift" : (PHASE_LABEL[p] ?? "–"));
