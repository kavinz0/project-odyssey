"use client";
import { ArrowLeft, ChevronDown, FileText, Radar } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { chartDefs, type ChartKey } from "../charts/defs";
import { TimeChart } from "../charts/time-chart";
import { EventLog } from "../mission/event-log";
import { RangeStrip } from "../mission/range-strip";
import { DockingSection } from "../mission/telemetry";
import { ViewportTools } from "../mission/viewport-tools";
import { useBox } from "../analysis/workbench";
import { Viewport } from "../scene/viewport";
import { Button, Empty, Menu, Status } from "../ui/basic";
import { Player } from "../ui/player";
import { Row, Rows, Table } from "../ui/readout";
import { ALGORITHM, dateTime, duration, met, OBJECTIVE, runState } from "@/lib/format";
import { Playback } from "@/lib/playback";
import { useRecording, type Recording } from "@/lib/recording";
import { flatten, METRIC_GROUPS, settingName } from "@/lib/results";
import type { Objective } from "@/lib/types";
import { exportCsv, exportJson, useRunActions } from "./actions";

const replay = new Playback();

const CHARTS: Record<Objective, ChartKey[]> = {
  free_drift: ["separation", "position", "velocity", "cwError"],
  station_keeping: ["separation", "position", "estimation", "tracking", "acceleration", "deltaV"],
  rendezvous: ["separation", "speed", "estimation", "tracking", "acceleration", "deltaV"],
  dock: ["separation", "closing", "lateral", "orientation", "estimation", "tracking", "constraints", "deltaV", "gap"],
};

