"use client";
import { ChevronRight } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app-store";
import { sig } from "@/lib/format";
import { AREAS, CONSTANTS, type Area } from "@/lib/model";
import { useEngineering } from "@/lib/settings";
import { useApi } from "@/lib/use-api";
import { cx, Status } from "../ui/basic";
import { Table } from "../ui/readout";

const Tex = dynamic(() => import("../ui/math").then((m) => m.Tex), { ssr: false });

const Points = ({ title, list, mark }: { title: string; list: string[]; mark: string }) => (
  <div>
    <h3 className="text-sm text-ink-3">{title}</h3>
    <ul className="mt-1 grid gap-1">
      {list.map((x) => (
        <li key={x} className="grid grid-cols-[0.75rem_minmax(0,1fr)] gap-1.5 text-ink-2">
          <span aria-hidden className={cx("mt-[0.55em] h-px w-2.5", mark)} />
          {x}
        </li>
      ))}
    </ul>
  </div>
);

function AreaBlock({ a }: { a: Area }) {
  const engineering = useEngineering();
  return (
    <section id={a.id} className="scroll-mt-4 border-t border-line-strong py-6">
      <h2 className="text-lg">{a.name}</h2>
      <p className="mt-1 max-w-[70ch] text-md text-ink-2">{a.simple}</p>
      <div className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <Points title="Part of the model" list={a.included} mark="bg-ok" />
        <Points title="Left out" list={a.left} mark="bg-ink-3" />
      </div>
      <p className="mt-4 max-w-[70ch]">
        <span className="text-ink-3">What this means for a result. </span>
        {a.effect}
      </p>
      <div className="mt-3 flex flex-wrap items-start gap-x-5 gap-y-1.5">
        {a.math && (
          <details open={engineering} className="group w-full">
            <summary className="flex list-none items-center gap-1 text-link hover:underline [&::-webkit-details-marker]:hidden">
              <ChevronRight size={14} className="transition-transform duration-150 group-open:rotate-90" aria-hidden />
              Equation
            </summary>
            <Tex block className="mt-1.5 overflow-x-auto">
              {a.math}
            </Tex>
          </details>
        )}
        {a.lesson && (
          <Link href={`/lab/learn/${a.lesson}`} className="text-link hover:underline">
            Read the lesson
          </Link>
        )}
        {a.see && (
          <Link href={a.see.href} className="text-link hover:underline">
            See it in {a.see.label}
          </Link>
        )}
      </div>
    </section>
  );
}

/** The engine tests itself when this page opens. Values and limits come from that call. */
function Checks() {
  const checks = useApi("validation", api.validation, 6e5);
  const health = useApp((s) => s.health);
  const list = checks.data?.checks;
  return (
    <section aria-labelledby="checks" className="border bg-bg-2 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="checks" className="text-md font-medium">
          The engine checks itself
        </h2>
        {checks.data && (
          <Status tone={checks.data.ok ? "ok" : "fail"}>
            {checks.data.checks.filter((c) => c.ok).length} of {checks.data.checks.length} within limits
          </Status>
        )}
      </div>
      <p className="mt-1 max-w-[70ch] text-ink-2">These six comparisons ran when you opened this page. Each one compares a result with an answer that is known exactly.</p>
      {checks.error && <p role="alert" className="mt-3 text-[#ff9a9f]">{checks.error.message}</p>}
      {!list && !checks.error && <div className="skeleton mt-4 h-40" />}
      {list && (
        <ul className="mt-3">
          {list.map((c) => (
            <li key={c.name} className="grid gap-x-4 border-t py-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div>
                <Status tone={c.ok ? "ok" : "fail"}>{c.name}</Status>
                <p className="pl-3.5 text-sm text-ink-3">{c.what}</p>
              </div>
              <p className="num pl-3.5 text-sm text-ink-2 sm:text-right">
                off by {sig(c.value, 2)} {c.unit}
                <span className="block text-ink-3">
                  {c.limit ? `allowed ${sig(c.limit, 1)} ${c.unit}` : "must be exactly 0"}
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {health && (
        <p className="border-t pt-2.5 text-sm text-ink-3">
          Model version <span className="num text-ink-2">{health.model_version}</span>, constants <span className="num text-ink-2">{health.constants_version}</span>. Every stored run keeps the version it was made with.
        </p>
      )}
    </section>
  );
}

export function ModelPage() {
  const engineering = useEngineering();
  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-4xl px-4 py-7 sm:px-8">
        <h1 className="text-xl">What the simulation can tell you, and what it cannot</h1>
        <p className="mt-2 max-w-[70ch] text-md text-ink-2">
          Every model leaves something out. Knowing what is missing is part of reading a result, so this page lists both sides. The spacecraft are fictional and the program is for learning. It is not flight software.
        </p>
        <nav aria-label="On this page" className="mt-4 mb-6 flex flex-wrap gap-x-5 gap-y-1.5">
          {AREAS.map((a) => (
            <a key={a.id} href={`#${a.id}`} className="text-link hover:underline">
              {a.name}
            </a>
          ))}
        </nav>
        <Checks />
        <div className="mt-6">
          {AREAS.map((a) => (
            <AreaBlock key={a.id} a={a} />
          ))}
        </div>
        <details open={engineering} className="group border-t border-line-strong py-6">
          <summary className="flex list-none items-center gap-1.5 text-lg [&::-webkit-details-marker]:hidden">
            <ChevronRight size={17} className="text-ink-3 transition-transform duration-150 group-open:rotate-90" aria-hidden />
            Constants and frames
          </summary>
          <Table className="mt-3" caption="Constants used by the engine" head={["Constant", "Value", "Unit", "Source"]} align={["l", "r", "l", "l"]} rows={CONSTANTS} />
          <p className="mt-3 max-w-[70ch] text-ink-2">
            Orbits are computed in Earth-centred inertial axes. Relative motion is given in LVLH axes centred on the target, with x away from the Earth, z along the orbit normal and y completing the set. SI units are used throughout the engine; degrees appear only in scenarios and on screen.
          </p>
          <p className="mt-3">
            <Link href="/lab/library" className="text-link hover:underline">
              Published sources behind the models
            </Link>
          </p>
        </details>
      </div>
    </div>
  );
}
