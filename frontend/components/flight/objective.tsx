"use client";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { fixed, met, runState } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { currentStep, missionOfSource, stepsFor } from "@/lib/missions";
import { useTick } from "@/lib/playback";
import { useEngineering } from "@/lib/settings";
import { cx, LinkButton, Status } from "../ui/basic";
import { Explain } from "../ui/explain";

/** The one thing the flight is about right now, with a bar that follows the recorded state. */
export function Objective({ className }: { className?: string }) {
  useTick(mission);
  const run = useMission((s) => s.run);
  const status = useMission((s) => s.status);
  const engineering = useEngineering();
  const [byHand, setByHand] = useState<boolean | null>(null);
  // Next to the full panes the card keeps to its title and bar.
  const open = byHand ?? !engineering;
  const c = mission.config;
  const h = mission.history;
  const i = h.index(mission.t);
  if (!run || !c || i < 0) return null;
  const m = missionOfSource(run.source);
  const over = mission.atEnd;
  const steps = m?.steps.length ? m.steps : stepsFor(c);
  const now = currentStep(steps, { h, i, t: mission.t, duration: mission.duration, config: c, status, hold: mission.meta?.hold_point ?? null });
  const s = steps[now.index];
  const title = m ? `Mission ${m.number}: ${m.name}` : run.name;

  if (over && !m) {
    const st = runState(run);
    return (
      <section data-ui aria-label="Result" className={cx("over px-4 py-3", className)}>
        <h2 className="truncate text-sm text-ink-3">{title}</h2>
        <Status tone={st.tone} className="mt-0.5 text-md font-medium">
          {st.label}
        </Status>
        <p className="mt-1 text-ink-2">
          {run.outcome_reasons[0] ? `${run.outcome_reasons[0]}. ` : ""}
          The flight took {met(h.end)}
          {run.metrics?.delta_v_mps ? ` and used ${fixed(run.metrics.delta_v_mps, 2)} m/s of Δv` : ""}.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <LinkButton size="sm" href={`/lab/results/${run.id}`}>
            Full result
          </LinkButton>
          <LinkButton size="sm" href="/analysis">
            Analyse this flight
          </LinkButton>
        </div>
      </section>
    );
  }
  return (
    <section data-ui aria-label="Mission objective" className={cx("over", className)}>
      <button type="button" aria-expanded={open} onClick={() => setByHand(!open)} className="flex w-full items-center justify-between gap-2 rounded-md px-4 pt-3 pb-1 text-left text-sm text-ink-3 hover:text-ink-2">
        <span className="truncate">{title}</span>
        <span className="flex shrink-0 items-center gap-1">
          {steps.length > 1 && `Step ${now.index + 1} of ${steps.length}`}
          <ChevronDown size={14} aria-hidden className={cx("transition-transform duration-150", !open && "-rotate-90")} />
        </span>
      </button>
      <div className="px-4 pb-3.5">
        <div key={s.id} className="step-in">
          <h2 className="text-md font-medium" aria-live="polite">
            {s.title}
          </h2>
          {open && <p className="mt-0.5 text-ink-2">{s.text}</p>}
        </div>
        <div
          role="progressbar"
          aria-label={s.title}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(now.progress * 100)}
          className={cx("h-1.5 overflow-hidden rounded-full bg-surface-3", open ? "mt-3" : "mt-2")}
        >
          <div className="h-full rounded-full bg-target" style={{ width: `${now.progress * 100}%` }} />
        </div>
        <p className="mt-1.5 flex justify-between gap-3 text-sm">
          <span className="truncate tabular-nums">{s.reading({ h, i, t: mission.t, duration: mission.duration, config: c, status, hold: mission.meta?.hold_point ?? null })}</span>
          <span className="text-ink-3 tabular-nums">{Math.round(now.progress * 100)} %</span>
        </p>
        {open && (
          <div className="mt-2.5 border-t border-line-strong pt-2.5 text-ink-2">
            <p>{s.why}</p>
            <p className="mt-1.5 flex justify-between gap-4">
              <Explain term={s.term} className="text-link" />
              {m && (
                <Link href={`/missions/${m.id}`} className="shrink-0 text-link hover:underline">
                  Briefing
                </Link>
              )}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
