"use client";
import { Check, FlaskConical } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { when } from "@/lib/format";
import type { Mission, Result } from "@/lib/missions";
import { useProgress, type Milestone } from "@/lib/progress";
import { design, judgeResearch, questions, shape } from "@/lib/research";
import { useApi } from "@/lib/use-api";
import { Button, cx, LinkButton, Select } from "../ui/basic";
import { Debrief } from "./debrief";

/** The sixth mission: choose an own experiment, then answer questions that its data decides. */
export function ResearchTask({ m }: { m: Mission }) {
  const list = useApi("experiments", api.experiments);
  const [picked, setPicked] = useState<string | null>(null);
  const id = picked ?? list.data?.[0]?.id ?? null;
  const exp = useApi(id && `experiments:${id}`, () => api.experiment(id!), 2000);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ r: Result; news: { best: boolean; milestones: Milestone[] } | null } | null>(null);
  const e = exp.data ?? null;
  const checks = e ? design(e) : [];
  const fair = checks.length > 0 && checks.every((c) => c.ok);
  const qs = e && fair ? questions(e) : [];

  if (result)
    return (
      <Debrief m={m} result={result.r} news={result.news}>
        <Button onClick={() => setResult(null)}>Back to the questions</Button>
      </Debrief>
    );
  return (
    <>
      <section>
        <h2 className="text-md font-medium">1. Run an experiment</h2>
        <p className="mt-1 text-ink-2">The engine flies every combination of law, noise level and seed. The setup page already has the right scenario.</p>
        <LinkButton href="/lab/experiments?mission=research" icon={FlaskConical} variant={list.data?.length ? "default" : "primary"} className="mt-3">
          Set up an experiment
        </LinkButton>
      </section>
      <section>
        <h2 className="text-md font-medium">2. Choose the one to judge</h2>
        {list.data && !list.data.length && <p className="mt-1 text-ink-2">No experiment is stored yet.</p>}
        {!!list.data?.length && (
          <Select
            label="Experiment"
            className="mt-2"
            value={id ?? undefined}
            onChange={(v) => {
              setPicked(v);
              setAnswers({});
            }}
            options={list.data.map((x) => ({ value: x.id, label: x.name, hint: `${x.cases} flights, ${when(x.created)}` }))}
          />
        )}
        {e && (
          <ul className="mt-3 border-t border-line-strong">
            {checks.map((c) => (
              <li key={c.id} className="flex items-baseline gap-2 border-b py-1.5">
                <span aria-hidden className={cx("size-2 shrink-0 self-center rounded-[1px]", c.ok ? "bg-ok" : "bg-limit")} />
                <span className="flex-1">{c.label}</span>
                <span className="num">{c.value}</span>
                <span className="w-24 text-right text-sm text-ink-3">{c.goal}</span>
              </li>
            ))}
          </ul>
        )}
        {e && !fair && <p className="mt-2 text-ink-2">{shape(e).done ? "This experiment is too small for a conclusion. Set up another one." : "Some flights are still missing. Open the experiment and let it finish."}</p>}
        {e && (
          <Link href={`/lab/experiments?experiment=${e.id}`} className="mt-2 inline-block text-link hover:underline">
            Open the data
          </Link>
        )}
      </section>
      {qs.length > 0 && (
        <section>
          <h2 className="text-md font-medium">3. Draw your conclusions</h2>
          <div className="mt-2 grid gap-5">
            {qs.map((q) => (
              <fieldset key={q.id}>
                <legend className="font-medium">{q.text}</legend>
                <p className="mb-1.5 text-sm text-ink-3">{q.how}</p>
                <div className="flex flex-wrap gap-1.5">
                  {q.options.map((o) => {
                    const on = answers[q.id] === o.value;
                    return (
                      <label key={o.value} className={cx("inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border px-3 has-focus-visible:outline-2 has-focus-visible:outline-chaser", on ? "border-chaser bg-surface-3 text-ink" : "border-line-strong bg-bg-3 text-ink-2 hover:bg-surface")}>
                        <input type="radio" className="sr-only" name={q.id} checked={on} onChange={() => setAnswers({ ...answers, [q.id]: o.value })} />
                        {on && <Check size={13} aria-hidden />}
                        {o.label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            <Button
              variant="primary"
              size="lg"
              disabled={qs.some((q) => !answers[q.id])}
              onClick={() => {
                const r = judgeResearch(e!, answers);
                // The same experiment may be judged again after a wrong answer, so the answers are part of the key.
                const news = useProgress.getState().record("research-challenge", `${e!.id}:${qs.map((q) => answers[q.id]).join(",")}`, r, null);
                setResult({ r, news });
              }}
            >
              Check against the data
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
