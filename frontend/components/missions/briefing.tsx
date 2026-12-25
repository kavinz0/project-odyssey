"use client";
import { ArrowLeft, Rocket } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { fixed, runState, when } from "@/lib/format";
import { TERMS } from "@/lib/glossary";
import { LESSONS } from "@/lib/lessons";
import { GRADE, missionById, readValues, showValue, SOURCE, type Mission } from "@/lib/missions";
import { useProgress } from "@/lib/progress";
import { useApi } from "@/lib/use-api";
import { place, far } from "@/lib/words";
import type { Scenario } from "@/lib/types";
import { Viewport } from "../scene/viewport";
import { Button, Status } from "../ui/basic";
import { Explain, ExplainFrom } from "../ui/explain";
import { Rows, Row } from "../ui/readout";
import { Choices, usePlan } from "./plan";
import { ResearchTask } from "./research";
import { GradeDots, Rings } from "./rings";
import { stage, useStage } from "./stage";

/** The situation at launch, read from the scenario itself. */
function Situation({ c }: { c: Scenario }) {
  const [x, y, z] = c.relative.position_m;
  const v = Math.hypot(...c.relative.velocity_mps);
  const drift = c.objective === "free_drift";
  return (
    <Rows>
      <Row term="distance" label="Distance to Meridian" value={far(Math.hypot(x, y, z)).split(" ")[0]} unit={far(Math.hypot(x, y, z)).split(" ")[1]} />
      <Row term="relativeVelocity" label="Relative speed" value={fixed(v, 2)} unit="m/s" />
      <Row term="altitude" label="Altitude of Meridian" value={fixed(c.orbit.altitude_m / 1000, 0)} unit="km" />
      {!drift && <Row term="thrust" label="Largest thrust of Tern" value={fixed(c.chaser.max_thrust_n, 0)} unit="N" />}
      <Row term="missionTime" label="Time available" value={fixed(c.timing.duration_s / 60, 0)} unit="min" />
    </Rows>
  );
}

