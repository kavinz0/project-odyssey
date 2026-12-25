"use client";
import { useMemo } from "react";
import { portView } from "@/lib/analysis";
import { Sample, sampleAt } from "@/lib/astro/sample";
import { PHASE, PHASE_LABEL } from "@/lib/columns";
import { distance, fixed, met, runState, sig } from "@/lib/format";
import type { History } from "@/lib/history";
import { mission, useMission } from "@/lib/mission";
import { usePlayback, useTick } from "@/lib/playback";
import type { Scenario } from "@/lib/types";
import { C } from "../charts/defs";
import { Plot } from "../charts/plot";
import { LiveControls } from "../mission/config-pane";
import { EventLog } from "../mission/event-log";
import { DockingSection, timeToGo } from "../mission/telemetry";
import { PartInfo, ViewportTools } from "../mission/viewport-tools";
import { Viewport } from "../scene/viewport";
import { cx, Empty, Section, Status } from "../ui/basic";
import { Primary, Row, Rows } from "../ui/readout";
import { CELL, Cells, RunGate, RunSelect, useBox, Workbench } from "./workbench";

const TAN = (deg: number) => Math.tan((deg * Math.PI) / 180);
const corridor = (c: Scenario, gap: number) => c.constraints.corridor_radius_m + Math.max(0, gap) * TAN(c.constraints.corridor_half_angle_deg);
const speedLimit = (c: Scenario, gap: number) => c.constraints.speed_limit_base_mps + c.constraints.speed_limit_slope * Math.max(0, gap);

const scaleFor = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= v)!;
};

/** Cross-hair plot. Coordinates are what the docking camera of the chaser sees: right and up. */
function Reticle({ title, unit, tolerance, corridorRadius, at, trail, roll }: { title: string; unit: string; tolerance: number; corridorRadius?: number; at: [number, number]; trail: [number, number][]; roll?: number }) {
  const size = Math.hypot(...at);
  const R = scaleFor(Math.max(tolerance * 1.25, size * 1.05, 1e-3));
  const k = 78 / R;
  const inside = size <= tolerance;
  return (
    <figure className="min-w-0 flex-1">
      <figcaption className="flex items-baseline justify-between px-1 text-sm">
        <span className="text-ink-2">{title}</span>
        <span className="num">
          {sig(size)} <span className="text-ink-3">{unit}</span>
        </span>
      </figcaption>
      <svg viewBox="-92 -92 184 184" role="img" aria-label={`${title} ${sig(size)} ${unit}, tolerance ${tolerance} ${unit}`} className="block w-full">
        <circle r="78" fill="none" stroke="#26384f" />
        <circle r="39" fill="none" stroke="#18263a" />
        <path d="M-84 0H84M0-84V84" stroke="#26384f" />
        {corridorRadius !== undefined && corridorRadius < R && <circle r={corridorRadius * k} fill="none" stroke="#ffb84a" strokeDasharray="5 4" />}
        <circle r={Math.max(2.5, tolerance * k)} fill={inside ? "rgb(77 187 132 / 0.16)" : "none"} stroke={inside ? "#4dbb84" : "#aab8cb"} strokeWidth="1.25" />
        {roll !== undefined && (
          <g transform={`rotate(${roll.toFixed(2)})`}>
            <path d="M0-78L-5-88H5Z" fill="#c9803a" />
          </g>
        )}
        {trail.length > 1 && <polyline points={trail.map(([x, y]) => `${(x * k).toFixed(1)},${(-y * k).toFixed(1)}`).join(" ")} fill="none" stroke="#248bff" strokeOpacity="0.55" strokeWidth="1.5" />}
        <g transform={`translate(${(at[0] * k).toFixed(2)} ${(-at[1] * k).toFixed(2)})`} stroke="#f3f6fc" strokeWidth="1.75" fill="none">
          <path d="M-9 0H-3M3 0H9M0-9V-3M0 3V9" />
        </g>
        <text x="80" y="88" textAnchor="end" className="num" fontSize="10" fill="#8093ac">
          {R} {unit}
        </text>
      </svg>
    </figure>
  );
}

const S = new Sample();
/** Offset and pointing in the camera's right and up directions, which are -z and +y of the target port. */
function alignment(h: History, t: number, c: Scenario) {
  sampleAt(h, t, S);
  if (!S.valid || !S.hasChaser) return null;
  const v = portView(S.rel, S.qChaser, S.qTarget, c.chaser.port_offset_m, c.target.port_offset_m);
  return { ...v, offset: [v.z, -v.y] as [number, number], pointing: [-v.az, v.ay] as [number, number] };
}

