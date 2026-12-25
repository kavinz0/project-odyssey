"use client";
import { useMemo, useRef, useState } from "react";
import { closestApproach, covarianceEllipse } from "@/lib/analysis";
import { cwPosition } from "@/lib/astro/orbit";
import { distance, fixed, grouped, met, sig } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { usePlayback, useTick } from "@/lib/playback";
import type { Scenario } from "@/lib/types";
import { C, chartDefs } from "../charts/defs";
import { Plot, type PlotFrame } from "../charts/plot";
import { TimeChart } from "../charts/time-chart";
import { ConstraintSection, Headline } from "../mission/telemetry";
import { PartInfo, ViewportTools } from "../mission/viewport-tools";
import { Viewport } from "../scene/viewport";
import { Section, Segmented, Status } from "../ui/basic";
import { Row, Rows } from "../ui/readout";
import { CELL, Cells, RunGate, RunSelect, useBox, useDepth, Workbench } from "./workbench";

const HORIZON = 240;

/** State the prediction starts from: what the filter believes, or the truth when no filter runs. */
function belief() {
  const h = mission.history;
  const i = h.index(mission.t);
  const est = Number.isFinite(h.at("ex", i));
  const k = est ? (["ex", "ey", "ez", "evx", "evy", "evz"] as const) : (["x", "y", "z", "vx", "vy", "vz"] as const);
  const state = k.map((c) => h.at(c, i));
  const v = (c: "sx" | "sy" | "sz" | "svx" | "svy" | "svz") => h.at(c, i) ** 2;
  const cov = est && Number.isFinite(h.at("sx", i)) ? [v("sx"), v("sy"), v("sz"), h.at("pxy", i), h.at("pxz", i), h.at("pyz", i), v("svx"), v("svy"), v("svz")] : undefined;
  return { state, cov, est, i };
}

/** Flown path, prediction and reference in one LVLH plane. */
export function TrajectoryPlot({ plane = "xy", near = false, className }: { plane?: "xy" | "yz"; near?: boolean; className?: string }) {
  const config = usePlayback(mission, (p) => p.config);
  const meta = usePlayback(mission, (p) => p.meta);
  const version = usePlayback(mission, (p) => p.history.version + p.history.epoch * 1e6);
  const vert = plane === "xy" ? "x" : "z";
  const bufRef = useRef({ x: new Float64Array(HORIZON + 1), y: new Float64Array(HORIZON + 1), p: [0, 0, 0] });
  const frame = (): PlotFrame => {
    const h = mission.history;
    if (!h.rows || !meta) return { lines: [] };
    const { state, cov, i } = belief();
    const buf = bufRef.current;
    for (let k = 0; k <= HORIZON; k++) {
      cwPosition(meta.mean_motion, state, (meta.period * k) / HORIZON, buf.p);
      buf.x[k] = buf.p[1];
      buf.y[k] = plane === "xy" ? buf.p[0] : buf.p[2];
    }
    const free = config?.objective === "free_drift";
    const e = cov && (plane === "xy" ? covarianceEllipse(cov[1], cov[0], cov[3]) : covarianceEllipse(cov[1], cov[2], cov[5]));
    const hold = meta.hold_point;
    const ph = plane === "xy" ? 0 : 2;
    return {
      lines: [
        ...(free ? [] : [{ key: "ref", label: "Reference", color: C.reference, dash: true, width: 1.25, x: h.col("ry"), y: h.col(plane === "xy" ? "rx" : "rz"), t: h.col("t") }]),
        { key: "pred", label: "Free-drift prediction", color: C.estimate, dash: true, width: 1.25, x: buf.x, y: buf.y },
        { key: "rest", label: "Flown", color: C.truth, alpha: 0.28, x: h.col("y"), y: h.col(vert), t: h.col("t") },
        { key: "flown", label: "Flown", color: C.truth, width: 2, arrows: true, x: h.col("y"), y: h.col(vert), end: i + 1 },
      ],
      ellipses: e ? [{ x: state[1], y: state[plane === "xy" ? 0 : 2], ...e, color: "#9a87ff", fill: "rgb(154 135 255 / 0.18)" }] : [],
      marks: [
        ...(free || !hold || config?.objective === "station_keeping" ? [] : [{ x: hold[1], y: hold[ph], color: "#ffb84a", shape: "ring" as const, label: "Hold", below: true }]),
        { x: 0, y: 0, color: C.target, shape: "square" as const, label: "Target" },
        { x: h.at("y", i), y: h.at(vert, i), color: C.truth, label: "Chaser" },
      ],
    };
  };
  const fit = (): [number, number, number, number] | null => {
    const h = mission.history;
    if (!near) {
      // The extent of what was flown and planned; a long prediction must not shrink it.
      let [a, b, c, d] = [0, 0, 0, 0];
      for (const [kx, ky] of [["y", vert], ["ry", plane === "xy" ? "rx" : "rz"]] as const) {
        const [xs, ys] = [h.col(kx), h.col(ky)];
        for (let i = 0; i < xs.length; i++) if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) [a, b, c, d] = [Math.min(a, xs[i]), Math.max(b, xs[i]), Math.min(c, ys[i]), Math.max(d, ys[i])];
      }
      const [pw, ph] = [Math.max(10, (b - a) * 0.08), Math.max(10, (d - c) * 0.12)];
      return [a - pw, b + pw, c - ph, d + ph];
    }
    const r = (config?.guidance.hold_distance_m ?? 200) * 1.25;
    return [-r, r * 0.35, -r * 0.3, r * 0.3];
  };
  return (
    <Plot
      title={near ? "Near the target" : plane === "xy" ? "In the orbital plane" : "From above"}
      unit="m"
      x="along-track"
      y={plane === "xy" ? "radial" : "cross-track"}
      equal
      read="rest"
      playback={mission}
      frame={frame}
      fit={fit}
      version={`${version}${plane}${near}`}
      className={className}
      legend={[
        { label: "Flown", color: C.truth },
        { label: "Free drift from here", color: C.estimate, dash: true },
        ...(config?.objective === "free_drift" ? [] : [{ label: "Reference", color: C.reference, dash: true }, { label: "3σ", color: "#9a87ff", mark: true }]),
      ]}
    />
  );
}

