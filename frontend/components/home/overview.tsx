"use client";
import { ArrowRight, BookOpen, ListChecks, Orbit, Pause, Play, Plus, Radar } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app-store";
import { PHASE_LABEL, PHASE } from "@/lib/columns";
import { ALGORITHM, distance, duration, fixed, grouped, met, OBJECTIVE, runState, sig, when } from "@/lib/format";
import { History } from "@/lib/history";
import { Playback, usePlayback, useTick } from "@/lib/playback";
import { useRecording } from "@/lib/recording";
import type { RunSummary } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { timeToGo } from "../mission/telemetry";
import { Viewport } from "../scene/viewport";
import { Button, cx, IconButton, Select, Status } from "../ui/basic";
import { Table } from "../ui/readout";

const hero = new Playback();
hero.loop = true;

const linkButton = "inline-flex h-8 items-center gap-1.5 rounded-sm border border-line-strong bg-surface px-3 text-ink hover:bg-surface-2";

/** With no stored run yet, one orbit of the first example is computed so that the picture is still real. */
function useExample(on: boolean) {
  const presets = useApi("presets", api.presets, 1e9);
  const first = presets.data?.[0];
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!on || !first) return;
    const ctl = new AbortController();
    api.preview(first.config, ctl.signal).then(
      ({ header, data }) => {
        const history = History.from(data);
        hero.load({ history, meta: header.meta, config: first.config, duration: history.end, complete: true });
        setName(first.config.name);
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) hero.play();
      },
      () => {},
    );
    return () => {
      ctl.abort();
      hero.pause();
    };
  }, [on, first]);
  return on ? name : null;
}

const Reading = ({ label, value, unit = "" }: { label: string; value: string; unit?: string }) => (
  <div className="min-w-0 bg-bg-2 px-4 py-2.5">
    <div className="truncate text-sm text-ink-3">{label}</div>
    <div className="num truncate text-md">
      {value} <span className="text-sm text-ink-3">{unit}</span>
    </div>
  </div>
);

function Readings({ plan }: { plan: { start_time: number; transfer_time: number } | null }) {
  useTick(hero);
  const h = hero.history;
  const i = h.index(hero.t);
  if (i < 0) return <div className="grid h-14 grid-cols-5 gap-px border-t">{[...Array(5)].map((_, k) => <div key={k} className="skeleton m-3" />)}</div>;
  const [sep, unit] = distance(h.at("range", i));
  const go = timeToGo(h, i, hero.t, hero.phase, plan);
  const speed = Math.hypot(h.at("vx", i), h.at("vy", i), h.at("vz", i));
  return (
    <div className="grid grid-cols-2 gap-px border-t bg-line sm:grid-cols-3 xl:grid-cols-6">
      <Reading label="Phase" value={PHASE_LABEL[hero.phase] && hero.phase !== PHASE.inactive ? PHASE_LABEL[hero.phase] : "Free drift"} />
      <Reading label="Altitude" value={grouped(h.at("talt", i) / 1000, 1)} unit="km" />
      <Reading label="Separation" value={sep} unit={unit} />
      <Reading label="Relative speed" value={fixed(speed, 3)} unit="m/s" />
      <Reading label={go?.label ?? "Time to rendezvous"} value={go ? met(go.value) : "Not closing"} />
      <Reading label="Mission time" value={met(hero.t)} />
    </div>
  );
}

