"use client";
import { useState } from "react";
import { CONSTRAINTS, PHASE, phaseLabel } from "@/lib/columns";
import { elements } from "@/lib/astro/orbit";
import { LIMIT_TERM, type TermKey } from "@/lib/glossary";
import { ALGORITHM, distance, duration, fixed, grouped, met, sig } from "@/lib/format";
import { trackingError, estimationError, velocityEstimationError, type History } from "@/lib/history";
import { useMission } from "@/lib/mission";
import { useTick, type Playback } from "@/lib/playback";
import { useSettings } from "@/lib/settings";
import { PaneHeader, Section, Segmented, Status } from "../ui/basic";
import { Explain } from "../ui/explain";
import { LimitBar, Primary, Row, Rows } from "../ui/readout";
import type { Scenario } from "@/lib/types";

const DEG = 180 / Math.PI;

/** Codes written by the filter, see estimation/kalman.py. */
export const MEAS: Record<number, string> = { 0: "None at this step", 1: "Accepted", 2: "Rejected by gate", 3: "Missed" };

/** Time until contact at the present closing speed, or until the planned arrival. Null when neither applies. */
export function timeToGo(h: History, i: number, t: number, phase: number, plan: { start_time: number; transfer_time: number } | null): { label: string; value: number } | null {
  if (phase === PHASE.rendezvous && plan && plan.start_time + plan.transfer_time > t)
    return { label: "To hold point", value: plan.start_time + plan.transfer_time - t };
  const gap = h.at("gap", i);
  const closing = h.at("closing", i);
  if (phase >= PHASE.approach && phase <= PHASE.validation && closing > 0.01 && gap > 0) return { label: "To contact, now", value: gap / closing };
  return null;
}

/** Headline values shared by several pages. */
export function Headline({ playback }: { playback: Playback }) {
  useTick(playback);
  const unit = useSettings((s) => s.distanceUnit);
  const status = useMission((s) => s.status);
  const h = playback.history;
  const i = h.index(playback.t);
  const phase = playback.phase;
  const [r, u] = distance(h.at("range", i), unit);
  const go = timeToGo(h, i, playback.t, phase, status?.plan ?? null);
  return (
    <div role="group" aria-label="Main readings" className="grid grid-cols-2 gap-x-3 gap-y-2 px-3 py-2.5">
      <Primary term="distance" label="Separation" value={r} unit={u} />
      <Primary term="rangeRate" label="Range rate" value={fixed(h.at("rrate", i), 3)} unit="m/s" />
      <Primary label={go?.label ?? "Phase time"} value={go ? met(go.value) : met(playback.t)} unit="" />
      <Primary term="deltaV" label="Δv used" value={fixed(h.at("dv", i), 3)} unit="m/s" />
    </div>
  );
}

