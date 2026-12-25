"use client";
import { ArrowRight, Clock } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { runState, when } from "@/lib/format";
import { useMedia } from "@/lib/hooks";
import { useKept } from "@/lib/kept";
import { configure, GRADE, initialValues, MISSIONS, missionOfSource, type Mission } from "@/lib/missions";
import { MILESTONES, recommended, useProgress } from "@/lib/progress";
import { useScene } from "@/lib/scene-store";
import { DEFAULT_LAYERS } from "@/lib/scene-store";
import { useEngineering } from "@/lib/settings";
import { useApi } from "@/lib/use-api";
import { SystemPanels } from "../home/overview";
import { Viewport } from "../scene/viewport";
import { Button, cx, LinkButton, Status } from "../ui/basic";
import { ExplainFrom } from "../ui/explain";
import { GradeDots, Rings } from "./rings";
import { stage, useStage } from "./stage";

function Track({ picked, onPick, wide }: { picked: Mission; onPick: (m: Mission) => void; wide: boolean }) {
  const records = useProgress((s) => s.records);
  const next = recommended(records);
  return (
    <ol>
      {MISSIONS.map((m, i) => {
        const r = records[m.id];
        const on = wide && m.id === picked.id;
        return (
          <li key={m.id} className="relative">
            {/* The track between two missions, lit once the first of them is passed. */}
            {i < MISSIONS.length - 1 && <span aria-hidden className={cx("absolute top-[3.4rem] -bottom-4 left-[3.05rem] w-px", r?.passed ? "bg-target/60" : "bg-line-strong")} />}
            <Link
              href={`/missions/${m.id}`}
              aria-current={on ? "true" : undefined}
              onClick={(e) => {
                if (!wide || e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                onPick(m);
              }}
              className={cx("relative grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-3.5 px-5 py-3 transition-colors duration-100", on ? "bg-surface-2" : "hover:bg-surface")}
            >
              {on && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-chaser" />}
              <Rings done={!!r?.passed} size={28} />
              <span className="min-w-0">
                <span className="flex items-baseline justify-between gap-3">
                  <span className={cx("truncate text-md font-medium", on || r?.passed || m === next ? "text-ink" : "text-ink-2")}>
                    {m.number}. {m.name}
                  </span>
                  {r?.passed ? (
                    <span className="flex shrink-0 items-center gap-2 text-sm text-ink-2">
                      {GRADE[r.grade]} <GradeDots grade={r.grade} />
                    </span>
                  ) : m === next ? (
                    <span className="shrink-0 text-sm text-chaser-ink">{records[m.id] ? "Try again" : "Up next"}</span>
                  ) : null}
                </span>
                <span className="flex items-baseline justify-between gap-3 text-ink-3">
                  <span className="truncate">{m.concept}</span>
                  <span className="shrink-0 text-sm">{m.difficulty}</span>
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

function Stage({ m }: { m: Mission }) {
  const presets = useApi("presets", api.presets, 1e9);
  const config = presets.data ? configure(m, presets.data, initialValues(m)) : null;
  const error = useStage(config, true);
  const record = useProgress((s) => s.records[m.id]);
  useEffect(() => {
    const s = useScene.getState();
    s.setLayers({ ...DEFAULT_LAYERS, uncertainty: false, ...m.layers });
    s.setMode(m.camera);
  }, [m]);
  return (
    <section aria-label={m.name} className="flex min-h-0 flex-col">
      <ExplainFrom.Provider value={stage}>
        <Viewport source={stage} mode={m.camera} layers={{ uncertainty: false, ...m.layers }} className="min-h-72 w-full flex-1">
          <p className="absolute top-3 right-3 z-10 max-w-[70%] rounded-sm bg-bg/75 px-2 py-1 text-sm text-ink-2">
            {error || presets.error ? "The simulation engine is not reachable, so there is no picture." : "Where the mission starts, drifting without engines"}
          </p>
        </Viewport>
      </ExplainFrom.Provider>
      <div className="grid gap-x-10 gap-y-4 border-t bg-bg-2 px-6 py-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto]">
        <div>
          <h2 className="text-xl">{m.name}</h2>
          <p className="mt-1.5 max-w-[60ch] text-md text-ink-2">{m.tagline}</p>
          <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-ink-3">
            <span>{m.difficulty}</span>
            <span className="inline-flex items-center gap-1.5">
              <Clock size={14} aria-hidden /> About {m.minutes} minutes
            </span>
            {record?.best && (
              <span>
                Your best: <span className="num text-ink-2">{record.best.shown}</span>
              </span>
            )}
          </p>
        </div>
        <div>
          <h3 className="text-sm font-medium text-ink-2">You will learn</h3>
          <ul className="mt-1 grid gap-1 text-ink-2">
            {m.learn.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
        <LinkButton variant="primary" size="lg" href={`/missions/${m.id}`} icon={ArrowRight} className="self-center">
          {record?.passed ? "Fly it again" : record ? "Try again" : "Prepare this mission"}
        </LinkButton>
      </div>
    </section>
  );
}

function Achievements() {
  const { records, milestones } = useProgress();
  const kept = useKept();
  const passed = MISSIONS.filter((m) => records[m.id]?.passed);
  const bests = MISSIONS.filter((m) => records[m.id]?.best);
  return (
    <section aria-label="Your progress" className="grid grid-cols-1 gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div>
        <h2 className="text-lg">Your progress</h2>
        <p className="mt-1 text-ink-2">
          {passed.length === 0 ? "No mission passed yet." : passed.length === MISSIONS.length ? "All six missions passed." : `${passed.length} of ${MISSIONS.length} missions passed.`} It is stored in this browser only.{kept.note && ` ${kept.note} Your progress stays.`}
        </p>
        {bests.length > 0 && (
          <dl className="mt-3 border-t border-line-strong">
            {bests.map((m) => (
              <div key={m.id} className="flex items-baseline justify-between gap-3 border-b py-1.5">
                <dt className="min-w-0 truncate text-ink-2">
                  {m.name}, {records[m.id]!.best!.label.toLowerCase()}
                </dt>
                <dd>
                  {kept.deleted(records[m.id]!.best!.at) ? (
                    <span className="num">{records[m.id]!.best!.shown}</span>
                  ) : (
                    <Link href={`/flight?run=${records[m.id]!.best!.run}`} className="num hover:underline" title="Open this flight">
                      {records[m.id]!.best!.shown}
                    </Link>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div>
        <h3 className="font-medium">Milestones</h3>
        <ul className="mt-2 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
          {MILESTONES.map((x) => {
            const at = milestones[x.id];
            return (
              <li key={x.id} className="flex items-baseline gap-3 border-t py-2">
                <span aria-hidden className={cx("size-2 shrink-0 translate-y-[-1px] rounded-full", at ? "bg-target" : "border border-ink-3")} />
                <span className="min-w-0 flex-1">
                  <span className={at ? "text-ink" : "text-ink-2"}>{x.title}</span>
                  <span className="block text-sm text-ink-3">{x.text}</span>
                </span>
                <span className="shrink-0 text-sm text-ink-3">{at ? when(at) : "Open"}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function RecentFlights() {
  const runs = useApi("runs", api.runs);
  const list = (runs.data ?? []).slice(0, 6);
  if (runs.error)
    return (
      <div role="alert" className="flex items-center justify-between gap-3 rounded-sm border border-fail/50 bg-bg-2 px-4 py-2.5">
        <span>The stored flights could not be read. {runs.error.message}</span>
        <Button size="sm" onClick={runs.retry}>
          Try again
        </Button>
      </div>
    );
  if (!list.length) return null;
  return (
    <section aria-label="Recent flights">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg">Recent flights</h2>
        <Link href="/lab/results" className="text-link hover:underline">
          All results
        </Link>
      </div>
      <ul className="mt-2 grid gap-x-10 lg:grid-cols-2">
        {list.map((r) => (
          <li key={r.id} className="flex items-baseline justify-between gap-4 border-t py-2">
            <Link href={missionOfSource(r.source) ? `/flight?run=${r.id}` : `/lab/results/${r.id}`} className="min-w-0 truncate hover:underline">
              {r.name}
            </Link>
            <span className="flex shrink-0 items-baseline gap-4">
              <Status tone={runState(r).tone} className="text-ink-2">
                {runState(r).label}
              </Status>
              <span className="w-24 text-right text-sm text-ink-3">{when(r.created)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MissionHome() {
  const wide = useMedia("(min-width: 1100px)");
  const engineering = useEngineering();
  const records = useProgress((s) => s.records);
  const [id, setId] = useState<string | null>(null);
  const m = MISSIONS.find((x) => x.id === id) ?? recommended(records) ?? MISSIONS[MISSIONS.length - 1];
  if (wide === null) return null;
  return (
    <div className="h-full overflow-auto">
      <div className="lg:grid lg:h-[calc(100%-3.5rem)] lg:min-h-[38rem] lg:grid-cols-[25rem_minmax(0,1fr)] xl:grid-cols-[27rem_minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col overflow-auto border-b lg:border-r lg:border-b-0">
          <header className="px-5 pt-6 pb-4">
            <h1 className="text-xl">Six missions to a docking</h1>
            <p className="mt-1.5 text-ink-2">
              Learn how two spacecraft meet in orbit. Each mission adds one idea, and a real physics simulation decides how it ends.
            </p>
          </header>
          <Track picked={m} onPick={(x) => setId(x.id)} wide={wide} />
        </div>
        {wide && <Stage m={m} />}
      </div>
      <div className="mx-auto grid w-full max-w-[90rem] grid-cols-1 gap-10 px-5 py-8 lg:px-8">
        <Achievements />
        <RecentFlights />
        {engineering ? (
          <SystemPanels />
        ) : (
          <details className="group">
            <summary className="text-link hover:underline">Simulation engine, totals and activity</summary>
            <div className="mt-4">
              <SystemPanels />
            </div>
          </details>
        )}
        <p className="border-t pt-4 text-sm text-ink-3">
          An educational model with fictional spacecraft. It is not flight software and must not be used for real spacecraft.{" "}
          <Link href="/lab/model" className="text-link hover:underline">
            What the model includes and leaves out
          </Link>
        </p>
      </div>
    </div>
  );
}