function ApproachSection({ config }: { config: Scenario }) {
  const meta = mission.meta!;
  const { state, cov, est, i } = belief();
  const h = mission.history;
  const next = closestApproach(meta.mean_motion, state, meta.period, cov);
  const inside = next.distance < config.guidance.keep_out_radius_m;
  const range = h.col("range");
  let k = 0;
  for (let j = 1; j <= i; j++) if (range[j] < range[k]) k = j;
  const [d, u] = distance(next.distance);
  const [dn, un] = distance(range[k]);
  return (
    <Section title="Closest approach">
      <Rows>
        <Row term="freeDrift" label="If thrust stops now" value={d} unit={u} tone={inside && config.objective !== "free_drift" ? "limit" : undefined} title="Smallest distance during the next orbit, linear model" />
        <Row label="Reached in" value={met(next.dt)} />
        {cov && <Row term="nav3s" label="3σ of that distance" value={sig(3 * next.sigma)} unit="m" />}
        <Row label="Closest so far" value={dn} unit={un} />
        <Row label="Reached at" value={met(h.at("t", k))} />
      </Rows>
      <p className="mt-1.5 text-sm text-ink-3">
        Drift over the next orbit from the {est ? "estimated" : "true"} state, Clohessy-Wiltshire model.
        {cov && " The spread uses the filter's position and velocity variances and leaves out the terms between them."} A model result, not a safety statement.
      </p>
    </Section>
  );
}

function PlanSection({ config }: { config: Scenario }) {
  const plan = useMission((s) => s.status?.plan ?? null);
  if (!plan) return null;
  const mag = (v: number[]) => Math.hypot(...v);
  const ok = plan.scan_time.map((t, i) => (plan.scan_ok[i] ? t / 60 : null));
  return (
    <Section title="Transfer plan" aside={<Status tone={plan.satisfied ? "ok" : "limit"}>{plan.satisfied ? "Meets limits" : "Best available"}</Status>}>
      <Rows>
        <Row label="Departure" value={met(plan.start_time)} />
        <Row term="transferTime" label="Transfer time" value={fixed(plan.transfer_time / 60, 1)} unit="min" />
        <Row term="deltaV" label="First burn" value={fixed(mag(plan.dv1), 3)} unit="m/s" />
        <Row term="deltaV" label="Arrival burn" value={fixed(mag(plan.dv2), 3)} unit="m/s" />
        <Row term="deltaV" label="Total" value={fixed(plan.total_dv, 3)} unit="m/s" />
        <Row label="Closest on the way" value={grouped(plan.min_range, 1)} unit="m" />
      </Rows>
      <Plot
        className="mt-2 h-44"
        title="Cost of each transfer time"
        unit="m/s"
        x="min"
        y="Δv"
        logY={Math.max(...plan.scan_dv.filter(Number.isFinite)) > 20 * Math.min(...plan.scan_dv.filter((v) => v > 0))}
        frame={() => ({
          lines: [
            { key: "all", label: "Every option", color: C.measured, width: 1.25, x: plan.scan_time.map((t) => t / 60), y: plan.scan_dv },
            { key: "ok", label: "Meets limits", color: C.truth, width: 2, x: ok, y: plan.scan_dv },
          ],
          marks: [{ x: plan.transfer_time / 60, y: plan.total_dv, color: "#f3f6fc", label: "Chosen" }],
        })}
        read="all"
        version={plan.start_time}
        legend={[{ label: "Meets limits", color: C.truth }, { label: "Does not", color: C.measured }]}
      />
      <p className="mt-1 text-sm text-ink-3">
        Two impulses from the estimated state to the hold point {config.guidance.hold_distance_m} m from the target. The flown Δv is higher because the control law also corrects noise and model error.
      </p>
    </Section>
  );
}