function Hero({ runs }: { runs: RunSummary[] | undefined }) {
  const [picked, setPicked] = useState<string | null>(null);
  const done = (runs ?? []).filter((r) => r.t > 0);
  // The most telling recent run: one that docked, otherwise simply the newest.
  const id = picked ?? done.find((r) => r.outcome === "docked")?.id ?? done[0]?.id ?? null;
  const rec = useRecording(id, hero, (r) => {
    const close = r.run.metrics?.phases?.find((p) => p.phase === PHASE.alignment);
    return close ? close.start : 0;
  });
  const example = useExample(!!runs && !id);
  const playing = usePlayback(hero, (p) => p.playing);
  const has = usePlayback(hero, (p) => p.history.rows > 0);
  useEffect(() => {
    if (rec.data && !matchMedia("(prefers-reduced-motion: reduce)").matches) hero.play();
  }, [rec.data]);
  const run = rec.data?.run;
  return (
    <section aria-label="Mission replay" className="flex min-h-[24rem] flex-col border bg-bg-2 lg:min-h-[30rem]">
      <div className="relative min-h-0 flex-1">
        <Viewport source={hero} mode="both" layers={{ uncertainty: false, axes: false }} className="h-full w-full" />
        <div data-ui className="absolute top-3 left-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2">
          {done.length > 0 && (
            <Select
              label="Run shown here"
              className="w-72! max-w-full"
              value={id ?? undefined}
              options={done.slice(0, 12).map((r) => ({ value: r.id, label: r.name, hint: `${runState(r).label}, ${when(r.created)}` }))}
              onChange={setPicked}
            />
          )}
          {has && <IconButton icon={playing ? Pause : Play} label={playing ? "Pause replay" : "Play replay"} onClick={() => (playing ? hero.pause() : hero.play())} className="bg-bg-2/90" />}
        </div>
        <p className="absolute right-3 bottom-3 z-10 max-w-[65%] rounded-[2px] bg-bg/70 px-1.5 py-0.5 text-sm text-ink-2">
          {rec.error ? rec.error.message : run ? `Replay of a stored run: ${runState(run).label.toLowerCase()}, seed ${run.seed}` : example ? `Example, not a stored run: unpowered drift from the start of "${example}"` : "Loading"}
        </p>
      </div>
      <Readings plan={rec.data?.status.plan ?? null} />
    </section>
  );
}

