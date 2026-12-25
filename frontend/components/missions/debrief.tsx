"use client";
import { ArrowRight, Check, RotateCcw, X } from "lucide-react";
import type { ReactNode } from "react";
import { GRADE, missionById, type Criterion, type Mission, type Result } from "@/lib/missions";
import type { Milestone } from "@/lib/progress";
import { TERMS } from "@/lib/glossary";
import { cx, LinkButton } from "../ui/basic";
import { Explain } from "../ui/explain";
import { GradeDots, Rings } from "./rings";

function Goals({ title, items, optional }: { title: string; items: Criterion[]; optional?: boolean }) {
  return (
    <section>
      <h3 className="text-sm font-medium text-ink-2">{title}</h3>
      <ul className="mt-1 border-t border-line-strong">
        {items.map((g) => (
          <li key={g.id} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-x-2 border-b py-1.5">
            <span className={cx("self-center", g.ok ? "text-ok" : optional ? "text-ink-3" : "text-limit")}>
              {g.ok ? <Check size={15} aria-hidden /> : <X size={15} aria-hidden />}
              <span className="sr-only">{g.ok ? "Met" : "Not met"}</span>
            </span>
            <span className="min-w-0 truncate">{g.term ? <Explain term={g.term}>{g.label}</Explain> : g.label}</span>
            <span className="num text-right">{g.value}</span>
            <span className="col-start-2 col-end-4 text-sm text-ink-3">{g.goal}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a finished flight showed: goals, the reason in words, and where to go next. */
export function Debrief({ m, result, news, children }: { m: Mission; result: Result; news?: { best: boolean; milestones: Milestone[] } | null; children?: ReactNode }) {
  const next = missionById(m.next);
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-4">
        <Rings done={result.passed} play={!!news && result.passed} size={44} />
        <div>
          <h2 className="text-lg" aria-live="polite">
            {result.passed ? `${m.name} passed` : "Not there yet"}
          </h2>
          {result.passed ? (
            <p className="flex items-center gap-2 text-ink-2">
              {GRADE[result.grade]} <GradeDots grade={result.grade} />
            </p>
          ) : (
            <p className="text-ink-2">Every flight tells you something. Read what happened and try again.</p>
          )}
        </div>
      </div>

      {result.note && <p className="rounded-sm border border-limit/50 bg-limit/10 px-3 py-2">{result.note}</p>}

      <div>
        <p>{result.summary}</p>
        <p className="mt-1.5 text-ink-2">{result.advice}</p>
      </div>

      <Goals title="Mission goals" items={result.goals} />
      {result.precision.length > 0 && <Goals title="Precision goals, optional" items={result.precision} optional />}

      {(news?.best || !!news?.milestones.length) && (
        <ul className="grid gap-1.5 rounded-sm border border-target/40 bg-target/8 px-3 py-2">
          {news.best && result.score && (
            <li>
              New personal best: <span className="num">{result.score.shown}</span> {result.score.label.toLowerCase()}
            </li>
          )}
          {news.milestones.map((x) => (
            <li key={x.id}>
              Milestone reached: <span className="font-medium">{x.title}</span>. <span className="text-ink-2">{x.text}.</span>
            </li>
          ))}
        </ul>
      )}

      {result.passed && (
        <section>
          <h3 className="text-sm font-medium text-ink-2">What you can take from this</h3>
          <p className="mt-1">{m.takeaway}</p>
          <p className="mt-2 text-ink-2">
            Words you now know:{" "}
            {m.terms.map((t, i) => (
              <span key={t}>
                {i > 0 && ", "}
                <Explain term={t} className="inline text-ink">
                  {TERMS[t].name.toLowerCase().replace("δv", "Δv")}
                </Explain>
              </span>
            ))}
          </p>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        {result.passed && next ? (
          <>
            <LinkButton variant="primary" href={`/missions/${next.id}`} icon={ArrowRight}>
              Next: {next.name}
            </LinkButton>
            <LinkButton href={`/missions/${m.id}`} icon={RotateCcw}>
              Fly again
            </LinkButton>
          </>
        ) : (
          <LinkButton variant="primary" href={`/missions/${m.id}`} icon={RotateCcw}>
            {result.passed ? "Fly again" : "Change the plan"}
          </LinkButton>
        )}
        {children}
      </div>
    </div>
  );
}
