"use client";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { api } from "@/lib/api";
import { distance, fixed, met, runState, sig } from "@/lib/format";
import { liveValue, type TermKey } from "@/lib/glossary";
import { estimationError, trackingError } from "@/lib/history";
import { closestPass, insideBand, limitUse, rms } from "@/lib/insight";
import { mission, useMission } from "@/lib/mission";
import { usePlayback } from "@/lib/playback";
import { useEngineering } from "@/lib/settings";
import { useApi } from "@/lib/use-api";
import { C } from "../charts/defs";
import { Spark } from "../charts/spark";
import { Status } from "../ui/basic";
import { Explain } from "../ui/explain";
import { RunGate, RunSelect } from "./workbench";

interface Line {
  href: string;
  name: string;
  ask: string;
  term: TermKey;
  label: string;
  value: string;
  unit?: string;
  note?: string;
  spark?: { y: Float64Array; log?: boolean; limit?: number; color?: string };
}

const has = (v: number) => Number.isFinite(v);

/** One answer per page, each with a value from the flight that is open. */
function useLines(): Line[] {
  const version = usePlayback(mission, (p) => p.history.version + p.history.epoch * 1e6);
  const config = usePlayback(mission, (p) => p.config);
  const experiments = useApi("experiments", api.experiments);
  return useMemo(() => {
    void version;
    if (!config) return [];
    const h = mission.history;
    const last = h.rows - 1;
    const x = { h, i: last, t: h.at("t", last), config, status: null };
    const pass = closestPass(h);
    const [d, du] = distance(pass.d);
    const free = config.objective === "free_drift";
    const period = liveValue("period", x);
    const worst = limitUse(h).reduce((a, b) => (b.peak > (has(a.peak) ? a.peak : -1) ? b : a));
    const inside = insideBand(h);
    const e = rms(estimationError(h));
    const track = trackingError(h);
    const gap = h.at("gap", last);
    const docks = config.objective === "dock";
    const share = h.derived("worst-limit", () => {
      const all = limitUse(h).map((u) => h.col(u.key));
      return new Float64Array(h.rows).map((_, i) => Math.max(...all.map((c) => (has(c[i]) ? c[i] : 0))));
    });
    const none = "Not part of a free drift";
    return [
      { href: "/analysis/orbital-mechanics", name: "Orbital mechanics", ask: "What shapes an orbit?", term: "period", label: "One orbit takes", value: period?.[0] ?? "–", unit: period?.[1], spark: { y: h.col("calt"), color: C.target }, note: "The line is the altitude of Tern" },
      { href: "/analysis/relative-motion", name: "Relative motion", ask: "How did Tern move around Meridian?", term: "distance", label: "Closest distance", value: d, unit: du, note: has(pass.t) ? `Reached at ${met(pass.t)}` : undefined, spark: { y: h.col("range"), log: !free } },
      { href: "/analysis/navigation", name: "Navigation", ask: "How well did Tern know where it was?", term: "estimationError", label: "Typical position error", value: free ? "–" : sig(e), unit: "m", note: free ? none : "Root mean square over the flight", spark: free ? undefined : { y: estimationError(h), log: true, color: C.estimate } },
      { href: "/analysis/guidance", name: "Guidance", ask: "How well did Tern follow its path, and at what cost?", term: "deltaV", label: "Change of velocity used", value: free ? "–" : fixed(h.at("dv", last), 2), unit: "m/s", note: free ? none : "The line is the distance to the reference path", spark: free ? undefined : { y: track, log: true } },
      { href: "/analysis/docking", name: "Docking", ask: "How did the last metres go?", term: "gap", label: "Gap between the ports at the end", value: docks && has(gap) ? fixed(Math.max(0, gap), 3) : "–", unit: "m", note: docks ? `Sideways offset ${sig(h.at("lateral", last), 2)} m` : "This flight does not dock", spark: docks ? { y: h.col("gap"), log: true } : undefined },
      { href: "/analysis/uncertainty", name: "Errors and uncertainty", ask: "Was Tern as sure as it should be?", term: "nav3s", label: "Errors inside the 3σ band", value: has(inside) ? fixed(inside * 100, 1) : "–", unit: "%", note: free ? none : has(inside) ? "About 99.7 % is expected of an honest filter" : "Raw measurements have no such band", spark: has(inside) ? { y: h.col("nav3s"), log: true, color: "#9a87ff" } : undefined },
      { href: "/analysis/constraints", name: "Constraints", ask: "Did Tern stay safe all the way?", term: "speedLimit", label: `Closest to its limit: ${worst.label.toLowerCase()}`, value: has(worst.peak) ? fixed(worst.peak * 100, 0) : "–", unit: "% of the limit", note: worst.peak > 1 ? "The limit was exceeded" : "Every limit was kept", spark: { y: share, limit: 1 } },
      { href: "/analysis/experiments", name: "Experimental results", ask: "Does the result hold more than once?", term: "seed", label: "Stored experiments", value: experiments.data ? String(experiments.data.length) : "–", note: "Many flights of one scenario, compared" },
    ];
  }, [version, config, experiments.data]);
}

function Lines() {
  const lines = useLines();
  const run = useMission((s) => s.run);
  const engineering = useEngineering();
  if (!run) return null;
  const s = runState(run);
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-6 pb-12">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 pb-5">
        <div className="min-w-0">
          <h1 className="text-xl">What this flight can tell you</h1>
          <p className="mt-1 max-w-2xl text-ink-2">
            Each line answers one question with a value from the recorded flight. Open a line to see how the value came about{engineering ? "." : ", first in pictures, then in numbers."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Status tone={s.tone} className="text-ink-2">{s.label}</Status>
          <RunSelect />
        </div>
      </header>
      <ul className="border-t border-line-strong">
        {lines.map((l) => (
          <li key={l.href} className="group relative grid items-center gap-x-6 gap-y-2 border-b px-1 py-3 hover:bg-bg-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)] lg:grid-cols-[minmax(0,1fr)_14rem_minmax(0,17rem)_1.25rem]">
            <div className="min-w-0">
              <h2 className="text-md font-medium">
                <Link href={l.href} className="after:absolute after:inset-0">
                  {l.ask}
                </Link>
              </h2>
              <p className="text-ink-3">{l.name}</p>
            </div>
            <div className="max-lg:order-last max-lg:sm:col-span-2">{l.spark && <Spark {...l.spark} className="h-9" />}</div>
            <div className="min-w-0">
              <p className="text-sm text-ink-3">
                <Explain term={l.term} className="relative z-10">
                  {l.label}
                </Explain>
              </p>
              <p className="num text-lg">
                {l.value} {l.unit && l.value !== "–" && <span className="text-sm text-ink-3">{l.unit}</span>}
              </p>
              {l.note && <p className="text-sm text-ink-3">{l.note}</p>}
            </div>
            <ChevronRight size={18} className="text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink max-lg:hidden" aria-hidden />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AnalysisOverview() {
  const run = useMission((s) => !!s.run);
  const shown = usePlayback(mission, (p) => p.history.rows > 0) && run;
  return (
    <div className="h-full overflow-auto">
      {!shown && <h1 className="sr-only">Analysis</h1>}
      <RunGate>
        <Lines />
      </RunGate>
    </div>
  );
}
