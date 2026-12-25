import type { Outcome, RunSummary } from "./types";

const NONE = "–";
const ok = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);
/** A real minus sign, and no "-0.00". */
const minus = (s: string) => (/^-0*\.?0*$/.test(s) ? s.slice(1) : s.replace("-", "\u2212"));

export const fixed = (v: number | null | undefined, d = 2) => (ok(v) ? minus(v.toFixed(d)) : NONE);

/** Fixed decimals with thin separators for long numbers. */
export function grouped(v: number | null | undefined, d = 0): string {
  if (!ok(v)) return NONE;
  return minus(v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }));
}

/** Three significant digits, with powers of ten for very large or small values. */
export function sig(v: number | null | undefined, digits = 3): string {
  if (!ok(v)) return NONE;
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1e6 || a < 1e-3) {
    const e = Math.floor(Math.log10(a));
    const sup = [...String(e)].map((c) => ({ "-": "⁻" })[c] ?? "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c]).join("");
    return `${minus((v / 10 ** e).toFixed(digits - 1))}×10${sup}`;
  }
  const d = Math.max(0, digits - 1 - Math.floor(Math.log10(a)));
  return grouped(v, d);
}

/** At most five digits and never a power of ten above 0.0005, for legends with three values in a row. */
export const brief = (v: number | null | undefined) => (ok(v) && Math.abs(v) < 1 && Math.abs(v) >= 5e-4 ? fixed(v, 3) : sig(v));

/** Splits a distance into number and unit so that the unit can sit in its own column. */
export function distance(v: number | null | undefined, unit: "auto" | "m" | "km" = "auto"): [string, string] {
  if (!ok(v)) return [NONE, "m"];
  const km = unit === "km" || (unit === "auto" && Math.abs(v) >= 10_000);
  const x = km ? v / 1000 : v;
  const a = Math.abs(x);
  return [grouped(x, km ? 3 : a >= 1000 ? 1 : a >= 100 ? 2 : 3), km ? "km" : "m"];
}

/** Mission elapsed time, h:mm:ss. */
export function met(t: number | null | undefined, tenths = false): string {
  if (!ok(t)) return NONE;
  const s = Math.max(0, tenths ? Math.floor(t * 10) / 10 : Math.floor(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s - h * 3600 - m * 60;
  return `${h}:${String(m).padStart(2, "0")}:${tenths ? r.toFixed(1).padStart(4, "0") : String(Math.floor(r)).padStart(2, "0")}`;
}

/** "1 h 12 min", for prose. */
export function duration(t: number | null | undefined): string {
  if (!ok(t)) return NONE;
  if (t < 90) return `${Math.round(t)} s`;
  const m = Math.round(t / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export const utc = (epoch: string, t: number) =>
  new Date(Date.parse(epoch) + t * 1000).toISOString().slice(0, 19).replace("T", " ");

export function when(iso: string): string {
  const d = new Date(iso);
  const mins = (Date.now() - d.getTime()) / 60000;
  if (mins < 1) return "just now";
  if (mins < 60) return `${Math.floor(mins)} min ago`;
  if (mins < 60 * 24) return `${Math.floor(mins / 60)} h ago`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const OUTCOME: Record<Outcome, { label: string; tone: "ok" | "fail" | "limit" | "neutral" }> = {
  docked: { label: "Docked", tone: "ok" },
  rendezvous_achieved: { label: "Rendezvous achieved", tone: "ok" },
  propagation_complete: { label: "Propagation complete", tone: "neutral" },
  hold_complete: { label: "Hold complete", tone: "ok" },
  docking_failed: { label: "Docking failed", tone: "fail" },
  aborted: { label: "Aborted", tone: "limit" },
  incomplete: { label: "Incomplete", tone: "limit" },
  stopped: { label: "Stopped", tone: "neutral" },
};

export function runState(r: Pick<RunSummary, "status" | "outcome">) {
  if (r.outcome) return OUTCOME[r.outcome];
  return r.status === "halted"
    ? { label: "Paused by constraint", tone: "limit" as const }
    : { label: "In progress", tone: "neutral" as const };
}

export const OBJECTIVE = {
  free_drift: "Free drift",
  station_keeping: "Station keeping",
  rendezvous: "Rendezvous",
  dock: "Docking",
} as const;

export const ALGORITHM = {
  proportional: "Proportional",
  pid: "PID",
  lqr: "LQR",
  cw_targeting: "CW targeting",
  mpc: "MPC",
} as const;

export function download(data: Blob | string, name: string, type = "text/plain") {
  const url = URL.createObjectURL(typeof data === "string" ? new Blob([data], { type }) : data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "odyssey";
