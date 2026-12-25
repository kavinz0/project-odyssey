"use client";
import Link from "next/link";
import { useEffect, useRef, type ComponentType } from "react";
import { api } from "@/lib/api";
import { LESSONS } from "@/lib/lessons";
import { useApi } from "@/lib/use-api";
import { cx } from "../ui/basic";
import { Docking, Guidance } from "./guidance";
import { Estimation, Kalman } from "./navigation";
import { ElementsLesson, Frames, Integration, TwoBody } from "./orbits";
import { Clohessy, RelativeMotion } from "./relative";

const BODY: Record<string, ComponentType> = {
  "two-body": TwoBody, elements: ElementsLesson, frames: Frames, integration: Integration, "relative-motion": RelativeMotion,
  "clohessy-wiltshire": Clohessy, estimation: Estimation, kalman: Kalman, guidance: Guidance, docking: Docking,
};
export const GROUPS = [...new Set(LESSONS.map((l) => l.group))];

export function LessonPage({ slug }: { slug: string }) {
  const i = LESSONS.findIndex((l) => l.slug === slug);
  const lesson = LESSONS[i];
  const Body = BODY[slug];
  const lib = useApi("library", api.library, 1e9);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [slug]);
  const [prev, next] = [LESSONS[i - 1], LESSONS[i + 1]];
  return (
    <div className="flex h-full">
      <nav aria-label="Lessons" className="w-60 shrink-0 overflow-auto border-r bg-bg-2 p-2 max-lg:hidden">
        <Link href="/lab/learn" className="mb-2 block rounded-sm px-2.5 py-1.5 text-ink-2 hover:bg-surface hover:text-ink">
          All lessons
        </Link>
        {GROUPS.map((g) => (
          <div key={g} className="mb-3">
            <p className="px-2.5 py-1 text-sm text-ink-3">{g}</p>
            {LESSONS.filter((l) => l.group === g).map((l) => (
              <Link key={l.slug} href={`/lab/learn/${l.slug}`} aria-current={l.slug === slug ? "page" : undefined} className={cx("block rounded-sm px-2.5 py-1.5", l.slug === slug ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface hover:text-ink")}>
                {l.title}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div ref={scroller} className="min-w-0 flex-1 overflow-auto">
        <article className="mx-auto max-w-4xl px-5 py-7 text-base sm:px-10">
          <p className="text-ink-3">
            <Link href="/lab/learn" className="hover:underline lg:hidden">
              Lessons,{" "}
            </Link>
            {lesson.group}
          </p>
          <h1 className="mt-1 text-xl">{lesson.title}</h1>
          <Body key={slug} />
          <footer className="mt-10 grid gap-6 border-t border-line-strong pt-5 sm:grid-cols-2">
            <div>
              <h2 className="mb-1.5 text-ink-3">Use it</h2>
              <Link href={lesson.tool.href} className="text-link hover:underline">
                {lesson.tool.label}
              </Link>
            </div>
            <div>
              <h2 className="mb-1.5 text-ink-3">Sources</h2>
              <ul className="grid gap-1">
                {lesson.refs.map((k) => {
                  const r = lib.data?.find((x) => x.key === k);
                  return (
                    <li key={k}>
                      <Link href={`/lab/library?ref=${k}`} className="text-link hover:underline">
                        {r ? r.title : k}
                      </Link>
                      {r && <span className="text-ink-3">, {r.year}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          </footer>
          <nav aria-label="Previous and next lesson" className="mt-6 flex justify-between gap-4 border-t pt-4">
            {prev ? <Link href={`/lab/learn/${prev.slug}`} className="text-link hover:underline">Previous: {prev.title}</Link> : <span />}
            {next && <Link href={`/lab/learn/${next.slug}`} className="text-right text-link hover:underline">Next: {next.title}</Link>}
          </nav>
        </article>
      </div>
    </div>
  );
}