function CraftState({ h, i, frame }: { h: History; i: number; frame: "lvlh" | "eci" }) {
  const [craft, setCraft] = useState<"target" | "chaser">("chaser");
  const angle = useSettings((s) => s.angleUnit);
  const hasChaser = Number.isFinite(h.at("crx", i));
  const who = hasChaser ? craft : "target";
  const p = who === "target" ? (["trx", "try", "trz"] as const) : (["crx", "cry", "crz"] as const);
  const v = who === "target" ? (["tvx", "tvy", "tvz"] as const) : (["cvx", "cvy", "cvz"] as const);
  const r = p.map((k) => h.at(k, i));
  const w = v.map((k) => h.at(k, i));
  const e = Number.isFinite(r[0]) ? elements(r, w) : null;
  const ang = (x: number | null | undefined) => (x === null || x === undefined ? "–" : angle === "deg" ? fixed(x * DEG, 3) : fixed(x, 5));
  const lv = frame === "lvlh" && who === "chaser";
  return (
    <Section title="Spacecraft state">
      <Segmented
        label="Spacecraft"
        className="mb-2 flex"
        value={who}
        onChange={setCraft}
        options={[{ value: "chaser", label: "Chaser" }, { value: "target", label: "Target" }]}
      />
      <Rows>
        <Row term="altitude" label="Altitude" value={grouped(h.at(who === "target" ? "talt" : "calt", i) / 1000, 3)} unit="km" />
        <Row term="orbitalSpeed" label="Speed" value={fixed(Math.hypot(w[0], w[1], w[2]), 2)} unit="m/s" />
        {(lv ? ["Radial", "Along-track", "Cross-track"] : ["Position X", "Position Y", "Position Z"]).map((l, k) => (
          <Row key={l} term={lv ? (["radial", "alongTrack", "crossTrack"] as const)[k] : "eci"} label={l} value={lv ? grouped(h.at((["x", "y", "z"] as const)[k], i), 2) : grouped(r[k] / 1000, 3)} unit={lv ? "m" : "km"} title={lv ? "LVLH, relative to the target" : "ECI"} />
        ))}
        {["Velocity X", "Velocity Y", "Velocity Z"].map((l, k) => (
          <Row key={l} term={lv ? "relativeVelocity" : "eci"} label={lv ? ["Radial rate", "Along-track rate", "Cross-track rate"][k] : l} value={lv ? fixed(h.at((["vx", "vy", "vz"] as const)[k], i), 4) : fixed(w[k], 2)} unit="m/s" />
        ))}
      </Rows>
      {e && (
        <>
          <h4 className="mt-2 mb-0.5 text-sm text-ink-3">Osculating elements</h4>
          <Rows>
            <Row term="semiMajorAxis" label="Semi-major axis" value={grouped(e.a / 1000, 3)} unit="km" />
            <Row term="eccentricity" label="Eccentricity" value={fixed(e.e, 6)} />
            <Row term="inclination" label="Inclination" value={ang(e.i)} unit={angle} />
            <Row term="node" label="Ascending node" value={ang(e.raan)} unit={angle} />
            <Row term="perigee" label="Arg. of perigee" value={ang(e.argp)} unit={angle} />
            <Row term="trueAnomaly" label="True anomaly" value={ang(e.nu)} unit={angle} />
            <Row term="period" label="Period" value={fixed((e.period ?? NaN) / 60, 2)} unit="min" />
          </Rows>
        </>
      )}
    </Section>
  );
}

export function RelativeSection({ h, i }: { h: History; i: number }) {
  return (
    <Section title="Relative navigation">
      <Rows>
        <Row term="radial" label="Radial" mark="#c9803a" value={grouped(h.at("x", i), 3)} unit="m" />
        <Row term="alongTrack" label="Along-track" mark="#3e8fe0" value={grouped(h.at("y", i), 3)} unit="m" />
        <Row term="crossTrack" label="Cross-track" mark="#b7689c" value={grouped(h.at("z", i), 3)} unit="m" />
        <Row term="relativeVelocity" label="Radial rate" mark="#c9803a" value={fixed(h.at("vx", i), 4)} unit="m/s" />
        <Row term="relativeVelocity" label="Along-track rate" mark="#3e8fe0" value={fixed(h.at("vy", i), 4)} unit="m/s" />
        <Row term="relativeVelocity" label="Cross-track rate" mark="#b7689c" value={fixed(h.at("vz", i), 4)} unit="m/s" />
      </Rows>
    </Section>
  );
}

export function EstimationSection({ h, i, config }: { h: History; i: number; config: Scenario }) {
  const ms = h.at("mstat", i);
  const late = h.at("nav3s", i);
  const err = estimationError(h)[i];
  return (
    <Section title="Estimation">
      <Rows>
        <Row term="filter" label="Filter" value={config.navigation.estimator === "raw" ? "Raw" : config.navigation.sensor === "range_bearing" ? "Extended Kalman" : "Kalman"} />
        <Row term="estimationError" label="Position error" value={sig(err)} unit="m" title="Estimate minus true state. Known only in simulation." />
        <Row term="velocityEstimationError" label="Velocity error" value={sig(velocityEstimationError(h)[i])} unit="m/s" />
        <Row term="nav3s" label="3σ, largest axis" value={sig(late)} unit="m" tone={err > late * 1.8 ? "limit" : undefined} />
        <Row term="nees" label="NEES, 6 states" value={fixed(h.at("nees", i), 2)} title="Expected mean 6 for a consistent filter" />
        <Row term="measurement" label="Last reading" value={Number.isFinite(ms) ? (MEAS[ms] ?? "–") : "–"} />
      </Rows>
    </Section>
  );
}

