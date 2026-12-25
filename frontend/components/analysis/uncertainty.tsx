"use client";
import { useMemo, useState } from "react";
import { mission } from "@/lib/mission";
import { usePlayback } from "@/lib/playback";
import { C, chartDefs } from "../charts/defs";
import { TimeChart, type ChartDef } from "../charts/time-chart";
import { Segmented } from "../ui/basic";
import { ErrorEllipse, EstimatorSide, FILTER_PANE } from "./navigation";
import { CELL, Cells, RunGate, RunSelect, useDepth, Workbench } from "./workbench";

const SIGMA: ChartDef = {
  key: "sigma", title: "Navigation uncertainty, 3σ", term: "nav3s", axis: "3σ", unit: "m", log: true, floor: 1e-3, empty: "No navigation in a free-drift run.",
  read: "The filter starts unsure and becomes certain as readings arrive. An outage makes the line climb again.",
  series: [
    { key: "sx", label: "Radial", short: "R", color: C.r, get: (h) => h.derived("3sx", () => h.col("sx").map((v) => 3 * v)) },
    { key: "sy", label: "Along-track", short: "V", color: C.v, get: (h) => h.derived("3sy", () => h.col("sy").map((v) => 3 * v)) },
    { key: "sz", label: "Cross-track", short: "H", color: C.h, get: (h) => h.derived("3sz", () => h.col("sz").map((v) => 3 * v)) },
  ],
};

export function UncertaintyPage() {
  const config = usePlayback(mission, (p) => p.config);
  const defs = useMemo(() => chartDefs(config), [config]);
  const [kind, setKind] = useState<"position" | "velocity">("position");
  const depth = useDepth();
  const errors = kind === "position" ? [defs.errX, defs.errY, defs.errZ] : [defs.errVx, defs.errVy, defs.errVz];
  const raw = config?.navigation.estimator === "raw";
  return (
    <Workbench
      id="uncertainty"
      title="Errors and uncertainty"
      about={{
        ask: "How wrong can Tern be without knowing it?",
        text: "A real spacecraft never sees its own error, only its estimate of the uncertainty. In a simulation both are known, so you can check whether the filter is honest: the real error should stay inside the band it claims.",
        lesson: "estimation",
      }}
      bar={
        <>
          <RunSelect />
          {depth.all && <Segmented label="Error shown" value={kind} onChange={setKind} options={[{ value: "position", label: "Position" }, { value: "velocity", label: "Velocity" }]} />}
          {depth.control}
        </>
      }
      left={FILTER_PANE}
      right={{ title: "Estimator state", body: <EstimatorSide /> }}
    >
      <RunGate need="guided">
        {raw && <p className="border-b px-3 py-2 text-ink-2">This flight used raw measurements without a filter, so there is no uncertainty to compare the error with. Choose a flight with the Kalman filter to see it.</p>}
        <Cells className={depth.all ? "lg:grid-cols-6 lg:grid-rows-[minmax(16rem,1.2fr)_minmax(14rem,1fr)_minmax(14rem,1fr)]" : "lg:grid-cols-6 lg:grid-rows-[minmax(17rem,1fr)_minmax(15rem,1fr)]"}>
          <ErrorEllipse className={`${CELL} lg:col-span-2`} />
          <TimeChart def={depth.all ? SIGMA : defs.estimation} playback={mission} className={`${CELL} lg:col-span-4`} />
          {depth.all ? (
            <>
              {errors.map((d) => (
                <TimeChart key={d.key} def={d} playback={mission} className={`${CELL} lg:col-span-2`} />
              ))}
              <TimeChart def={defs.nis} playback={mission} className={`${CELL} lg:col-span-3`} />
              <TimeChart def={defs.nees} playback={mission} className={`${CELL} lg:col-span-3`} />
            </>
          ) : (
            <TimeChart def={defs.errY} playback={mission} className={`${CELL} lg:col-span-6`} />
          )}
        </Cells>
      </RunGate>
    </Workbench>
  );
}
