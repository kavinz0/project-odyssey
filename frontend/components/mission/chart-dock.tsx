"use client";
import { useMemo, useState } from "react";
import { usePlayback, type Playback } from "@/lib/playback";
import { chartDefs, type ChartKey } from "../charts/defs";
import { TimeChart } from "../charts/time-chart";
import { cx } from "../ui/basic";
import { EventLog } from "./event-log";

const TABS: { key: string; label: string; charts: ChartKey[]; free?: ChartKey[] }[] = [
  { key: "relative", label: "Relative motion", charts: ["separation", "position", "velocity"], free: ["position", "velocity", "cwError"] },
  { key: "errors", label: "Errors", charts: ["estimation", "tracking", "orientation"] },
  { key: "docking", label: "Docking", charts: ["gap", "lateral", "closing"] },
  { key: "limits", label: "Limits and thrust", charts: ["constraints", "acceleration", "deltaV"] },
];

/** Charts and events under the 3D view. Charts show only what has happened up to the playhead. */
export function ChartDock({ playback }: { playback: Playback }) {
  const config = usePlayback(playback, (p) => p.config);
  const defs = useMemo(() => chartDefs(config), [config]);
  const [tab, setTab] = useState("relative");
  const free = config?.objective === "free_drift";
  const tabs = TABS.filter((t) => t.key === "relative" || (!free && (t.key !== "docking" || config?.objective === "dock")));
  const cur = tab === "events" ? null : (tabs.find((t) => t.key === tab) ?? tabs[0]);
  return (
    <div className="pane flex h-full min-h-0 flex-col">
      <div role="tablist" aria-label="Charts and events" className="flex h-8 shrink-0 items-stretch gap-1 overflow-x-auto border-b px-1.5">
        {[...tabs, { key: "events", label: "Event log" }].map((t) => {
          const on = t.key === (cur?.key ?? "events");
          return (
            <button key={t.key} role="tab" type="button" aria-selected={on} onClick={() => setTab(t.key)} className={cx("relative px-2 whitespace-nowrap", on ? "text-ink" : "text-ink-3 hover:text-ink")}>
              {t.label}
              {on && <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 bg-chaser" />}
            </button>
          );
        })}
      </div>
      {cur ? (
        <div className="grid min-h-0 flex-1 auto-rows-[minmax(11rem,1fr)] grid-cols-1 overflow-auto lg:auto-rows-[minmax(0,1fr)] lg:grid-cols-3 lg:divide-x lg:overflow-hidden">
          {(free && cur.free ? cur.free : cur.charts).map((k) => (
            <TimeChart key={k} def={defs[k]} playback={playback} live className="min-h-0 pt-1 pl-0" />
          ))}
        </div>
      ) : (
        <EventLog playback={playback} className="flex-1" />
      )}
    </div>
  );
}
