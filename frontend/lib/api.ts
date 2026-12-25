import { parseHistory } from "./binary";
import type {
  Algorithm, HistoryHeader, Meta, MissionEvent, ModelInfo, OperatorCommand, OrbitConfig, Preset, Problem,
  RunSummary, SavedScenario, Scenario, EngineStatus,
} from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly problems: Problem[] = [],
  ) {
    super(message);
  }
}

const KEY = "odyssey.workspace";
const SHARED = process.env.NEXT_PUBLIC_ODYSSEY_SHARED === "1";
const OFFLINE = `The simulation engine cannot be reached. ${SHARED ? "Try again in a moment." : "Check that the API server is running."}`;

/**
 * Data is grouped by workspace. A local install uses "local". On a shared deployment every browser makes its own
 * random id, which works as the key to its data.
 */
export function workspace(): string {
  if (!SHARED) return "local";
  let id = localStorage.getItem(KEY);
  if (!id || !/^[0-9a-f]{32}$/.test(id)) {
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(KEY, id);
  }
  return id;
}

async function request(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: {
        "X-Odyssey-Workspace": workspace(),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(OFFLINE, 0);
  }
  if (res.ok) return res;
  const data = await res.json().catch(() => null);
  if (res.status >= 500 && !data)
    throw new ApiError(OFFLINE, res.status);
  const problems: Problem[] = data?.problems ?? [];
  const detail = typeof data?.detail === "string" ? data.detail : `The request failed with status ${res.status}.`;
  const more = problems.map((p) => (p.path ? `${p.path}: ${p.message}` : p.message)).join("; ");
  throw new ApiError(more ? `${detail} ${more}` : detail, res.status, problems);
}

const json = async <T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> => {
  const r = await request(method, path, body, signal);
  return (r.status === 204 ? undefined : await r.json()) as T;
};
const block = async (method: string, path: string, body?: unknown, signal?: AbortSignal) => {
  for (let attempt = 0; ; attempt++) {
    const res = await request(method, path, body, signal);
    try {
      return parseHistory<HistoryHeader>(await res.arrayBuffer());
    } catch (e) {
      if (signal?.aborted || !(e instanceof TypeError)) throw e;
      // The connection closed inside the body. Reading again is safe; anything else is not repeated.
      if (method === "GET" && attempt === 0) continue;
      throw new ApiError("The connection to the simulation engine closed during a download. Try again.", 0);
    }
  }
};

export interface RunDetail extends RunSummary {
  config: Scenario;
  meta: Meta;
  engine: EngineStatus;
  events: MissionEvent[];
  commands: OperatorCommand[];
}
export interface CommandResult {
  run: RunSummary;
  meta: Meta;
  status: EngineStatus;
  events: MissionEvent[];
  commands: OperatorCommand[];
  truncate_from: number;
}
export interface Health {
  status: string;
  model_version: string;
  constants_version: string;
  database: string;
  /** Days after which this server deletes a flight, null when it keeps them all. */
  keep_days: number | null;
}
export interface ValidationReport {
  ok: boolean;
  compute_s: number;
  checks: { name: string; value: number; limit: number; unit: string; ok: boolean; what: string }[];
}
export interface Overview {
  stats: {
    total_runs: number;
    finished: number;
    docked: number;
    failed: number;
    scenarios: number;
    mean_duration_s: number | null;
  };
  activity: { id: number; at: string; kind: string; text: string; link: string }[];
}
export interface ElementsOut {
  [key: string]: number | null;
}
export interface PropagateRequest {
  orbit: OrbitConfig;
  integrator: "rk4" | "verlet" | "dopri54";
  step_s: number;
  relative_tolerance: number;
  orbits: number;
  j2: boolean;
  drag: boolean;
  ballistic_m2_per_kg: number;
  epoch_jd?: number;
}
export type Series = (number | null)[];
export interface PropagateResult {
  series: Record<
    | "t" | "x" | "y" | "z" | "vx" | "vy" | "vz" | "altitude" | "speed" | "energy_error" | "momentum_error"
    | "kepler_error" | "a" | "e" | "i" | "raan" | "argp" | "sunlit",
    Series
  >;
  initial: ElementsOut;
  final: ElementsOut;
  step_s: number;
  steps: number;
  compute_s: number;
  note: string | null;
  meta: Pick<Meta, "jd0" | "sun_eci" | "earth_angle0" | "mean_motion" | "period">;
  order: number;
}
export interface ConvertRequest {
  position_m?: number[];
  velocity_mps?: number[];
  orbit?: OrbitConfig;
  epoch_jd?: number;
}
export interface ConvertResult {
  eci: { position_m: number[]; velocity_mps: number[] };
  ecef: { position_m: number[]; velocity_mps: number[] };
  geodetic: { latitude_deg: number; longitude_deg: number; height_m: number };
  lvlh_axes: number[][];
  earth_rotation_deg: number;
  elements: ElementsOut;
}
export interface Reference {
  key: string;
  category: string;
  title: string;
  authors: string[];
  year: number;
  venue?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  url?: string;
  summary: string;
  relevance: string;
}
export interface Stat {
  mean: number;
  sd: number | null;
  min: number;
  max: number;
  n: number;
}
export interface CaseResult {
  algorithm: Algorithm;
  seed: number;
  noise_scale: number;
  outcome: string;
  reasons: string[];
  metrics: Record<string, number | null>;
  trace: { t: Series; error: Series };
}
export interface Experiment {
  id: string;
  name: string;
  config: Scenario;
  model_version: string;
  created: string;
  plan: { algorithm: Algorithm; seed: number; noise_scale: number }[];
  completed: number[];
  cases: CaseResult[];
  groups: { algorithm: Algorithm; noise_scale: number; runs: number; succeeded: number; stats: Record<string, Stat> }[];
}
export type ReportBlock =
  | { type: "heading"; text: string; level?: number }
  | { type: "paragraph"; text: string }
  | { type: "table"; header: string[] | null; rows: string[][]; caption?: string }
  | { type: "equation"; tex: string; note?: string }
  | {
      type: "chart";
      title: string;
      xlabel: string;
      ylabel: string;
      log?: boolean;
      series: { label: string; x: Series; y: Series; color: string; dash?: boolean }[];
    }
  | { type: "image"; src: string; caption: string }
  | { type: "list"; items: string[] }
  | { type: "references"; keys: string[]; entries: string[] };
