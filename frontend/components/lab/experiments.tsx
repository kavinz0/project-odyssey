"use client";
import { Play } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type Experiment } from "@/lib/api";
import { ALGORITHM, when } from "@/lib/format";
import type { Algorithm, Scenario } from "@/lib/types";
import { refresh, useApi } from "@/lib/use-api";
import { Button, Empty, Section, Select } from "../ui/basic";
import { NumberField } from "../ui/fields";
import { Workbench } from "../analysis/workbench";
import { LAWS, Results } from "./experiment-results";

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex h-6 cursor-pointer items-center gap-2 text-ink-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-3.5 accent-(--color-primary)" />
      {label}
    </label>
  );
}

const NOISE = [1, 2, 3, 5];

/** A plan in the address, so that a question on the overview can open the form filled in. */
export interface Plan {
  source?: string;
  laws?: Algorithm[];
  noise?: number[];
  seeds?: number;
}
export const planQuery = (p: Plan) =>
  new URLSearchParams(Object.entries(p).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : String(v)])).toString();
export function readPlan(q: URLSearchParams): Plan {
  const laws = q.get("laws")?.split(",").filter((x): x is Algorithm => (LAWS as string[]).includes(x));
  const noise = q.get("noise")?.split(",").map(Number).filter((x) => NOISE.includes(x));
  const seeds = Number(q.get("seeds"));
  return {
    source: q.get("source") ?? undefined,
    laws: laws?.length ? laws : undefined,
    noise: noise?.length ? noise : undefined,
    seeds: Number.isInteger(seeds) && seeds >= 1 && seeds <= 20 ? seeds : undefined,
  };
}

function CompareForm({ onStart, busy, plan }: { onStart: (e: Experiment) => void; busy: boolean; plan: Plan }) {
  const presets = useApi("presets", api.presets, 1e9);
  const saved = useApi("scenarios", api.scenarios);
  const [source, setSource] = useState(plan.source ?? "preset:guidance-comparison");
  const [laws, setLaws] = useState<Algorithm[]>(plan.laws ?? LAWS);
  const [noise, setNoise] = useState<number[]>(plan.noise ?? [1, 3]);
  const [seeds, setSeeds] = useState(plan.seeds ?? 5);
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
      <Section title="New experiment">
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
            {NOISE.map((k) => (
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
                toast.error("The experiment could not start", { description: (e as Error).message });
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

export function ExperimentsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("experiment");
  const [first] = useState(() => readPlan(params));
  const research = params.get("mission") === "research";
  const x = useExperiment(id);
  const past = useApi("experiments", api.experiments);
  const query = (e: string) => `/lab/experiments?${research ? "mission=research&" : ""}experiment=${e}`;
  const show = (e: string) => router.replace(query(e), { scroll: false });
  const done = !!x.e && x.e.completed.length === x.e.plan.length;
  return (
    <Workbench
      id="experiments"
      title="Experiments"
      timeline={false}
      open
      about={{
        ask: "Was it skill or luck?",
        text: "One flight cannot tell. An experiment repeats the same scenario with other control laws, other noise levels and other random seeds, so that you compare averages and spread instead of single results.",
      }}
      bar={
        past.data?.length ? (
          <Select
            label="Stored experiment"
            className="w-64! max-w-full"
            placeholder="Stored experiments"
            value={id ?? undefined}
            options={past.data.map((e) => ({ value: e.id, label: e.name, hint: `${e.cases} simulations, ${when(e.created)}` }))}
            onChange={show}
          />
        ) : undefined
      }
      left={{
        title: "New experiment",
        body: (
          <CompareForm
            // The form keeps its values while the address changes to the running experiment.
            plan={first}
            busy={x.running}
            onStart={(e) => {
              show(e.id);
              void x.run(e);
            }}
          />
        ),
      }}
    >
      {research && (
        <p className="border-b bg-primary/12 px-3 py-2.5 text-ink-2">
          <span className="font-medium text-ink">Mission 6, Research challenge.</span>{" "}
          {done ? "The experiment is complete. Go back and answer the questions with these results." : "Run at least two laws, two noise levels and three seeds. Then go back and answer the questions."}{" "}
          <Link href="/missions/research" className="whitespace-nowrap text-link hover:underline">
            Back to the mission
          </Link>
        </p>
      )}
      {!id ? (
        <Empty title="Plan an experiment">
          Choose a scenario, the control laws and the noise levels. Every combination is simulated with several seeds, and the results are stored.
        </Empty>
      ) : x.error ? (
        <Empty title="The experiment stopped">{x.error}</Empty>
      ) : !x.e ? (
        <div className="skeleton m-3 h-64" />
      ) : (
        <Results e={x.e} running={x.running} onResume={() => x.e && void x.run(x.e)} onStop={x.stop} />
      )}
    </Workbench>
  );
}
