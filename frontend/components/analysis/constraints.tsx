"use client";
import { useMemo, useState } from "react";
import { fixed, met, sig } from "@/lib/format";
import { LIMIT_TERM } from "@/lib/glossary";
import { limitUse, type LimitUse } from "@/lib/insight";
import { mission } from "@/lib/mission";
import { usePlayback } from "@/lib/playback";
import type { Scenario } from "@/lib/types";
import { C } from "../charts/defs";
import { Spark } from "../charts/spark";
import { TimeChart, type ChartDef } from "../charts/time-chart";
import { EventLog } from "../mission/event-log";
import { cx, Status } from "../ui/basic";
import { Explain } from "../ui/explain";
import { RunGate, RunSelect, Workbench } from "./workbench";

/** The limit itself, with its value from the scenario. Same definitions as `constraints/monitor.py` in the engine. */
function rule(id: string, c: Scenario): string {
  const s = c.constraints;
  switch (id) {
    case "corridor":
      return `Approach: at most ${fixed(s.corridor_radius_m, 1)} m to the side at the port, widening by ${fixed(s.corridor_half_angle_deg, 0)}° with distance`;
    case "closing_speed":
      return `Approach: at most ${fixed(s.speed_limit_base_mps, 2)} m/s at the port, plus ${sig(s.speed_limit_slope, 2)} m/s per metre of gap`;
    case "orientation":
      return `Approach: at most ${fixed(s.max_orientation_error_deg, 0)}° away from the right direction`;
    case "keep_out":
      return `Transfer: no closer than ${fixed(c.guidance.keep_out_radius_m, 0)} m to Meridian`;
    case "navigation":
      return `Guided flight: 3σ of the position at most ${fixed(s.max_navigation_3sigma_m, 0)} m`;
    case "range_bound":
      return `Always: at most ${fixed(s.max_range_m / 1000, 0)} km from Meridian`;
    default:
      return "Always: distance at most 1 % of the orbit radius, so that the linear equations hold";
  }
}

const tone = (u: LimitUse) => (Number.isNaN(u.peak) ? "neutral" : u.peak > 1 ? "fail" : u.peak > 0.8 ? "limit" : "ok");
const word = (u: LimitUse) => (Number.isNaN(u.peak) ? "Not used in this flight" : u.peak > 1 ? "Exceeded" : u.peak > 0.8 ? "Close" : "Kept");

function Limits() {
  const version = usePlayback(mission, (p) => p.history.version + p.history.epoch * 1e6);
  const config = usePlayback(mission, (p) => p.config);
  const [pick, setPick] = useState<string | null>(null);
  const use = useMemo(() => {
    void version;
    return limitUse(mission.history);
  }, [version]);
  // Start with the limit that was used the most.
  const worst = use.reduce((a, b) => (b.peak > (Number.isNaN(a.peak) ? -1 : a.peak) ? b : a), use[0]);
  const open = use.find((u) => u.id === pick) ?? worst;
  const def = useMemo<ChartDef>(
    () => ({
      key: `limit-${open.id}`, title: open.label, term: LIMIT_TERM[open.key], axis: "Share of the limit", unit: "%", zeroBased: true, minSpan: 110, digits: 3,
      read: "At 100 % the limit is reached. The line has gaps where the limit does not apply.",
      limits: [{ value: 100, label: "Limit" }],
      empty: "This limit did not apply in this flight.",
      series: [{ key: "u", label: "In use", color: C.truth, get: (h) => h.derived(`${open.key}%`, () => h.col(open.key).map((v) => v * 100)) }],
    }),
    [open.id, open.key, open.label],
  );
  if (!config) return null;
  return (
    <div className="grid gap-px bg-line lg:h-full lg:grid-cols-[minmax(24rem,5fr)_minmax(0,7fr)] lg:grid-rows-[minmax(18rem,1fr)_minmax(12rem,0.6fr)]">
      <ul className="bg-bg-2 lg:row-span-2 lg:overflow-auto" aria-label="Safety limits">
        {use.map((u) => (
          <li key={u.id} className={cx("relative border-b px-4 py-3", open.id === u.id && "bg-surface")}>
            {open.id === u.id && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-chaser" />}
            <div className="flex items-baseline justify-between gap-3">
              <Explain term={LIMIT_TERM[u.key]} className="font-medium">
                {u.label}
              </Explain>
              <Status tone={tone(u)} className="shrink-0 text-sm text-ink-2">
                {word(u)}
              </Status>
            </div>
            <p className="text-sm text-ink-3">{rule(u.id, config)}</p>
            {!Number.isNaN(u.peak) && (
              <button type="button" onClick={() => setPick(u.id)} aria-pressed={open.id === u.id} title={`Show ${u.label} over the flight`} className="mt-1.5 grid w-full grid-cols-[minmax(0,1fr)_auto] items-end gap-3 text-left">
                <Spark y={mission.history.col(u.key)} limit={1} className="h-7" />
                <span className="text-sm text-ink-2">
                  Peak <span className="num text-ink">{fixed(u.peak * 100, 0)} %</span> at <span className="num">{met(u.at)}</span>
                </span>
              </button>
            )}
            {u.beyond > 0 && <p className="mt-1 text-sm text-limit">Beyond the limit for {fixed(u.beyond, 0)} s</p>}
          </li>
        ))}
      </ul>
      <TimeChart key={def.key} def={def} playback={mission} className="h-[19rem] bg-bg-2 lg:h-full" />
      <EventLog playback={mission} all className="h-[17rem] bg-bg-2 lg:h-full" />
    </div>
  );
}

export function ConstraintsPage() {
  return (
    <Workbench
      id="constraints"
      title="Constraints"
      about={{
        ask: "Did Tern stay safe all the way?",
        text: "Seven limits are checked at every step. A share of 100 % means that a limit is reached; a good plan keeps some distance from it.",
        lesson: "docking",
      }}
      bar={<RunSelect />}
    >
      <RunGate>
        <Limits />
      </RunGate>
    </Workbench>
  );
}
