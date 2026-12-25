"use client";
import { useMemo, useState } from "react";
import { covarianceEllipse } from "@/lib/analysis";
import { fixed, grouped, sig } from "@/lib/format";
import type { History } from "@/lib/history";
import { filterTotals } from "@/lib/insight";
import { mission } from "@/lib/mission";
import { usePlayback, useTick } from "@/lib/playback";
import type { Scenario } from "@/lib/types";
import { C, chartDefs } from "../charts/defs";
import { Plot } from "../charts/plot";
import { TimeChart, type ChartDef } from "../charts/time-chart";
import { NavigationForm } from "../mission/config-forms";
import { EstimationSection, MEAS } from "../mission/telemetry";
import { Section, Segmented } from "../ui/basic";
import { Row, Rows } from "../ui/readout";
import { DraftPane } from "./draft-pane";
import { CELL, Cells, RunGate, RunSelect, useDepth, Workbench } from "./workbench";

function Totals() {
  const version = usePlayback(mission, (p) => p.history.version);
  const config = usePlayback(mission, (p) => p.config);
  const m = useMemo(() => {
    void version;
    return config ? filterTotals(mission.history) : null;
  }, [version, config]);
  if (!m || !config) return null;
  const taken = m.count[1] + m.count[2] + m.count[3];
  const filtered = config.navigation.estimator === "kalman";
  return (
    <Section title="Filter performance">
      <Rows>
        <Row term="estimationError" label="Position error, RMS" value={sig(m.position)} unit="m" />
        <Row term="velocityEstimationError" label="Velocity error, RMS" value={sig(m.velocity)} unit="m/s" />
        <Row term="estimationError" label="Largest position error" value={sig(m.worst)} unit="m" />
        {filtered && <Row term="nav3s" label="Errors inside 3σ" value={fixed(100 * m.inside, 1)} unit="%" title="99.7 % expected for a consistent filter" />}
        {filtered && <Row term="nees" label="Mean NEES, expect 6" value={fixed(m.nees, 2)} title="Squared error in units of the filter's covariance, 6 states" />}
        {filtered && <Row term="nis" label={`Mean NIS, expect ${config.navigation.sensor === "relative_state" ? 6 : 3}`} value={fixed(m.nis, 2)} title="Squared innovation in units of its predicted covariance, accepted measurements" />}
        <Row term="measurement" label="Measurements accepted" value={grouped(m.count[1])} />
        <Row label={MEAS[2]} value={grouped(m.count[2])} />
        <Row label={MEAS[3]} value={grouped(m.count[3])} />
      </Rows>
      <p className="mt-1.5 text-sm text-ink-3">
        Over the {grouped(taken)} measurement times computed so far. The true state is known here because this is a simulation.
      </p>
    </Section>
  );
}

/** State of the estimator at the playhead and over the flight. */
export function EstimatorSide() {
  useTick(mission);
  const c = mission.config;
  if (!c || !mission.history.rows || c.objective === "free_drift") return null;
  const h = mission.history;
  const i = h.index(mission.t);
  const s = (["sx", "sy", "sz", "svx", "svy", "svz"] as const).map((k) => 3 * h.at(k, i));
  return (
    <>
      <EstimationSection h={h} i={i} config={c} />
      <Totals />
      {c.navigation.estimator === "kalman" && (
        <Section title="Uncertainty now, 3σ">
          <Rows>
            {["Radial", "Along-track", "Cross-track"].map((l, k) => (
              <Row key={l} term="nav3s" label={l} mark={[C.r, C.v, C.h][k]} value={sig(s[k])} unit="m" />
            ))}
            {["Radial rate", "Along-track rate", "Cross-track rate"].map((l, k) => (
              <Row key={l} term="nav3s" label={l} mark={[C.r, C.v, C.h][k]} value={sig(s[k + 3])} unit="m/s" />
            ))}
          </Rows>
        </Section>
      )}
    </>
  );
}

