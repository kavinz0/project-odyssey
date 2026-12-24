"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { met } from "@/lib/format";
import { useTick, type Playback } from "@/lib/playback";
import { cx, Segmented, Status } from "../ui/basic";
import { SEVERITY } from "../shell/bar";

const ROW = 26;

/** Events up to the playhead, newest last. Only the visible rows are in the document. */
export function EventLog({ playback, all = false, className }: { playback: Playback; all?: boolean; className?: string }) {
  useTick(playback);
  const [filter, setFilter] = useState<"all" | "alerts">("all");
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(200);
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const events = playback.events;
  const t = playback.t;
  const list = useMemo(
    () => events.filter((e) => (all || e.t <= t + 1e-6) && (filter === "all" || e.severity !== "info")),
    [events, all, t, filter],
  );
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (stick.current && !all) box.current!.scrollTop = 1e9;
  }, [list.length, all, height]);
  const from = Math.max(0, Math.floor(top / ROW) - 4);
  const to = Math.min(list.length, Math.ceil((top + height) / ROW) + 4);
  return (
    <div className={cx("flex min-h-0 flex-col", className)}>
      <div className="flex h-8 shrink-0 items-center justify-between gap-3 px-3">
        <span className="text-ink-3">
          {list.length} {list.length === 1 ? "event" : "events"}
        </span>
        <Segmented label="Filter events" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "alerts", label: "Alerts" }]} />
      </div>
      <div
        ref={box}
        className="min-h-0 flex-1 overflow-auto"
        role="log"
        aria-live="off"
        aria-label="Mission events"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          setTop(el.scrollTop);
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < ROW;
        }}
      >
        <ul className="relative" style={{ height: list.length * ROW }}>
          {list.slice(from, to).map((e, k) => (
            <li key={from + k} className="absolute inset-x-0" style={{ top: (from + k) * ROW, height: ROW }}>
              <button
                type="button"
                onClick={() => playback.seek(e.t)}
                title={`${e.title}${e.detail ? `: ${e.detail}` : ""}\nClick to go to this moment`}
                className="flex h-full w-full items-center gap-3 px-3 text-left hover:bg-surface"
              >
                <span className="num w-14 shrink-0 text-ink-3">{met(e.t)}</span>
                <Status tone={SEVERITY[e.severity].tone}>
                  <span className="sr-only">{SEVERITY[e.severity].label}</span>
                </Status>
                <span className="shrink-0">{e.title}</span>
                <span className="truncate text-ink-3">{e.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
