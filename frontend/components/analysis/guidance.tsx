"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ALGORITHM, fixed, sig } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { usePlayback, useTick } from "@/lib/playback";
import { C, chartDefs } from "../charts/defs";
import { TimeChart, type ChartDef } from "../charts/time-chart";
import { LAWS } from "../lab/experiment-results";
import { LawNotes } from "../lab/law-notes";
import { GuidanceForm } from "../mission/config-forms";
import { GuidanceSection } from "../mission/telemetry";
import { cx, Section, Segmented } from "../ui/basic";
import { Row, Rows } from "../ui/readout";
import { DraftPane } from "./draft-pane";
import { TrajectoryPlot } from "./rendezvous";
import { CELL, Cells, RunGate, RunSelect, useDepth, Workbench } from "./workbench";

const components: ChartDef = {
  key: "command", title: "Thrust acceleration, by axis", term: "thrust",
  read: "Each burn shows up as a peak. The direction tells which way Tern pushes.", unit: "m/s²", minSpan: 0.001, empty: "No thrust in this run.",
  series: [
    { key: "ax", label: "Radial", color: C.r, get: (h) => h.col("ax") },
    { key: "ay", label: "Along-track", color: C.v, get: (h) => h.col("ay") },
    { key: "az", label: "Cross-track", color: C.h, get: (h) => h.col("az") },
  ],
};

function Side() {
  useTick(mission);
  const run = useMission((s) => s.run);
  const status = useMission((s) => s.status);
  const c = mission.config;
  if (!c || !mission.history.rows || c.objective === "free_drift") return null;
  const h = mission.history;
  const law = status?.algorithm ?? c.guidance.algorithm;
  const m = run?.metrics;
  return (
    <>
      <GuidanceSection h={h} i={h.index(mission.t)} config={c} algorithm={ALGORITHM[law]} />
      {m && (
        <Section title="Whole run">
          <Rows>
            <Row term="trackingError" label="Tracking error, RMS" value={sig(m.rms_tracking_error_m)} unit="m" />
            <Row term="trackingError" label="Largest tracking error" value={sig(m.max_tracking_error_m)} unit="m" />
            <Row term="settlingTime" label="Settling time" value={m.settling_time_s === null || m.settling_time_s === undefined ? "–" : fixed(m.settling_time_s, 0)} unit="s" title="Until the tracking error stays below 1 m" />
            <Row term="deltaV" label="Total Δv" value={fixed(m.delta_v_mps, 3)} unit="m/s" />
            <Row term="propellant" label="Propellant" value={fixed(m.propellant_kg, 3)} unit="kg" />
            <Row label="Compute time per step" value={fixed(m.guidance_mean_us, 0)} unit="µs" title="Mean time spent in the control law, on the computer that runs the engine" />
          </Rows>
        </Section>
      )}
      <Section title={ALGORITHM[law]}>
        <LawNotes law={law} />
      </Section>
    </>
  );
}

function ThisMission({ all }: { all: boolean }) {
  const config = usePlayback(mission, (p) => p.config);
  const defs = useMemo(() => chartDefs(config), [config]);
  return (
    <RunGate need="guided">
      <Cells className={all ? "lg:grid-cols-2 lg:grid-rows-[minmax(17rem,1.4fr)_minmax(14rem,1fr)_minmax(14rem,1fr)]" : "lg:grid-cols-2 lg:grid-rows-[minmax(17rem,1.3fr)_minmax(14rem,1fr)]"}>
        <TrajectoryPlot className={CELL} />
        {all && <TrajectoryPlot className={CELL} near />}
        <TimeChart def={defs.tracking} playback={mission} className={CELL} />
        <TimeChart def={components} playback={mission} className={CELL} />
        <TimeChart def={defs.deltaV} playback={mission} className={CELL} />
        {all && <TimeChart def={defs.closing} playback={mission} className={CELL} />}
      </Cells>
    </RunGate>
  );
}

function Laws() {
  return (
    <div className="grid gap-px bg-line md:grid-cols-2 xl:grid-cols-3">
      {LAWS.map((a) => (
        <section key={a} className={cx("bg-bg-2 p-4")}>
          <h2 className="mb-2 text-md">{ALGORITHM[a]}</h2>
          <LawNotes law={a} />
        </section>
      ))}
      <section className="bg-bg-2 p-4 text-ink-2">
        <h2 className="mb-2 text-md text-ink">What they share</h2>
        <p>
          All five follow the same reference path from the same state estimate, and their thrust passes through the same limits and actuator errors. A result can therefore be traced to the law.
        </p>
      </section>
    </div>
  );
}

type Tab = "mission" | "laws";

export function GuidancePage() {
  const [tab, setTab] = useState<Tab>("mission");
  const depth = useDepth();
  return (
    <Workbench
      id={tab === "mission" ? "guidance" : "guidance-other"}
      key={tab}
      title="Guidance"
      about={{
        ask: "How does Tern decide when to fire its engines?",
        text: "A control law compares where Tern is with where it should be and turns the difference into thrust. The best laws keep the error small without wasting propellant.",
        lesson: "guidance",
      }}
      timeline={tab === "mission"}
      bar={
        <>
          <Segmented<Tab> label="Section" value={tab} onChange={setTab} options={[{ value: "mission", label: "This flight" }, { value: "laws", label: "About the laws" }]} />
          {tab === "mission" && <RunSelect />}
          {tab === "mission" && depth.control}
          <Link href="/lab/experiments" className="text-link hover:underline">
            Compare the laws in an experiment
          </Link>
        </>
      }
      left={tab === "mission" ? { title: "Guidance settings", body: <DraftPane title="Guidance settings" sections={[{ title: "Settings of the next run", body: (f) => <GuidanceForm {...f} /> }]} /> } : undefined}
      right={tab === "mission" ? { title: "Control law state", body: <Side /> } : undefined}
    >
      {tab === "mission" ? <ThisMission all={depth.all} /> : <Laws />}
    </Workbench>
  );
}