const DEG = 180 / Math.PI;
/** Innovation of one measured quantity inside its predicted 3-sigma. */
function innovation(c: Scenario | null, k: 1 | 2 | 3): ChartDef {
  const angular = c?.navigation.sensor === "range_bearing" && k > 1;
  const f = angular ? DEG : 1;
  const names = c?.navigation.sensor === "range_bearing" ? ["Range", "Azimuth", "Elevation"] : ["Radial", "Along-track", "Cross-track"];
  const [v, s] = [`n${k}`, `ns${k}`] as ["n1", "ns1"];
  const get = (col: "n1" | "ns1", m: number, tag: string) => (h: History) => h.derived(`${col}${tag}${f}`, () => h.col(col).map((x) => x * m * f));
  return {
    key: `innovation${k}`, title: `${names[k - 1]} innovation`, term: "measurement",
    read: "The difference between a reading and what the filter expected. Dots inside the band are normal noise.", unit: angular ? "deg" : "m", robust: true,
    empty: c?.navigation.estimator === "raw" ? "The raw estimator has no innovation." : "No measurement yet.",
    series: [
      { key: "hi", label: "+3σ", color: C.bandEdge, width: 1, get: get(s, 3, "hi"), quiet: true, band: C.band },
      { key: "lo", label: "−3σ", color: C.bandEdge, width: 1, get: get(s, -3, "lo"), quiet: true },
      { key: "in", label: "Measured minus predicted", color: C.measured, points: true, get: get(v, 1, "in") },
    ],
  };
}

/** Truth, measurements and estimate in the orbital plane. "Follow" keeps a small window around the chaser. */
function Paths({ follow, className }: { follow: boolean; className?: string }) {
  useTick(mission);
  const version = usePlayback(mission, (p) => p.history.version);
  const h = mission.history;
  const i = h.index(mission.t);
  const window = () => {
    if (!follow) return null;
    // Wide enough for the last samples and for the spread of the measurements.
    const [cx, cy] = [h.at("y", i), h.at("x", i)];
    let r = 0.5;
    for (let j = Math.max(0, i - 60); j <= i; j++) {
      const [a, b] = [h.at("my", j), h.at("mx", j)];
      if (Number.isFinite(a)) r = Math.max(r, Math.min(400, Math.hypot(a - cx, b - cy)));
      r = Math.max(r, Math.min(400, Math.hypot(h.at("ey", j) - cx, h.at("ex", j) - cy) || 0));
    }
    const q = 10 ** (Math.ceil(Math.log10(r) * 6) / 6); // steps, so that the scale does not flicker
    return [cx - q, cx + q, cy - q, cy + q] as [number, number, number, number];
  };
  return (
    <Plot
      className={className}
      title="True, measured and estimated path"
      unit="m"
      x="along-track"
      y="radial"
      equal
      playback={mission}
      read="est"
      fit={window}
      version={follow ? mission.t : version}
      frame={() => {
        const at = h.index(mission.t) + 1;
        const e = covarianceEllipse(h.at("sy", at - 1) ** 2, h.at("sx", at - 1) ** 2, h.at("pxy", at - 1));
        const t = h.col("t");
        return {
          lines: [
            { key: "meas", label: "Measured", color: C.measured, dots: true, x: h.col("my"), y: h.col("mx"), end: at, t },
            { key: "true", label: "True", color: C.truth, width: 2, x: h.col("y"), y: h.col("x"), end: at, t },
            { key: "est", label: "Estimated", color: C.estimate, dash: true, width: 1.75, x: h.col("ey"), y: h.col("ex"), end: at, t },
          ],
          ellipses: [{ x: h.at("ey", at - 1), y: h.at("ex", at - 1), ...e, color: "#9a87ff", fill: "rgb(154 135 255 / 0.15)" }],
        };
      }}
      legend={[
        { label: "True", color: C.truth },
        { label: "Measured", color: C.measured, mark: true },
        { label: "Estimated", color: C.estimate, dash: true },
        { label: "3σ", color: "#9a87ff", mark: true },
      ]}
    />
  );
}