export function Block({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="min-w-0 border bg-bg-2">
      <div className="flex min-h-9 items-center justify-between gap-3 border-b px-4 py-1.5">
        <h2 className="text-base font-medium">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Summary({ rec }: { rec: Recording }) {
  const r = rec.run;
  const st = runState(r);
  const laws = [...new Set(rec.commands.filter((c) => c.kind === "guidance").map((c) => ALGORITHM[(c.params as { algorithm?: keyof typeof ALGORITHM }).algorithm ?? r.algorithm]))];
  return (
    <aside className="flex min-h-0 flex-col overflow-auto border-t lg:border-t-0 lg:border-l">
      <div className="border-b px-4 py-3">
        <Status tone={st.tone} className="text-md font-medium">
          {st.label}
        </Status>
        {r.outcome_reasons.map((x) => (
          <p key={x} className="mt-1 text-ink-2">
            {x}
          </p>
        ))}
        {!r.outcome && <p className="mt-1 text-ink-2">Computed up to {met(r.t)} of {met(r.duration_s)}. Figures follow when the run ends.</p>}
      </div>
      <div className="px-4 py-2.5">
        <Rows>
          <Row label="Scenario" value={<span className="font-sans">{r.scenario_name}</span>} />
          <Row label="Objective" value={<span className="font-sans">{OBJECTIVE[r.objective]}</span>} />
          {r.objective !== "free_drift" && <Row term="controlLaw" label="Control law" value={<span className="font-sans">{[ALGORITHM[r.config.guidance.algorithm], ...laws].join(", then ")}</span>} />}
          <Row term="missionTime" label="Mission length" value={duration(r.t)} />
          <Row term="seed" label="Seed" value={r.seed} />
          <Row label="Operator commands" value={rec.commands.length} />
          <Row label="Model version" value={r.model_version} />
          <Row label="Constants" value={r.meta.constants_version} />
          <Row label="Started" value={dateTime(r.created)} />
          <Row label="Computing time" value={r.compute_s.toFixed(1)} unit="s" />
        </Rows>
      </div>
      <p className="mt-auto border-t px-4 py-2.5 text-sm text-ink-3">Simulated with simplified models. The limits are assumptions of the scenario, not requirements of a real vehicle.</p>
    </aside>
  );
}

function Figures({ rec }: { rec: Recording }) {
  const metrics = rec.run.metrics;
  if (!metrics) return null;
  const groups = METRIC_GROUPS.map((g) => ({ ...g, items: g.items.filter((d) => typeof metrics[d.key] === "number") })).filter((g) => g.items.length);
  const broken = Object.entries(metrics.constraint_violations ?? {});
  return (
    <Block title="Figures">
      <div className="columns-1 gap-8 px-4 py-3 md:columns-2 xl:columns-3">
        {groups.map((g) => (
          <div key={g.title} className="mb-4 break-inside-avoid">
            <h3 className="mb-1 text-ink-2">{g.title}</h3>
            <Rows>
              {g.items.map((d) => (
                <Row key={d.key} label={d.key === "mean_nis" ? `${d.label}, ${rec.run.config.navigation.sensor === "relative_state" ? 6 : 3} expected` : d.label} value={d.show(metrics[d.key] as number)} unit={d.unit} />
              ))}
            </Rows>
          </div>
        ))}
        <div className="mb-4 break-inside-avoid">
          <h3 className="mb-1 text-ink-2">Constraints</h3>
          {broken.length ? (
            <Rows>
              {broken.map(([k, n]) => (
                <Row key={k} label={k} value={n} unit={n === 1 ? "time" : "times"} tone="limit" />
              ))}
            </Rows>
          ) : (
            <p className="text-ink-3">No limit was exceeded.</p>
          )}
        </div>
      </div>
    </Block>
  );
}

function Configuration({ rec }: { rec: Recording }) {
  const groups = useMemo(
    () =>
      Object.entries(rec.run.config)
        .filter(([k, v]) => v && typeof v === "object" && k !== "description")
        .map(([k, v]) => ({ key: k, rows: Object.entries(flatten(v)) })),
    [rec],
  );
  const top = Object.entries(rec.run.config).filter(([k, v]) => typeof v !== "object" && !["name", "description"].includes(k));
  return (
    <Block title="Configuration" aside={<span className="text-sm text-ink-3">SI units, exactly as the engine used them</span>}>
      <div className="columns-1 gap-8 px-4 py-3 md:columns-2 xl:columns-3">
        {[{ key: "scenario", rows: top.map(([k, v]) => [k, String(v)] as [string, string]) }, ...groups].map((g) => (
          <div key={g.key} className="mb-4 break-inside-avoid">
            <h3 className="mb-1 text-ink-2">{settingName(g.key)}</h3>
            <dl>
              {g.rows.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 py-0.5">
                  <dt className="num text-sm break-all text-ink-3">{k}</dt>
                  <dd className="num text-right text-sm">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </Block>
  );
}

export function ResultPage({ id }: { id: string }) {
  const router = useRouter();
  const box = useBox();
  const { data: rec, error } = useRecording(id, replay);
  const act = useRunActions(() => router.push("/lab/results"));
  const [allConfig, setAllConfig] = useState(false);
  const defs = useMemo(() => chartDefs(rec?.run.config ?? null), [rec]);
  if (error)
    return (
      <Empty title="This result could not be opened" action={<Button onClick={() => router.push("/lab/results")}>All results</Button>}>
        {error.message}
      </Empty>
    );
  const r = rec?.run;
  const phases = r?.metrics?.phases ?? [];
  const h = rec?.history;
  return (
    <div className="h-full overflow-auto">
      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-bg-2 px-4 py-2">
        <Link href="/lab/results" aria-label="All results" title="All results" className="inline-flex size-7 items-center justify-center rounded-sm text-ink-3 hover:bg-surface-2 hover:text-ink">
          <ArrowLeft size={15} aria-hidden />
        </Link>
        <h1 className="mr-auto truncate text-lg">{r?.name ?? "Mission result"}</h1>
        {r && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => act.openInMission(r)}>
              <Radar size={14} aria-hidden /> Open in Mission Control
            </Button>
            <Button size="sm" onClick={() => router.push(`/lab/reports?run=${id}`)}>
              <FileText size={14} aria-hidden /> Write report
            </Button>
            <Menu
              align="end"
              label="More actions"
              trigger={
                <Button size="sm">
                  More <ChevronDown size={13} aria-hidden />
                </Button>
              }
              items={[
                { label: "Export CSV", onSelect: () => void exportCsv(r) },
                { label: "Export configuration", onSelect: () => void exportJson(r) },
                { label: "Rename", onSelect: () => act.askRename(r) },
                { label: "Delete", danger: true, onSelect: () => act.askDelete([r]) },
              ]}
            />
          </div>
        )}
      </header>
      <div className="mx-auto grid max-w-[110rem] gap-4 p-4">
        <section aria-label="Replay" className="grid min-w-0 border bg-bg-2 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="flex min-w-0 flex-col">
            <div ref={box} className="relative h-[20rem] lg:h-[27rem]">
              <Viewport source={replay} mode="both" className="h-full w-full">
                <ViewportTools container={box} />
              </Viewport>
            </div>
            <RangeStrip playback={replay} />
            <Player playback={replay} />
          </div>
          {rec ? <Summary rec={rec} /> : <div className="grid content-start gap-2 p-4">{[...Array(8)].map((_, i) => <div key={i} className="skeleton h-5" />)}</div>}
        </section>
        {rec && h && h.rows > 1 && (
          <>
            <Figures rec={rec} />
            <section aria-label="Charts" className="grid gap-px border bg-line md:grid-cols-2 xl:grid-cols-3 *:bg-bg-2">
              {CHARTS[rec.run.objective].map((k) => (
                <TimeChart key={k} def={defs[k]} playback={replay} wheel={false} className="h-64" />
              ))}
            </section>
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <div className="grid gap-4">
                {phases.length > 0 && (
                  <Block title="Phases">
                    <Table
                      className="px-4 py-1"
                      caption="Mission phases"
                      head={["Phase", "From", "To", "Length"]}
                      align={["l", "r", "r", "r"]}
                      rows={phases.map((p) => [
                        <button key="p" type="button" className="hover:underline" onClick={() => replay.seek(p.start)}>
                          {p.label}
                        </button>,
                        met(p.start), met(p.end), duration(p.end - p.start),
                      ])}
                    />
                  </Block>
                )}
                {rec.run.objective === "dock" && (
                  <section className="border bg-bg-2">
                    <DockingSection h={h} i={h.rows - 1} config={rec.run.config} />
                    <p className="border-t px-3 py-2 text-sm text-ink-3">State at the last recorded step, {met(h.end)}.</p>
                  </section>
                )}
              </div>
              <Block title="Events">
                <EventLog playback={replay} all className="h-80" />
              </Block>
            </div>
            {allConfig ? <Configuration rec={rec} /> : (
              <div>
                <Button onClick={() => setAllConfig(true)}>Show the full configuration</Button>
              </div>
            )}
          </>
        )}
      </div>
      {act.dialogs}
    </div>
  );
}