export function GuidanceSection({ h, i, config, algorithm }: { h: History; i: number; config: Scenario; algorithm: string }) {
  const a = Math.hypot(h.at("ax", i), h.at("ay", i), h.at("az", i));
  const m = h.at("mass", i);
  const max = config.chaser.max_thrust_n / m;
  return (
    <Section title="Guidance">
      <Rows>
        <Row term="controlLaw" label="Control law" value={algorithm} />
        <Row term="trackingError" label="Tracking error" value={sig(trackingError(h)[i])} unit="m" />
        <Row term="thrust" label="Thrust" value={fixed(a * m, 1)} unit="N" />
        <Row term="thrust" label="Share of largest thrust" value={fixed((a / max) * 100, 1)} unit="%" />
        <Row term="deltaV" label="Δv used" value={fixed(h.at("dv", i), 3)} unit="m/s" />
        <Row term="propellant" label="Propellant used" value={fixed(config.chaser.mass_kg - m, 2)} unit="kg" />
      </Rows>
    </Section>
  );
}

export function ConstraintSection({ h, i, violations }: { h: History; i: number; violations?: number }) {
  const worst = Math.max(...CONSTRAINTS.map((c) => h.at(c.key, i)).filter(Number.isFinite), 0);
  return (
    <Section
      title="Constraints"
      aside={
        <Status tone={worst > 1 ? "fail" : worst > 0.8 ? "limit" : "ok"} className="text-sm text-ink-2">
          {worst > 1 ? "Limit exceeded" : worst > 0.8 ? "Near a limit" : "Inside limits"}
        </Status>
      }
    >
      <div>
        {CONSTRAINTS.map((c) => (
          <LimitBar key={c.key} term={LIMIT_TERM[c.key]} label={c.label} share={h.at(c.key, i)} />
        ))}
      </div>
      <p className="mt-1 text-sm text-ink-3">
        Share of each scenario limit in use.{violations ? ` ${violations} violation${violations > 1 ? "s" : ""} so far.` : ""}
      </p>
    </Section>
  );
}

export interface DockCheck {
  label: string;
  term: TermKey;
  value: string;
  limit: string;
  unit: string;
  ok: boolean | null;
}
/** The tolerances the engine applies at contact, evaluated on the true state now. */
export function dockChecks(h: History, i: number, c: Scenario): DockCheck[] {
  const d = c.docking;
  const v = (k: Parameters<History["at"]>[0]) => h.at(k, i);
  const row = (label: string, term: TermKey, x: number, lim: number, unit: string, digits: number): DockCheck => ({
    label, term, value: fixed(x, digits), limit: `≤ ${lim}`, unit, ok: Number.isFinite(x) ? x <= lim : null,
  });
  const closing = v("closing");
  return [
    row("Lateral offset", "lateralOffset", v("lateral"), d.lateral_tolerance_m, "m", 3),
    {
      label: "Closing speed", term: "contactSpeed", value: fixed(closing, 3), limit: `${d.min_closing_speed_mps}–${d.max_closing_speed_mps}`, unit: "m/s",
      ok: Number.isFinite(closing) ? closing >= d.min_closing_speed_mps && closing <= d.max_closing_speed_mps : null,
    },
    row("Lateral speed", "lateralSpeed", v("latspeed"), d.max_lateral_speed_mps, "m/s", 4),
    row("Orientation error", "orientation", v("orient"), d.orientation_tolerance_deg, "deg", 2),
    row("Roll error", "roll", Math.abs(v("roll")), d.roll_tolerance_deg, "deg", 2),
    row("Angular rate", "angularRate", v("angrate"), d.max_angular_rate_dps, "deg/s", 3),
    row("Navigation 3σ", "nav3s", v("nav3s"), d.max_navigation_3sigma_m, "m", 3),
  ];
}

