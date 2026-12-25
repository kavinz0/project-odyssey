"use client";
import { Play, Square } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type Experiment } from "@/lib/api";
import { ALGORITHM, fixed, sig, when } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { usePlayback, useTick } from "@/lib/playback";
import type { Algorithm, Scenario } from "@/lib/types";
import { refresh, useApi } from "@/lib/use-api";
import { C, chartDefs } from "../charts/defs";
import { Plot } from "../charts/plot";
import { TimeChart, type ChartDef } from "../charts/time-chart";
import { GuidanceForm } from "../mission/config-forms";
import { GuidanceSection } from "../mission/telemetry";
import { Button, cx, Empty, Section, Segmented, Select, Status } from "../ui/basic";
import { NumberField } from "../ui/fields";
import { Row, Rows, Table } from "../ui/readout";
import { DraftPane } from "./draft-pane";
import { TrajectoryPlot } from "./rendezvous";
import { CELL, Cells, RunGate, RunSelect, Workbench } from "./workbench";

const LAWS = Object.keys(ALGORITHM) as Algorithm[];

function LawNotes({ law }: { law: Algorithm }) {
  const model = useApi("model", api.model, 1e9);
  const g = model.data?.guidance[law];
  if (!g) return <div className="skeleton m-3 h-24" />;
  return (
    <div className="grid gap-2 text-ink-2">
      <p>{g.summary}</p>
      <p>
        <span className="text-ink">Assumes: </span>
        {g.assumptions}
      </p>
      <p>
        <span className="text-ink">Limits: </span>
        {g.limits}
      </p>
    </div>
  );
}

const components: ChartDef = {
  key: "command", title: "Thrust acceleration, by axis", unit: "m/s²", minSpan: 0.001, empty: "No thrust in this run.",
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

function ThisMission() {
  const config = usePlayback(mission, (p) => p.config);
  const defs = useMemo(() => chartDefs(config), [config]);
  return (
    <RunGate need="guided">
      <Cells className="lg:grid-cols-2 lg:grid-rows-[minmax(14rem,1.4fr)_minmax(10rem,1fr)_minmax(10rem,1fr)]">
        <TrajectoryPlot className={CELL} />
        <TrajectoryPlot className={CELL} near />
        <TimeChart def={defs.tracking} playback={mission} className={CELL} />
        <TimeChart def={components} playback={mission} className={CELL} />
        <TimeChart def={defs.deltaV} playback={mission} className={CELL} />
        <TimeChart def={defs.closing} playback={mission} className={CELL} />
      </Cells>
    </RunGate>
  );
}

const METRICS: { key: string; label: string; unit: string; note?: string }[] = [
  { key: "rms_tracking_error_m", label: "Tracking error, RMS", unit: "m" },
  { key: "settling_time_s", label: "Settling time", unit: "s", note: "Until the error stays below 1 m" },
  { key: "delta_v_mps", label: "Total Δv", unit: "m/s" },
  { key: "final_lateral_offset_m", label: "Lateral offset at the end", unit: "m" },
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
          {metric.label} <span className="font-normal text-ink-3">{metric.unit}</span>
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

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex h-6 cursor-pointer items-center gap-2 text-ink-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-3.5 accent-(--color-primary)" />
      {label}
    </label>
  );
}

function CompareForm({ onStart, busy }: { onStart: (e: Experiment) => void; busy: boolean }) {
  const presets = useApi("presets", api.presets, 1e9);
  const saved = useApi("scenarios", api.scenarios);
  const [source, setSource] = useState("preset:guidance-comparison");
  const [laws, setLaws] = useState<Algorithm[]>(LAWS);
  const [noise, setNoise] = useState<number[]>([1, 3]);
  const [seeds, setSeeds] = useState(5);
  const [starting, setStarting] = useState(false);
  const list = [
    ...(presets.data ?? []).map((p) => ({ value: `preset:${p.id}`, label: p.config.name, hint: "Example", config: p.config })),
    ...(saved.data ?? []).map((s) => ({ value: `scenario:${s.id}`, label: s.name, hint: "Saved", config: s.config })),
  ].filter((o) => o.config.objective !== "free_drift");
  const config: Scenario | undefined = list.find((o) => o.value === source)?.config;
  const flip = <T,>(l: T[], v: T, on: boolean) => (on ? [...l, v] : l.filter((x) => x !== v));
  const total = laws.length * noise.length * seeds;
  return (
    <>
      <Section title="New comparison">
        <div className="grid gap-2.5">
          <Select label="Scenario to compare on" value={config ? source : undefined} placeholder="Choose a scenario" options={list} onChange={setSource} />
          <fieldset>
            <legend className="text-ink-3">Control laws</legend>
            {LAWS.map((a) => (
              <Check key={a} label={ALGORITHM[a]} checked={laws.includes(a)} onChange={(v) => setLaws((l) => LAWS.filter((x) => flip(l, a, v).includes(x)))} />
            ))}
          </fieldset>
          <fieldset>
            <legend className="text-ink-3">Sensor noise</legend>
            {[1, 2, 3, 5].map((k) => (
              <Check key={k} label={`${k}× nominal`} checked={noise.includes(k)} onChange={(v) => setNoise((l) => flip(l, k, v).sort((a, b) => a - b))} />
            ))}
          </fieldset>
          <NumberField label="Seeds per case" integer min={1} max={20} step={1} value={seeds} onChange={setSeeds} hint="Every law gets the same seeds, so the noise is the same for all" />
          <Button
            variant="primary"
            icon={Play}
            disabled={!config || !total || busy || starting}
            onClick={async () => {
              if (!config) return;
              setStarting(true);
              try {
                onStart(await api.createExperiment({ name: config.name, config, algorithms: laws, seeds, noise_scales: noise }));
                refresh("experiments", "overview");
              } catch (e) {
                toast.error("The comparison could not start", { description: (e as Error).message });
              }
              setStarting(false);
            }}
          >
            {total ? `Run ${total} simulations` : "Choose a law and a noise level"}
          </Button>
        </div>
      </Section>
      <Section title="How it is measured">
        <p className="text-ink-3">
          Each case is a full simulation of the scenario. Only the control law, seed and noise level change; gains are the ones in the scenario. Results describe this model and these gains, not the laws in general.
        </p>
      </Section>
    </>
  );
}