function Panel({ title, link, children, className }: { title: string; link?: { href: string; label: string }; children: ReactNode; className?: string }) {
  return (
    <section className={cx("min-w-0 border bg-bg-2", className)}>
      <div className="flex h-9 items-center justify-between border-b px-4">
        <h2 className="text-base font-medium">{title}</h2>
        {link && (
          <Link href={link.href} className="text-link hover:underline">
            {link.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Health() {
  const health = useApp((s) => s.health);
  const online = useApp((s) => s.online);
  const checks = useApi("validation", api.validation, 6e5);
  return (
    <Panel title="Model and system" link={{ href: "/orbital", label: "Accuracy study" }}>
      <dl className="grid gap-1.5 px-4 py-3 *:flex *:justify-between *:gap-3">
        <div>
          <dt className="text-ink-3">Simulation engine</dt>
          <dd>{online === null ? "Checking" : <Status tone={online ? "ok" : "fail"}>{online ? "Running" : "Not reachable"}</Status>}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Model version</dt>
          <dd className="num">{health?.model_version ?? "–"}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Constants</dt>
          <dd className="num">{health?.constants_version ?? "–"}</dd>
        </div>
      </dl>
      <div className="border-t px-4 py-3">
        <div className="mb-1.5 flex items-baseline justify-between">
          <h3 className="text-ink-2">Checks run just now</h3>
          {checks.data && <Status tone={checks.data.ok ? "ok" : "fail"}>{checks.data.checks.filter((c) => c.ok).length} of {checks.data.checks.length} within limits</Status>}
        </div>
        {checks.error && <p className="text-[#ff9a9f]">{checks.error.message}</p>}
        <ul className="grid gap-1">
          {checks.data?.checks.map((c) => (
            <li key={c.name} className="flex items-baseline justify-between gap-3" title={`${c.what}. Limit ${sig(c.limit, 1)} ${c.unit}`}>
              <span className="truncate text-ink-3">{c.name}</span>
              <span className={cx("num shrink-0 text-sm", c.ok ? "text-ink-2" : "text-[#ff8a90]")}>
                {sig(c.value, 2)} {c.unit}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

const TONE: Record<string, string> = { run_finished: "bg-ink-2", run_deleted: "bg-ink-3", scenario_deleted: "bg-ink-3" };

export function OverviewPage() {
  const overview = useApi("overview", api.overview);
  const runs = useApi("runs", api.runs);
  const s = overview.data?.stats;
  const activity = overview.data?.activity ?? [];
  const list = runs.data ?? [];
  const failed = overview.error ?? runs.error;
  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto grid max-w-[100rem] gap-4 p-4 lg:p-5">
        <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div className="max-w-2xl">
            <h1 className="text-xl">Mission Overview</h1>
            <p className="mt-1 text-ink-2">
              Fly a chaser spacecraft to a target in orbit, from the first transfer burn to contact, and check every number behind it. An educational model, not flight software.
            </p>
          </div>
          <nav aria-label="Start" className="flex flex-wrap gap-2">
            <Link href="/scenarios" className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-primary px-3 font-medium text-ink hover:bg-primary-2">
              <Plus size={15} aria-hidden /> New mission
            </Link>
            <Link href="/mission" className={linkButton}>
              <Radar size={15} aria-hidden /> Open simulation
            </Link>
            <Link href="/orbital" className={linkButton}>
              <Orbit size={15} aria-hidden /> Explore orbital mechanics
            </Link>
            <Link href="/results" className={linkButton}>
              <ListChecks size={15} aria-hidden /> Previous results
            </Link>
            <Link href="/learn" className={linkButton}>
              <BookOpen size={15} aria-hidden /> Documentation
            </Link>
          </nav>
        </header>

        {failed && (
          <div role="alert" className="flex items-center justify-between gap-3 border border-fail/50 bg-bg-2 px-4 py-2.5">
            <span>The stored missions could not be read. {failed.message}</span>
            <Button size="sm" onClick={() => location.reload()}>
              Try again
            </Button>
          </div>
        )}

        <Hero runs={failed ? [] : runs.data} />

        <section aria-label="Totals from stored runs" className="grid grid-cols-2 gap-px border bg-line sm:grid-cols-3 xl:grid-cols-6">
          <Reading label="Simulations" value={s ? grouped(s.total_runs) : "–"} />
          <Reading label="Completed" value={s ? grouped(s.finished) : "–"} />
          <Reading label="Docked" value={s ? grouped(s.docked) : "–"} />
          <Reading label="Docking failed or aborted" value={s ? grouped(s.failed) : "–"} />
          <Reading label="Saved scenarios" value={s ? grouped(s.scenarios) : "–"} />
          <Reading label="Mean mission length" value={s?.mean_duration_s ? duration(s.mean_duration_s) : "–"} />
        </section>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Panel title="Recent missions" link={list.length ? { href: "/results", label: "All results" } : undefined}>
            {runs.data && !list.length ? (
              <div className="p-4">
                <p className="text-ink-2">No runs are stored yet. Launch an example from Mission Control or build a scenario, and the result appears here.</p>
                <Link href="/mission" className="mt-3 inline-flex items-center gap-1 text-link hover:underline">
                  Go to Mission Control <ArrowRight size={14} aria-hidden />
                </Link>
              </div>
            ) : (
              <Table
                className="px-4 py-1"
                caption="Recent missions"
                head={["Mission", "Outcome", "Objective", "Control law", "Length", "Started"]}
                align={["l", "l", "l", "l", "r", "r"]}
                rows={list.slice(0, 8).map((r) => [
                  <Link key="n" href={`/results/${r.id}`} className="hover:underline">
                    {r.name}
                  </Link>,
                  <Status key="o" tone={runState(r).tone}>{runState(r).label}</Status>,
                  OBJECTIVE[r.objective],
                  r.objective === "free_drift" ? "–" : ALGORITHM[r.algorithm],
                  duration(r.t),
                  when(r.created),
                ])}
              />
            )}
          </Panel>
          <div className="grid gap-4">
            <Health />
            <Panel title="Activity">
              {overview.data && !activity.length && <p className="p-4 text-ink-2">Runs, saved scenarios and exports are listed here.</p>}
              <ul className="py-1.5">
                {activity.slice(0, 10).map((a) => (
                  <li key={a.id} className="flex items-baseline gap-2.5 px-4 py-1">
                    <span aria-hidden className={cx("size-1.5 shrink-0 self-center rounded-[1px]", TONE[a.kind] ?? "bg-line-strong")} />
                    <span className="min-w-0 flex-1 truncate">{a.link ? <Link href={a.link} className="hover:underline">{a.text}</Link> : a.text}</span>
                    <span className="shrink-0 text-sm text-ink-3">{when(a.at)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