export function DockingSection({ h, i, config, defaultOpen = true }: { h: History; i: number; config: Scenario; defaultOpen?: boolean }) {
  const [gap, unit] = distance(h.at("gap", i));
  // Far from the port these values are not meant to be inside the tolerances yet.
  const near = h.at("phase", i) >= PHASE.approach;
  return (
    <Section title="Docking" defaultOpen={defaultOpen}>
      <Rows>
        <Row term="gap" label="Port-to-port distance" value={gap} unit={unit} />
      </Rows>
      <ul className="mt-1">
        {dockChecks(h, i, config).map((d) => (
          <li key={d.label} className="flex h-6 items-center gap-2">
            <Status tone={d.ok === null || (!d.ok && !near) ? "neutral" : d.ok ? "ok" : "limit"}>
              <span className="sr-only">{d.ok ? "Inside" : "Outside"}</span>
            </Status>
            <span className="min-w-0 flex-1 truncate text-ink-3">
              <Explain term={d.term}>{d.label}</Explain>
            </span>
            <span className="num text-ink">{d.value}</span>
            <span className="num w-26 text-right text-sm whitespace-nowrap text-ink-3">
              {d.limit} {d.unit}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-sm text-ink-3">Tolerances apply at contact. The engine alone decides the result.</p>
    </Section>
  );
}

/** All telemetry of a run. Every number is read from the recorded state at the playhead. */
export function Telemetry({ playback }: { playback: Playback }) {
  useTick(playback);
  const status = useMission((s) => s.status);
  const frame = useSettings((s) => s.frame);
  const set = useSettings((s) => s.set);
  const h = playback.history;
  const i = h.index(playback.t);
  const c = playback.config;
  if (!c || i < 0)
    return (
      <div className="pane flex h-full flex-col">
        <PaneHeader title="Telemetry" />
        <p className="p-3 text-ink-3">Launch or open a mission to see its state here.</p>
      </div>
    );
  const guided = c.objective !== "free_drift";
  const violations = playback.events.filter((e) => e.kind === "constraint" && e.severity === "warning" && e.t <= playback.t).length;
  const phase = playback.phase;
  return (
    <div className="pane flex h-full flex-col">
      <PaneHeader title="Telemetry">
        <Segmented label="Coordinate frame" value={frame} onChange={(v) => set({ frame: v })} options={[{ value: "lvlh", label: "LVLH" }, { value: "eci", label: "ECI" }]} className="mr-1" />
      </PaneHeader>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="border-b">
          <div className="flex items-center justify-between px-3 pt-2.5">
            <Status tone={phase === 8 ? "fail" : phase === 7 ? "limit" : phase === 6 ? "ok" : "chaser"}>{phaseLabel(phase, !guided)}</Status>
            <span className="text-sm text-ink-3">{status?.plan && phase === PHASE.rendezvous ? `Arc of ${duration(status.plan.transfer_time)}` : ""}</span>
          </div>
          <Headline playback={playback} />
        </div>
        <RelativeSection h={h} i={i} />
        {c.objective === "dock" && <DockingSection h={h} i={i} config={c} />}
        <ConstraintSection h={h} i={i} violations={violations} />
        {guided && <GuidanceSection h={h} i={i} config={c} algorithm={ALGORITHM[status?.algorithm ?? c.guidance.algorithm]} />}
        {guided && <EstimationSection h={h} i={i} config={c} />}
        <CraftState h={h} i={i} frame={frame} />
      </div>
    </div>
  );
}