/** Runs the cases that are still open, one after the other. */
function useExperiment(id: string | null) {
  const [e, setE] = useState<Experiment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    api.experiment(id).then(
      (x) => live && (setE(x), setError(null)),
      (x) => live && (setE(null), setError((x as Error).message)),
    );
    return () => {
      live = false;
      ctl.current?.abort();
    };
  }, [id]);
  const run = async (from: Experiment) => {
    ctl.current?.abort();
    const mine = (ctl.current = new AbortController());
    setRunning(true);
    setE(from);
    try {
      for (let i = 0; i < from.plan.length; i++) {
        if (from.completed.includes(i)) continue;
        await api.runCase(from.id, i, mine.signal);
        if (mine.signal.aborted) return;
        const next = await api.experiment(from.id);
        if (mine.signal.aborted) return;
        setE(next);
      }
    } catch (x) {
      if (!mine.signal.aborted) setError((x as Error).message);
    } finally {
      if (ctl.current === mine) setRunning(false);
    }
  };
  return { e: e?.id === id ? e : null, error, running, run, stop: () => (ctl.current?.abort(), setRunning(false)) };
}

function Results({ e, running, onResume, onStop }: { e: Experiment; running: boolean; onResume: () => void; onStop: () => void }) {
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
            {running ? (
              <Button size="sm" icon={Square} onClick={onStop}>
                Stop
              </Button>
            ) : (
              <Button size="sm" icon={Play} onClick={onResume}>
                Continue
              </Button>
            )}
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

function CompareLaws({ id, x }: { id: string | null; x: ReturnType<typeof useExperiment> }) {
  if (!id)
    return (
      <Empty title="Compare control laws">
        Choose a scenario, the laws and the noise levels on the left. Every combination is simulated with several seeds, and the results are stored.
      </Empty>
    );
  if (x.error) return <Empty title="The comparison stopped">{x.error}</Empty>;
  if (!x.e) return <div className="skeleton m-3 h-64" />;
  const e = x.e;
  return <Results e={e} running={x.running} onResume={() => void x.run(e)} onStop={x.stop} />;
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

type Tab = "mission" | "compare" | "laws";

export function GuidancePage() {
  const router = useRouter();
  const id = useSearchParams().get("experiment");
  const [tab, setTab] = useState<Tab>(id ? "compare" : "mission");
  const x = useExperiment(id);
  const past = useApi("experiments", api.experiments);
  const show = (e: string) => router.replace(`/analysis/guidance?experiment=${e}`, { scroll: false });
  return (
    <Workbench
      id={tab === "mission" ? "guidance" : "guidance-other"}
      key={tab}
      title="Guidance Systems"
      timeline={tab === "mission"}
      bar={
        <>
          <Segmented<Tab> label="Section" value={tab} onChange={setTab} options={[{ value: "mission", label: "This mission" }, { value: "compare", label: "Compare laws" }, { value: "laws", label: "About the laws" }]} />
          {tab === "mission" && <RunSelect />}
          {tab === "compare" && !!past.data?.length && (
            <Select
              label="Stored comparison"
              className="w-64! max-w-full"
              placeholder="Stored comparisons"
              value={id ?? undefined}
              options={past.data.map((e) => ({ value: e.id, label: e.name, hint: `${e.cases} simulations, ${when(e.created)}` }))}
              onChange={show}
            />
          )}
        </>
      }
      left={
        tab === "mission"
          ? { title: "Guidance settings", body: <DraftPane title="Guidance settings" sections={[{ title: "Settings of the next run", body: (f) => <GuidanceForm {...f} /> }]} /> }
          : tab === "compare"
            ? {
                title: "Comparison settings",
                body: (
                  <CompareForm
                    busy={x.running}
                    onStart={(e) => {
                      show(e.id);
                      void x.run(e);
                    }}
                  />
                ),
              }
            : undefined
      }
      right={tab === "mission" ? { title: "Control law state", body: <Side /> } : undefined}
    >
      {tab === "mission" ? <ThisMission /> : tab === "compare" ? <CompareLaws id={id} x={x} /> : <Laws />}
    </Workbench>
  );
}