function Reticles({ className }: { className?: string }) {
  useTick(mission);
  const c = mission.config;
  if (!c) return null;
  const h = mission.history;
  const now = alignment(h, mission.t, c);
  if (!now) return null;
  const trail = Array.from({ length: 31 }, (_, i) => mission.t - 60 + i * 2)
    .filter((t) => t >= h.start)
    .flatMap((t) => alignment(h, t, c) ?? []);
  return (
    <div className={cx("flex gap-2", className)}>
      <Reticle title="Port offset" unit="m" tolerance={c.docking.lateral_tolerance_m} corridorRadius={corridor(c, now.gap)} at={now.offset} trail={trail.map((p) => p.offset)} />
      <Reticle title="Pointing" unit="deg" tolerance={c.docking.orientation_tolerance_deg} at={now.pointing} trail={trail.map((p) => p.pointing)} roll={now.roll} />
    </div>
  );
}

const STEPS = [PHASE.rendezvous, PHASE.approach, PHASE.alignment, PHASE.validation, PHASE.completed] as const;

function Steps() {
  const version = usePlayback(mission, (p) => p.history.version + p.history.epoch * 1e6);
  const phase = usePlayback(mission, (p) => p.phase);
  const starts = useMemo(() => {
    void version;
    const m = new Map<number, number>();
    const col = mission.history.col("phase");
    for (let i = 0; i < col.length; i++) if (!m.has(col[i])) m.set(col[i], mission.history.at("t", i));
    return m;
  }, [version]);
  const now = usePlayback(mission, (p) => p.t);
  const ended = phase === PHASE.failed || phase === PHASE.aborted;
  const list: number[] = ended ? [...STEPS.filter((s) => s !== PHASE.completed && starts.has(s)), phase] : [...STEPS];
  return (
    <Section title="Phase">
      <ol>
        {list.map((s) => {
          const at = starts.get(s);
          const on = s === phase;
          const past = at !== undefined && at <= now && !on;
          return (
            <li key={s} aria-current={on ? "step" : undefined} className="flex h-6 items-center gap-2">
              <Status tone={on ? (s === PHASE.failed ? "fail" : s === PHASE.aborted ? "limit" : s === PHASE.completed ? "ok" : "chaser") : past ? "ok" : "neutral"}>
                <span className="sr-only">{on ? "Current" : past ? "Done" : "Not reached"}</span>
              </Status>
              <span className={cx("flex-1", on ? "text-ink" : "text-ink-3")}>{PHASE_LABEL[s]}</span>
              <span className="num text-ink-3">{at !== undefined && at <= now ? met(at) : "–"}</span>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}

function Side() {
  useTick(mission);
  const run = useMission((s) => s.run);
  const status = useMission((s) => s.status);
  const c = mission.config;
  if (!c || !run || !mission.history.rows || c.objective !== "dock") return null;
  const h = mission.history;
  const i = h.index(mission.t);
  const [gap, unit] = distance(h.at("gap", i));
  const go = timeToGo(h, i, mission.t, mission.phase, status?.plan ?? null);
  const g = h.at("gap", i);
  const near = mission.phase >= PHASE.approach && mission.phase <= PHASE.validation;
  const over = h.at("c_closing_speed", i) > 1;
  return (
    <>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-b px-3 py-2.5">
        <Primary term="gap" label="Port to port" value={gap} unit={unit} />
        <Primary term="closing" label="Closing speed" value={fixed(h.at("closing", i), 3)} unit="m/s" tone={near && over ? "limit" : undefined} />
        <Primary label={go?.label ?? "Mission time"} value={met(go?.value ?? mission.t)} unit="" />
        <Primary term="speedLimit" label="Speed limit here" value={near ? fixed(speedLimit(c, g), 3) : "–"} unit={near ? "m/s" : ""} />
      </div>
      <div className="hidden border-b p-2 lg:block">
        <Reticles />
        <p className="mt-1 px-1 text-sm text-ink-3">The target port as the chaser sees it, with the last minute of motion. Inner circle: tolerance at contact. Mark on the rim: roll.</p>
      </div>
      {status?.done && mission.atEnd && (
        <Section title="Result" aside={<Status tone={runState(run).tone}>{runState(run).label}</Status>}>
          <ul className="grid gap-1 text-ink-2">
            {status.outcome_reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-sm text-ink-3">Decided by the engine at contact, from the true state and the tolerances of this scenario.</p>
        </Section>
      )}
      <Steps />
      <DockingSection h={h} i={i} config={c} />
      <LiveControls />
      <Section title="Geometry" defaultOpen={false}>
        <Rows>
          <Row term="holdPoint" label="Hold point" value={fixed(c.guidance.hold_distance_m, 0)} unit="m" />
          <Row label="Alignment stop" value={fixed(c.guidance.alignment_distance_m, 1)} unit="m" />
          <Row term="corridor" label="Corridor half-angle" value={fixed(c.constraints.corridor_half_angle_deg, 1)} unit="deg" />
          <Row term="corridor" label="Corridor radius here" value={fixed(corridor(c, g), 2)} unit="m" />
          <Row label="Target port from centre" value={fixed(c.target.port_offset_m, 2)} unit="m" />
          <Row label="Chaser port from centre" value={fixed(c.chaser.port_offset_m, 2)} unit="m" />
        </Rows>
      </Section>
    </>
  );
}

/** A value over port-to-port distance during the final approach, against the limit that depends on that distance. */
function Profile({ kind, className }: { kind: "speed" | "offset"; className?: string }) {
  const c = usePlayback(mission, (p) => p.config);
  const version = usePlayback(mission, (p) => p.history.version + p.history.epoch * 1e6);
  const data = useMemo(() => {
    void version;
    const h = mission.history;
    const phase = h.col("phase");
    const gap = h.col("gap");
    const y = h.col(kind === "speed" ? "closing" : "lateral");
    let from = phase.findIndex((p) => p >= PHASE.approach && p <= PHASE.validation);
    if (from < 0) from = phase.length;
    return { x: gap.subarray(from), y: y.subarray(from), t: h.col("t").subarray(from), from };
  }, [version, kind]);
  if (!c) return null;
  const far = c.guidance.hold_distance_m * 1.05;
  const tol = kind === "speed" ? c.docking.max_closing_speed_mps : c.docking.lateral_tolerance_m;
  const limit = kind === "speed" ? speedLimit : corridor;
  return (
    <Plot
      className={className}
      title={kind === "speed" ? "Closing speed on approach" : "Lateral offset on approach"}
      unit={kind === "speed" ? "m/s" : "m"}
      x="gap, m"
      y={kind === "speed" ? "closing speed" : "offset"}
      playback={mission}
      read="v"
      version={version}
      fit={() => {
        // The corridor is far wider than the flown offset; keep the flown values readable.
        let top = kind === "speed" ? limit(c, far) : tol * 4;
        for (const v of data.y) if (Number.isFinite(v)) top = Math.max(top, v);
        return [-far * 0.02, far, kind === "speed" ? Math.min(0, ...Array.from(data.y).filter(Number.isFinite)) * 1.05 : 0, top * 1.08];
      }}
      frame={() => {
        const i = mission.history.index(mission.t) - data.from;
        return {
          shapes: [
            { points: [[0, limit(c, 0)], [far, limit(c, far)]], color: "#ffb84a", dash: true },
            { points: [[0, 0], [0, tol]], color: "#4dbb84" },
          ],
          lines: [
            { key: "v", label: "Flown", color: C.truth, alpha: 0.3, x: data.x, y: data.y, t: data.t },
            { key: "now", label: "Flown", color: C.truth, width: 2, x: data.x, y: data.y, end: Math.max(0, i + 1) },
          ],
          marks: i >= 0 && i < data.x.length ? [{ x: data.x[i], y: data.y[i], color: C.truth }] : [],
        };
      }}
      empty={data.x.length ? null : "The final approach has not started yet."}
      legend={[
        { label: "Flown", color: C.truth },
        { label: kind === "speed" ? "Speed limit" : "Corridor", color: "#ffb84a", dash: true },
        { label: "Allowed at contact", color: "#4dbb84" },
      ]}
    />
  );
}

export function DockingPage() {
  const box = useBox();
  const objective = usePlayback(mission, (p) => p.config?.objective ?? null);
  const rows = usePlayback(mission, (p) => p.history.rows > 0);
  const other = rows && objective !== "dock";
  return (
    <Workbench id="docking" title="Docking" about={{
        ask: "What has to be right at the moment of contact?",
        text: "Five values at once: speed, sideways offset, sideways speed, pointing and roll. The two charts show how speed and offset shrink while the gap between the ports closes from right to left.",
        lesson: "docking",
      }} bar={<RunSelect />} right={other ? undefined : { title: "Docking status", body: <Side /> }} timeline={!other}>
      <RunGate>
        {other ? (
          <Empty title="This run does not dock" action={<RunSelect />}>
            Its objective ends before the final approach. Choose a run with the docking objective, or fly the docking mission.
          </Empty>
        ) : (
          <Cells className="lg:grid-cols-3 lg:grid-rows-[minmax(20rem,2.4fr)_minmax(11rem,1fr)]">
            <div ref={box} className="relative h-[24rem] lg:col-span-3 lg:h-auto">
              <Viewport source={mission} mode="docking" className="h-full w-full">
                <ViewportTools container={box} modes={["docking", "dockcam", "both", "target", "chaser"]} />
                <PartInfo />
              </Viewport>
            </div>
            <div className="flex justify-center p-3 lg:hidden">
              <Reticles className="w-full max-w-md" />
            </div>
            <Profile kind="speed" className={CELL} />
            <Profile kind="offset" className={CELL} />
            <EventLog playback={mission} className={CELL} />
          </Cells>
        )}
      </RunGate>
    </Workbench>
  );
}