function Side() {
  useTick(mission);
  const config = mission.config;
  const run = useMission((s) => s.run);
  if (!config || !mission.history.rows) return null;
  const h = mission.history;
  const i = h.index(mission.t);
  const s = (["sx", "sy", "sz"] as const).map((k) => h.at(k, i));
  return (
    <>
      <Headline playback={mission} />
      <div className="border-t" />
      <ApproachSection config={config} />
      <PlanSection config={config} />
      <ConstraintSection h={h} i={i} violations={run?.metrics?.violation_count} />
      {Number.isFinite(s[0]) && (
        <Section title="Uncertainty of the position">
          <Rows>
            <Row term="nav3s" label="Radial, 3σ" mark={C.r} value={sig(3 * s[0])} unit="m" />
            <Row term="nav3s" label="Along-track, 3σ" mark={C.v} value={sig(3 * s[1])} unit="m" />
            <Row term="nav3s" label="Cross-track, 3σ" mark={C.h} value={sig(3 * s[2])} unit="m" />
          </Rows>
        </Section>
      )}
    </>
  );
}

/** Rows below the fold of the grid. */
const LOW = "h-[17rem] lg:h-[15rem]";

export function RendezvousPage() {
  const config = usePlayback(mission, (p) => p.config);
  const defs = useMemo(() => chartDefs(config), [config]);
  const [view, setView] = useState<"xy" | "yz" | "near">("xy");
  const box = useBox();
  const depth = useDepth();
  const free = config?.objective === "free_drift";
  return (
    <Workbench id="rendezvous" title="Relative motion" about={{
        ask: "Why does Tern fly in curves?",
        text: "Both spacecraft race around the Earth, but the pictures here move with Meridian. Seen from there, every orbit difference turns into a loop. Left and right is behind and ahead, up is away from the Earth.",
        lesson: "relative-motion",
      }} bar={
        <>
          <RunSelect />
          <Segmented
            label="Trajectory plot"
            value={view}
            onChange={setView}
            options={[{ value: "xy", label: "From the side" }, { value: "yz", label: "From above" }, { value: "near", label: "Near target" }]}
          />
          {depth.control}
        </>
      } right={{ title: "Prediction and planning", body: <Side /> }}>
      <RunGate>
        <Cells className="lg:grid-cols-3 lg:grid-rows-[minmax(17rem,1.25fr)_minmax(15rem,1fr)]">
          <div ref={box} className="relative h-[22rem] lg:col-span-3 lg:h-auto">
            <Viewport source={mission} mode="relative" className="h-full w-full">
              <ViewportTools container={box} modes={["relative", "plane", "both", "chaser"]} />
              <PartInfo />
            </Viewport>
          </div>
          <TrajectoryPlot className={`${CELL} ${depth.all ? "" : "lg:col-span-2"}`} plane={view === "yz" ? "yz" : "xy"} near={view === "near"} />
          <TimeChart def={free ? defs.separationLinear : defs.separation} playback={mission} className={CELL} />
          {depth.all && (
            <>
              <TimeChart def={defs.rangeRate} playback={mission} className={CELL} />
              <TimeChart def={defs.position} playback={mission} className={LOW} />
              <TimeChart def={defs.velocity} playback={mission} className={LOW} />
              <TimeChart def={defs.cwError} playback={mission} className={LOW} />
            </>
          )}
        </Cells>
      </RunGate>
    </Workbench>
  );
}
