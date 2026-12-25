"use client";
import { Play, Square } from "lucide-react";
import { useState } from "react";
import type { Experiment } from "@/lib/api";
import { ALGORITHM, sig } from "@/lib/format";
import type { TermKey } from "@/lib/glossary";
import type { Algorithm } from "@/lib/types";
import { C } from "../charts/defs";
import { Plot } from "../charts/plot";
import { Button, Segmented, Status } from "../ui/basic";
import { Explain } from "../ui/explain";
import { Table } from "../ui/readout";

export const LAWS = Object.keys(ALGORITHM) as Algorithm[];

const METRICS: { key: string; label: string; unit: string; term?: TermKey; note?: string }[] = [
  { key: "rms_tracking_error_m", label: "Tracking error, RMS", unit: "m", term: "trackingError" },
  { key: "settling_time_s", label: "Settling time", unit: "s", term: "settlingTime", note: "Until the error stays below 1 m" },
  { key: "delta_v_mps", label: "Total Δv", unit: "m/s", term: "deltaV" },
  { key: "final_lateral_offset_m", label: "Lateral offset at the end", unit: "m", term: "lateralOffset" },
  { key: "violation_count", label: "Limit violations", unit: "" },
  { key: "guidance_mean_us", label: "Compute time per step", unit: "µs", note: "On the computer that runs the engine" },
];

