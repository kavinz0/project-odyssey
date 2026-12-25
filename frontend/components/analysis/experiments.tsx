"use client";
import { FlaskConical } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { ALGORITHM, runState, when } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { Results } from "../lab/experiment-results";
import { MAX_COMPARE } from "../results/list";
import { Button, Empty, LinkButton, Segmented, Select, Status } from "../ui/basic";
import { Workbench } from "./workbench";

/** The most recent stored experiment, or the one in the address. */
function Stored({ id }: { id: string | undefined }) {
  const e = useApi(id ? `experiments:${id}` : null, () => api.experiment(id!), 2000);
  if (!id)
    return (
      <Empty title="No experiment yet" action={<LinkButton href="/lab/experiments" icon={FlaskConical} variant="primary">Plan an experiment</LinkButton>}>
        An experiment repeats one scenario with several control laws, noise levels and seeds. Its results appear here.
      </Empty>
    );
  if (e.error) return <Empty title="The experiment could not be read">{e.error.message}</Empty>;
  if (!e.data) return <div className="skeleton m-3 h-64" />;
  return <Results e={e.data} />;
}

/** Choose two to four stored flights and open them side by side. */
function PickRuns() {
  const router = useRouter();
  const runs = useApi("runs", api.runs);
  const [picked, setPicked] = useState<string[]>([]);
  if (runs.data && !runs.data.length)
    return <Empty title="No flight yet">Fly a mission first. Every flight is stored and can be compared here.</Empty>;
  return (
    <div className="mx-auto max-w-4xl px-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
        <p className="text-ink-2">Choose two to four flights. Their charts and values are laid over each other, and the settings that differ are listed.</p>
        <Button variant="primary" disabled={picked.length < 2} onClick={() => router.push(`/lab/results?compare=${picked.join(",")}`)}>
          {picked.length < 2 ? "Choose at least two" : `Compare ${picked.length} flights`}
        </Button>
      </div>
      <ul className="border-t border-line-strong">
        {(runs.data ?? []).slice(0, 40).map((r) => {
          const on = picked.includes(r.id);
          const s = runState(r);
          return (
            <li key={r.id} className="border-b">
              <label className="flex cursor-pointer items-center gap-3 px-1 py-2 hover:bg-bg-2 has-disabled:cursor-default has-disabled:opacity-50">
                <input
                  type="checkbox"
                  className="size-4 accent-(--color-primary)"
                  checked={on}
                  disabled={!on && picked.length >= MAX_COMPARE}
                  onChange={() => setPicked((p) => (on ? p.filter((x) => x !== r.id) : [...p, r.id]))}
                />
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                <span className="hidden w-28 text-ink-3 sm:block">{r.objective === "free_drift" ? "Free drift" : ALGORITHM[r.algorithm]}</span>
                <Status tone={s.tone} className="w-44 shrink-0 text-ink-2">{s.label}</Status>
                <span className="hidden w-24 text-right text-sm text-ink-3 sm:block">{when(r.created)}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ExperimentResultsPage() {
  const router = useRouter();
  const asked = useSearchParams().get("experiment");
  const past = useApi("experiments", api.experiments);
  const [tab, setTab] = useState<"experiments" | "flights">("experiments");
  const id = asked ?? past.data?.[0]?.id;
  return (
    <Workbench
      id="experiment-results"
      title="Experimental results"
      timeline={false}
      about={
        tab === "experiments"
          ? { ask: "Does the result hold more than once?", text: "Each dot is the mean of several flights that differ only in their random noise. If the bars of two laws overlap widely, the difference between them may be chance." }
          : { ask: "What changed between two flights?", text: "Lay stored flights over each other to see what a different setting did." }
      }
      bar={
        <>
          <Segmented label="Kind of comparison" value={tab} onChange={setTab} options={[{ value: "experiments", label: "Experiments" }, { value: "flights", label: "Single flights" }]} />
          {tab === "experiments" && !!past.data?.length && (
            <Select
              label="Stored experiment"
              className="w-64! max-w-full"
              value={id}
              options={past.data.map((e) => ({ value: e.id, label: e.name, hint: `${e.cases} simulations, ${when(e.created)}` }))}
              onChange={(e) => router.replace(`/analysis/experiments?experiment=${e}`, { scroll: false })}
            />
          )}
          {tab === "experiments" && (
            <LinkButton size="sm" href="/lab/experiments" icon={FlaskConical}>
              New experiment
            </LinkButton>
          )}
        </>
      }
    >
      {tab === "flights" ? <PickRuns /> : past.data || past.error ? <Stored id={id} /> : <div className="skeleton m-3 h-64" />}
    </Workbench>
  );
}