function Attempts({ m }: { m: Mission }) {
  const runs = useApi("runs", api.runs);
  const record = useProgress((s) => s.records[m.id]);
  const mine = (runs.data ?? []).filter((r) => r.source === SOURCE + m.id).slice(0, 8);
  if (!mine.length) return null;
  return (
    <section aria-label="Your flights">
      <h2 className="text-md font-medium">Your flights</h2>
      {record?.best && (
        <p className="mt-0.5 text-ink-2">
          Best so far: <span className="num text-ink">{record.best.shown}</span> {record.best.label.toLowerCase()}
        </p>
      )}
      <ul className="mt-2 border-t border-line-strong">
        {mine.map((r) => (
          <li key={r.id} className="flex items-baseline justify-between gap-3 border-b py-1.5">
            <Link href={`/flight?run=${r.id}`} className="min-w-0 truncate hover:underline">
              {r.name}
            </Link>
            <span className="flex shrink-0 items-baseline gap-3 text-sm text-ink-3">
              <Status tone={runState(r).tone}>{runState(r).label}</Status>
              {when(r.created)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Plan({ m }: { m: Mission }) {
  const router = useRouter();
  const { values, set, config, launch, error, retry } = usePlan(m);
  const [busy, setBusy] = useState(false);
  if (error)
    return (
      <div role="alert">
        <p className="font-medium">The simulation engine is not running</p>
        <p className="mt-1 text-ink-2">{error.message}</p>
        <Button className="mt-3" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  return (
    <>
      <section aria-label="Your decisions">
        <h2 className="mb-3 text-md font-medium">{m.choices.length === 1 ? "Your decision" : "Your decisions"}</h2>
        <Choices m={m} values={values} set={set} />
      </section>
      <div>
        <Button
          variant="primary"
          size="lg"
          icon={Rocket}
          className="w-full"
          disabled={!config || busy}
          onClick={async () => {
            setBusy(true);
            const id = await launch();
            if (id) router.push("/flight");
            else setBusy(false);
          }}
        >
          {busy ? "Starting the simulation" : "Launch"}
        </Button>
        {config && (
          <p className="mt-2 text-center text-sm text-ink-3">
            {m.choices.map((c) => `${c.label}: ${showValue(c, readValues(m, config)[c.id])}`).join(", ")}
          </p>
        )}
      </div>
    </>
  );
}

export function Briefing({ id }: { id: string }) {
  const m = missionById(id)!;
  const { config } = usePlan(m);
  const failed = useStage(config, false);
  const record = useProgress((s) => s.records[m.id]);
  const lesson = LESSONS.find((l) => l.slug === m.lesson);
  const research = m.id === "research-challenge";
  return (
    <div className="flex h-full flex-col overflow-auto lg:grid lg:grid-cols-[minmax(0,1fr)_26rem] lg:overflow-hidden xl:grid-cols-[minmax(0,1fr)_29rem]">
      <div className="flex min-h-0 flex-col lg:overflow-auto">
        <ExplainFrom.Provider value={stage}>
          <Viewport source={stage} mode={m.camera} layers={{ uncertainty: false, ...m.layers, predicted: false, reference: false }} className="h-[38%] min-h-64 w-full shrink-0 lg:h-[52%]">
            <p className="absolute right-3 bottom-3 z-10 max-w-[80%] rounded-sm bg-bg/75 px-2 py-1 text-sm text-ink-2">
              {failed ?? (config ? `At launch Tern is ${place(...config.relative.position_m)}` : "Loading the starting position")}
            </p>
          </Viewport>
        </ExplainFrom.Provider>
        <div className="mx-auto grid w-full max-w-[64rem] gap-8 px-5 py-6 lg:px-8">
          <header className="flex items-start justify-between gap-6">
            <div>
              <Link href="/" className="inline-flex items-center gap-1.5 text-link hover:underline">
                <ArrowLeft size={14} aria-hidden /> All missions
              </Link>
              <h1 className="mt-2 text-2xl">
                {m.name}
              </h1>
              <p className="mt-1 text-ink-3">
                Mission {m.number} of 6, {m.difficulty.toLowerCase()}, about {m.minutes} minutes
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5 pt-1">
              <Rings done={!!record?.passed} size={40} />
              {record?.passed && (
                <span className="flex items-center gap-2 text-sm text-ink-2">
                  {GRADE[record.grade]} <GradeDots grade={record.grade} />
                </span>
              )}
            </div>
          </header>
          <div className="grid gap-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="max-w-[62ch]">
              {m.story.map((s) => (
                <p key={s} className="mb-3 text-md text-ink-2">
                  {s}
                </p>
              ))}
              <div className="mt-5 border-l-2 border-chaser pl-4">
                <h2 className="font-medium">Your goal</h2>
                <p className="mt-0.5 text-md">{m.goal}</p>
              </div>
            </div>
            <div className="grid content-start gap-6">
              <section>
                <h2 className="text-md font-medium">You will learn</h2>
                <ul className="mt-1.5 grid list-disc gap-1 pl-4 text-ink-2 marker:text-ink-3">
                  {m.learn.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </section>
              <section>
                <h2 className="text-md font-medium">Good to know</h2>
                <ul className="mt-1.5 grid gap-1">
                  {m.terms.map((t) => (
                    <li key={t}>
                      <Explain term={t} className="text-ink-2">
                        {TERMS[t].name}
                      </Explain>
                    </li>
                  ))}
                  {lesson && (
                    <li>
                      <Link href={`/lab/learn/${lesson.slug}`} className="text-link hover:underline">
                        Lesson: {lesson.title}
                      </Link>
                    </li>
                  )}
                </ul>
              </section>
            </div>
          </div>
        </div>
      </div>
      <aside aria-label="Flight plan" className="pane grid content-start gap-7 border-t px-5 py-6 lg:overflow-auto lg:border-t-0 lg:border-l lg:px-6">
        {research ? <ResearchTask m={m} /> : <Plan m={m} />}
        {config && !research && (
          <section aria-label="Starting conditions">
            <h2 className="mb-1.5 text-md font-medium">At launch</h2>
            <ExplainFrom.Provider value={stage}>
              <Situation c={config} />
            </ExplainFrom.Provider>
          </section>
        )}
        {!research && <Attempts m={m} />}
      </aside>
    </div>
  );
}