/** One row per control law: a dot at the mean, a bar of one standard deviation, a thin line from minimum to maximum. */
function DotRows({ metric, e, noise }: { metric: (typeof METRICS)[number]; e: Experiment; noise: number }) {
  const rows = e.groups.filter((g) => g.noise_scale === noise);
  // One scale for all noise levels, so that switching between them shows the change.
  const all = e.groups.flatMap((g) => (g.stats[metric.key] ? [g.stats[metric.key].min, g.stats[metric.key].max] : []));
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const log = lo > 0 && hi / lo > 30;
  const f = (v: number) => (log ? Math.log10(v) : v);
  const a = log ? f(lo) - 0.05 : Math.min(0, lo);
  const b = log ? f(hi) + 0.05 : hi || 1;
  const pos = (v: number) => `${Math.max(0, Math.min(100, ((f(Math.max(v, log ? lo : -Infinity)) - a) / (b - a || 1)) * 100))}%`;
  return (
    <figure className="min-w-0 p-3">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2">
        <span className="font-medium">
          {metric.term ? <Explain term={metric.term}>{metric.label}</Explain> : metric.label} <span className="font-normal text-ink-3">{metric.unit}</span>
        </span>
        <span className="text-sm text-ink-3">{[log && "log scale", metric.note].filter(Boolean).join(", ")}</span>
      </figcaption>
      <ul>
        {rows.map((g) => {
          const s = g.stats[metric.key];
          return (
            <li key={g.algorithm} className="grid h-6 grid-cols-[6.5rem_minmax(0,1fr)_7.5rem] items-center gap-2">
              <span className="truncate text-ink-2">{ALGORITHM[g.algorithm]}</span>
              <span className="relative h-full border-l border-line-strong">
                <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
                {s && (
                  <span title={`Mean ${sig(s.mean)}, from ${sig(s.min)} to ${sig(s.max)}, ${s.n} runs`} className="absolute inset-0 block">
                    <span className="absolute top-1/2 h-px bg-ink-3" style={{ left: pos(s.min), right: `calc(100% - ${pos(s.max)})` }} />
                    {s.sd !== null && s.sd > 0 && <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-[1px] bg-chaser/45" style={{ left: pos(s.mean - s.sd), right: `calc(100% - ${pos(s.mean + s.sd)})` }} />}
                    <span className="absolute top-1/2 size-2 -translate-1/2 rounded-full bg-chaser ring-2 ring-bg-2" style={{ left: pos(s.mean) }} />
                  </span>
                )}
              </span>
              <span className="num text-right whitespace-nowrap">
                {s ? sig(s.mean) : "–"}
                <span className="text-ink-3">{s?.sd ? ` ±${sig(s.sd, 2)}` : ""}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

function Traces({ e, noise }: { e: Experiment; noise: number }) {
  const cases = e.cases.filter((c) => c.noise_scale === noise);
  const laws = LAWS.filter((a) => cases.some((c) => c.algorithm === a));
  const all = cases.flatMap((c) => c.trace.error.filter((v): v is number => v !== null && v > 0));
  const end = Math.max(...cases.map((c) => c.trace.t.at(-1) ?? 0), 1);
  if (!all.length) return null;
  const fit: [number, number, number, number] = [0, end, Math.floor(Math.log10(Math.max(1e-4, Math.min(...all)))), Math.ceil(Math.log10(Math.max(...all)))];
  return (
    <div className="grid gap-px *:shadow-[0_0_0_1px_var(--color-line)] sm:grid-cols-2 xl:grid-cols-3">
      {laws.map((a) => (
        <Plot
          key={a}
          className="h-48 bg-bg-2"
          title={ALGORITHM[a]}
          unit="tracking error, m"
          x="time"
          y="error"
          timeX
          logY
          wheel={false}
          fit={fit}
          version={cases.length}
          frame={() => ({
            lines: cases
              .filter((c) => c.algorithm === a)
              .map((c) => ({ key: String(c.seed), label: `Seed ${c.seed}`, color: C.truth, width: 1.25, alpha: 0.75, x: c.trace.t, y: c.trace.error })),
          })}
        />
      ))}
    </div>
  );
}

/** All results of one stored experiment. Without `onResume` it is read-only. */
export function Results({ e, running = false, onResume, onStop }: { e: Experiment; running?: boolean; onResume?: () => void; onStop?: () => void }) {
  const levels = [...new Set(e.plan.map((p) => p.noise_scale))];
  const [noise, setNoise] = useState(levels[0]);
  const level = levels.includes(noise) ? noise : levels[0];
  const done = e.completed.length;
  const seeds = new Set(e.plan.map((p) => p.seed)).size;
  const groups = e.groups.filter((g) => g.noise_scale === level);
  return (
    <div className="pb-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2">
        <span>
          {e.name}, {seeds} seed{seeds > 1 ? "s" : ""}, model {e.model_version}
        </span>
        {levels.length > 1 && <Segmented label="Sensor noise shown" value={String(level)} onChange={(v) => setNoise(Number(v))} options={levels.map((l) => ({ value: String(l), label: `${l}× noise` }))} />}
        {done < e.plan.length && (
          <span className="flex items-center gap-2">
            <progress value={done} max={e.plan.length} className="h-1.5 w-32 accent-(--color-chaser)" />
            <span className="num text-ink-2">
              {done}/{e.plan.length}
            </span>
            {onResume &&
              (running ? (
                <Button size="sm" icon={Square} onClick={onStop}>
                  Stop
                </Button>
              ) : (
                <Button size="sm" icon={Play} onClick={onResume}>
                  Continue
                </Button>
              ))}
          </span>
        )}
      </div>
      {done === 0 ? (
        <p className="p-6 text-ink-3">The first result appears in a moment.</p>
      ) : (
        <>
          <div className="grid gap-px bg-line *:bg-bg-2 lg:grid-cols-2">
            {METRICS.map((m) => (
              <DotRows key={m.key} metric={m} e={e} noise={level} />
            ))}
          </div>
          <p className="border-y px-3 py-2 text-sm text-ink-3">Dot: mean over seeds. Bar: one standard deviation. Line: smallest to largest.</p>
          <Traces e={e} noise={level} />
          <div className="p-3">
            <h2 className="mb-1.5 font-medium">All values at {level}× noise</h2>
            <Table
              caption="Comparison results"
              align={["l", "r", "r", ...METRICS.map(() => "r" as const)]}
              head={["Control law", "Runs", "Succeeded", ...METRICS.map((m) => `${m.label}${m.unit ? `, ${m.unit}` : ""}`)]}
              rows={groups.map((g) => [
                ALGORITHM[g.algorithm],
                g.runs,
                g.runs ? <Status key="s" tone={g.succeeded === g.runs ? "ok" : "limit"}>{`${g.succeeded} of ${g.runs}`}</Status> : "–",
                ...METRICS.map((m) => (g.stats[m.key] ? `${sig(g.stats[m.key].mean)}${g.stats[m.key].sd ? ` ±${sig(g.stats[m.key].sd, 2)}` : ""}` : "–")),
              ])}
            />
          </div>
        </>
      )}
    </div>
  );
}