/** Recent errors of the estimate against the filter's 3-sigma ellipse, both around the true position. */
export function ErrorEllipse({ className }: { className?: string }) {
  const version = usePlayback(mission, (p) => Math.floor(p.t / 20) + p.history.epoch * 1e6);
  const h = mission.history;
  const spread = () => {
    const i = h.index(mission.t);
    let r = 1e-3;
    for (let j = Math.max(0, i - 120); j <= i; j++) r = Math.max(r, 3.4 * (h.at("sx", j) || 0), 3.4 * (h.at("sy", j) || 0), Math.abs(h.at("ex", j) - h.at("x", j)) || 0, Math.abs(h.at("ey", j) - h.at("y", j)) || 0);
    return [-r, r, -r, r] as [number, number, number, number];
  };
  return (
    <Plot
      className={className}
      title="Error against its 3σ ellipse"
      unit="m"
      x="along-track"
      y="radial"
      equal
      playback={mission}
      fit={spread}
      version={version}
      frame={() => {
        const i = h.index(mission.t);
        const from = Math.max(0, i - 120);
        const ex = h.difference("ey", "y").subarray(from, i + 1);
        const ey = h.difference("ex", "x").subarray(from, i + 1);
        const e = covarianceEllipse(h.at("sy", i) ** 2, h.at("sx", i) ** 2, h.at("pxy", i));
        return {
          lines: [{ key: "trail", label: "Last samples", color: C.estimate, width: 1, alpha: 0.55, x: ex, y: ey, t: h.col("t").subarray(from, i + 1) }],
          ellipses: [{ x: 0, y: 0, ...e, color: "#9a87ff", fill: "rgb(154 135 255 / 0.12)" }],
          marks: [{ x: ex[ex.length - 1], y: ey[ey.length - 1], color: C.estimate }],
        };
      }}
      legend={[{ label: "Estimate minus truth", color: C.estimate, mark: true }, { label: "3σ", color: "#9a87ff", mark: true }]}
    />
  );
}

export const FILTER_PANE = { title: "Sensor and filter", body: <DraftPane title="Sensor and filter" sections={[{ title: "Settings of the next run", body: (f) => <NavigationForm {...f} /> }]} /> };

export function NavigationPage() {
  const config = usePlayback(mission, (p) => p.config);
  const defs = useMemo(() => chartDefs(config), [config]);
  const [view, setView] = useState<"follow" | "all">("follow");
  const inn = useMemo(() => ([1, 2, 3] as const).map((k) => innovation(config, k)), [config]);
  const depth = useDepth();
  return (
    <Workbench
      id="navigation"
      title="Navigation"
      about={{
        ask: "How does Tern know where it is?",
        text: "Its sensor readings jump around, so a filter combines them with the laws of motion. The dots are readings, the dashed line is the result, and the solid line is where Tern really was.",
        lesson: "kalman",
      }}
      bar={
        <>
          <RunSelect />
          <Segmented label="Path shown" value={view} onChange={setView} options={[{ value: "follow", label: "Follow Tern" }, { value: "all", label: "Whole path" }]} />
          {depth.control}
        </>
      }
      left={FILTER_PANE}
      right={{ title: "Estimator state", body: <EstimatorSide /> }}
    >
      <RunGate need="guided">
        <Cells className={depth.all ? "lg:grid-cols-6 lg:grid-rows-[minmax(16rem,1.35fr)_minmax(13rem,1fr)]" : "lg:grid-cols-6 lg:grid-rows-[minmax(16rem,1.4fr)_minmax(14rem,1fr)]"}>
          <Paths follow={view === "follow"} className={`${CELL} lg:col-span-6`} />
          {depth.all ? (
            <>
              <div className="grid gap-px bg-line! *:bg-bg-2 lg:col-span-6 lg:grid-cols-6">
                <TimeChart def={defs.estimation} playback={mission} className={`${CELL} lg:col-span-3`} />
                <TimeChart def={defs.velocityEstimation} playback={mission} className={`${CELL} lg:col-span-3`} />
              </div>
              {inn.map((d) => (
                <TimeChart key={d.key} def={d} playback={mission} className="h-[17rem] lg:col-span-2 lg:h-[15rem]" />
              ))}
            </>
          ) : (
            <TimeChart def={defs.estimation} playback={mission} className={`${CELL} lg:col-span-6`} />
          )}
        </Cells>
      </RunGate>
    </Workbench>
  );
}
