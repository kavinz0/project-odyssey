"use client";
import { ChevronRight, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Popover } from "radix-ui";
import { createContext, useContext, type ReactNode } from "react";
import { liveValue, TERMS, type Term, type TermKey } from "@/lib/glossary";
import { mission, useMission } from "@/lib/mission";
import { useTick, type Playback } from "@/lib/playback";
import { useEngineering } from "@/lib/settings";
import { cx, Tip } from "./basic";

const Tex = dynamic(() => import("./math").then((m) => m.Tex), { ssr: false });

/** The run that explanations read their present value from. Pages with their own player provide it. */
export const ExplainFrom = createContext<Playback>(mission);

function Now({ term }: { term: TermKey }) {
  const p = useContext(ExplainFrom);
  useTick(p);
  const status = useMission((s) => s.status);
  const i = p.history.index(p.t);
  const v = p.config && i >= 0 ? liveValue(term, { h: p.history, i, t: p.t, config: p.config, status: p === mission ? status : null }) : null;
  if (!v) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 border-y border-line-strong bg-bg-3 px-4 py-2">
      <span className="text-ink-3">Now</span>
      <span className="num text-md">
        {v[0]} <span className="text-sm text-ink-3">{v[1]}</span>
      </span>
    </div>
  );
}

function Body({ term }: { term: TermKey }) {
  const t: Term = TERMS[term];
  const engineering = useEngineering();
  return (
    <>
      <div className="flex items-start justify-between gap-3 px-4 pt-3">
        <h3 className="text-md font-medium">{t.name}</h3>
        <Popover.Close aria-label="Close" className="-mr-1.5 rounded-sm p-1 text-ink-3 hover:bg-surface-3 hover:text-ink">
          <X size={15} aria-hidden />
        </Popover.Close>
      </div>
      <p className="px-4 pt-1 pb-3 text-ink">{t.simple}</p>
      <Now term={term} />
      <div className="px-4 py-3">
        <h4 className="text-sm font-medium text-ink-2">Why it matters</h4>
        <p className="mt-0.5 text-ink-2">{t.why}</p>
        <details open={engineering} className="group mt-3 border-t border-line-strong pt-2">
          <summary className="flex list-none items-center gap-1 text-link hover:underline [&::-webkit-details-marker]:hidden">
            <ChevronRight size={14} className="transition-transform duration-150 group-open:rotate-90" aria-hidden />
            Exact definition
          </summary>
          <p className="mt-2 text-ink-2">{t.technical}</p>
          {t.math && <Tex block className="mt-2 text-ink">{t.math}</Tex>}
          <p className="mt-2 text-ink-2">
            <span className="text-ink-3">Unit:</span> {t.unit}
          </p>
        </details>
        {t.lesson && (
          <Link href={`/lab/learn/${t.lesson}`} className="mt-3 inline-block text-link hover:underline">
            Read the lesson with the mathematics
          </Link>
        )}
      </div>
    </>
  );
}

/** A technical word that explains itself: a sentence on hover, the full card on click. */
export function Explain({ term, children, className }: { term: TermKey; children?: ReactNode; className?: string }) {
  const t: Term = TERMS[term];
  return (
    <Popover.Root>
      <Tip label={t.simple} side="top">
        <Popover.Trigger asChild>
          <button
            type="button"
            className={cx(
              "max-w-full cursor-help truncate text-left underline decoration-line-strong decoration-dotted decoration-1 underline-offset-4 hover:text-ink hover:decoration-chaser-ink data-[state=open]:text-ink",
              className,
            )}
          >
            {children ?? t.name}
          </button>
        </Popover.Trigger>
      </Tip>
      <Popover.Portal>
        <Popover.Content data-ui collisionPadding={10} sideOffset={6} aria-label={t.name} className="animate-pop z-60 max-h-(--radix-popover-content-available-height) w-84 max-w-[94vw] overflow-auto rounded-md border border-line-strong bg-surface">
          <Body term={term} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
