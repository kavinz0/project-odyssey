"use client";
import { ArrowRight, FlaskConical, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { grouped, OBJECTIVE, runState, when } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { LinkButton, Status } from "../ui/basic";
import { planQuery, type Plan } from "./experiments";

/** Questions that one experiment can answer. Each opens the form with a plan that fits. */
const QUESTIONS: { ask: string; how: string; plan: Plan }[] = [
  { ask: "Which control law needs the least propellant?", how: "All five laws, normal noise, 5 seeds", plan: { laws: ["proportional", "pid", "lqr", "cw_targeting", "mpc"], noise: [1], seeds: 5 } },
  { ask: "How much sensor noise can a docking take?", how: "One law, four noise levels, 5 seeds", plan: { laws: ["lqr"], noise: [1, 2, 3, 5], seeds: 5 } },
  { ask: "How much of one result is luck?", how: "One law, normal noise, 20 seeds", plan: { laws: ["cw_targeting"], noise: [1], seeds: 20 } },
];

function List({ title, all, link, empty, items, error }: { title: string; all?: string; link: string; empty: string; error?: string; items?: { key: string; href: string; name: string; note: ReactNode; at: string }[] }) {
  return (
    <section aria-label={title} className="min-w-0">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-md font-medium">{title}</h2>
        {all && !!items?.length && (
          <Link href={link} className="text-link hover:underline">
            {all}
          </Link>
        )}
      </div>
      {error ? (
        <p role="alert" className="mt-2 border-t pt-2 text-[#ff9a9f]">
          {error}
        </p>
      ) : !items ? (
        <div className="skeleton mt-2 h-24" />
      ) : !items.length ? (
        <p className="mt-2 border-t pt-2 text-ink-3">{empty}</p>
      ) : (
        <ul className="mt-2">
          {items.map((x) => (
            <li key={x.key} className="border-t py-2">
              <Link href={x.href} className="block truncate hover:underline">
                {x.name}
              </Link>
              <p className="flex justify-between gap-3 text-sm text-ink-3">
                <span className="truncate">{x.note}</span>
                <span className="shrink-0">{x.at}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LabOverview() {
  const experiments = useApi("experiments", api.experiments);
  const scenarios = useApi("scenarios", api.scenarios);
  const runs = useApi("runs", api.runs);
  const steps = [
    { name: "Build a scenario", text: "Decide where the flight starts, what the spacecraft can do and how good its sensor is.", href: "/lab/scenarios" },
    { name: "Repeat it", text: "One flight can be lucky. An experiment flies the same scenario again and again with one thing changed.", href: "/lab/experiments" },
    { name: "Compare", text: "Look at averages and spread, or put single flights next to each other.", href: "/lab/results" },
    { name: "Write it down", text: "A report collects the settings, results, charts and limits of a flight as a PDF.", href: "/lab/reports" },
  ];
  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-6xl px-4 py-7 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div>
            <h1 className="text-xl">Ask a question, then let the simulation answer it</h1>
            <p className="mt-2 max-w-[64ch] text-md text-ink-2">The missions have a goal. Here you set your own: change one thing, repeat the flight, and see whether the difference is real.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton href="/lab/experiments" variant="primary" icon={FlaskConical}>
              New experiment
            </LinkButton>
            <LinkButton href="/lab/scenarios" icon={SlidersHorizontal}>
              Build a scenario
            </LinkButton>
          </div>
        </div>

        <section aria-labelledby="questions" className="mt-8">
          <h2 id="questions" className="text-md font-medium">
            Questions to start with
          </h2>
          <ul className="mt-2 border bg-bg-2">
            {QUESTIONS.map((q) => (
              <li key={q.ask} className="border-b last:border-b-0">
                <Link href={`/lab/experiments?${planQuery(q.plan)}`} className="group flex items-center gap-4 px-4 py-3 hover:bg-surface">
                  <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:justify-between sm:gap-6">
                    <span className="block text-md">{q.ask}</span>
                    <span className="block text-ink-3">{q.how}</span>
                  </span>
                  <ArrowRight size={17} className="shrink-0 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-chaser-ink" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-ink-3">Each one opens a filled-in plan on a short docking scenario. Nothing runs before you start it.</p>
        </section>

        <section aria-labelledby="way" className="mt-9">
          <h2 id="way" className="text-md font-medium">
            From an idea to a result
          </h2>
          <ol className="mt-3 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.name} className="border-t-2 border-line-strong pt-3">
                <h3>
                  <span className="num mr-2 text-ink-3">{i + 1}</span>
                  <Link href={s.href} className="font-medium text-link hover:underline">
                    {s.name}
                  </Link>
                </h3>
                <p className="mt-1 text-ink-2">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <div className="mt-10 grid gap-x-10 gap-y-8 lg:grid-cols-3">
          <List
            title="Your experiments"
            all="All results"
            link="/analysis/experiments"
            error={experiments.error?.message}
            empty="None yet. Start with one of the questions above."
            items={experiments.data?.slice(0, 5).map((e) => ({ key: e.id, href: `/lab/experiments?experiment=${e.id}`, name: e.name, note: `${grouped(e.cases)} simulations`, at: when(e.created) }))}
          />
          <List
            title="Your scenarios"
            all="Open the builder"
            link="/lab/scenarios"
            error={scenarios.error?.message}
            empty="None yet. A scenario you save in the builder appears here."
            items={scenarios.data?.slice(0, 5).map((s) => ({ key: s.id, href: `/lab/scenarios?open=${s.id}`, name: s.name, note: OBJECTIVE[s.config.objective], at: when(s.updated) }))}
          />
          <List
            title="Latest flights"
            all="All flights"
            link="/lab/results"
            error={runs.error?.message}
            empty="None yet. Every flight is stored here with its full history."
            items={runs.data?.slice(0, 5).map((r) => ({
              key: r.id,
              href: `/lab/results/${r.id}`,
              name: r.name,
              note: (
                <Status tone={runState(r).tone} className="text-ink-2">
                  {runState(r).label}
                </Status>
              ),
              at: when(r.created),
            }))}
          />
        </div>

        <p className="mt-10 border-t pt-4 text-ink-2">
          Before you trust a result, look at{" "}
          <Link href="/lab/model" className="text-link hover:underline">
            what the model includes and leaves out
          </Link>
          . The{" "}
          <Link href="/lab/learn" className="text-link hover:underline">
            documentation
          </Link>{" "}
          explains the mathematics, and the{" "}
          <Link href="/lab/library" className="text-link hover:underline">
            library
          </Link>{" "}
          lists the published sources.
        </p>
      </div>
    </div>
  );
}