export interface Report {
  title: string;
  subtitle?: string;
  sections: { id: string; title: string; blocks: ReportBlock[] }[];
  [key: string]: unknown;
}
export interface ReportRequest {
  sections: string[] | null;
  author: string;
  images: { src: string; caption: string }[];
}

export const api = {
  health: () => json<Health>("GET", "/api/health"),
  validation: () => json<ValidationReport>("GET", "/api/validation"),
  model: () => json<ModelInfo>("GET", "/api/model"),
  library: () => json<Reference[]>("GET", "/api/library"),
  presets: () => json<Preset[]>("GET", "/api/presets"),
  overview: () => json<Overview>("GET", "/api/overview"),

  validate: (c: Scenario, signal?: AbortSignal) =>
    json<{ valid: boolean; problems: Problem[]; advisories: string[]; config?: Scenario }>(
      "POST", "/api/scenarios/validate", c, signal,
    ),
  preview: (c: Scenario, signal?: AbortSignal) => block("POST", "/api/scenarios/preview", c, signal),
  /** The first ten minutes of a scenario, flown with its guidance. Not stored. */
  sample: (c: Scenario, signal?: AbortSignal) => block("POST", "/api/scenarios/preview?guided=true", c, signal),
  scenarios: () => json<SavedScenario[]>("GET", "/api/scenarios"),
  createScenario: (c: Scenario) => json<SavedScenario>("POST", "/api/scenarios", c),
  updateScenario: (id: string, c: Scenario) => json<SavedScenario>("PUT", `/api/scenarios/${id}`, c),
  deleteScenario: (id: string) => json<void>("DELETE", `/api/scenarios/${id}`),

  runs: () => json<RunSummary[]>("GET", "/api/runs"),
  run: (id: string) => json<RunDetail>("GET", `/api/runs/${id}`),
  createRun: (config: Scenario, name = "", source = "") =>
    json<RunSummary & { config: Scenario; meta: Meta }>("POST", "/api/runs", { config, name, source }),
  renameRun: (id: string, name: string) => json<RunSummary>("PATCH", `/api/runs/${id}`, { name }),
  deleteRun: (id: string) => json<void>("DELETE", `/api/runs/${id}`),
  advance: (id: string, seconds: number, after: number | null) =>
    block("POST", `/api/runs/${id}/advance`, { seconds, after }),
  command: (id: string, kind: string, params: Record<string, unknown>, t: number) =>
    json<CommandResult>("POST", `/api/runs/${id}/command`, { kind, params, t }),
  history: (id: string, signal?: AbortSignal) => block("GET", `/api/runs/${id}/history`, undefined, signal),
  csv: async (id: string) => (await request("GET", `/api/runs/${id}/csv`)).blob(),
  report: (id: string, q: ReportRequest) => json<Report>("POST", `/api/runs/${id}/report`, q),
  reportPdf: async (id: string, q: ReportRequest) => (await request("POST", `/api/runs/${id}/report.pdf`, q)).blob(),

  propagate: (q: PropagateRequest, signal?: AbortSignal) =>
    json<PropagateResult>("POST", "/api/orbital/propagate", q, signal),
  convert: (q: ConvertRequest, signal?: AbortSignal) => json<ConvertResult>("POST", "/api/orbital/convert", q, signal),

  experiments: () => json<{ id: string; name: string; created: string; cases: number }[]>("GET", "/api/experiments"),
  experiment: (id: string) => json<Experiment>("GET", `/api/experiments/${id}`),
  createExperiment: (q: {
    name: string; config: Scenario; algorithms: Algorithm[]; seeds: number; noise_scales: number[];
  }) => json<Experiment>("POST", "/api/experiments", q),
  runCase: (id: string, idx: number, signal?: AbortSignal) =>
    json<CaseResult>("POST", `/api/experiments/${id}/cases/${idx}`, undefined, signal),
  deleteExperiment: (id: string) => json<void>("DELETE", `/api/experiments/${id}`),
};
