"use client";
import { ChevronsRight, LoaderCircle, Pause, Play, RotateCcw, SkipForward, Square, StepBack, StepForward } from "lucide-react";
import { useState } from "react";
import { met, utc } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { SPEEDS, useTick, type Speed } from "@/lib/playback";
import { Button, Confirm, IconButton, Select } from "../ui/basic";
import { RangeStrip } from "./range-strip";

export function SpeedSelect({ value, onChange }: { value: Speed; onChange: (s: Speed) => void }) {
  return (
    <Select
      label="Playback speed"
      className="!h-8 !w-24"
      value={String(value)}
      onChange={(v) => onChange(v === "auto" ? "auto" : Number(v))}
      options={SPEEDS.map((s) => ({ value: String(s), label: s === "auto" ? "Auto" : `${s}×`, hint: s === "auto" ? "Fast in coasts, slow near contact" : undefined }))}
    />
  );
}

/** Play controls and the timeline of the current mission. */
export function Transport() {
  useTick(mission);
  const run = useMission((s) => s.run);
  const status = useMission((s) => s.status);
  const rushing = useMission((s) => s.rushing);
  const { toggle, stepBy, reset, computeToEnd, command } = useMission.getState();
  const [stop, setStop] = useState(false);
  const halted = status?.halted;
  const waiting = mission.waiting;
  return (
    <section aria-label="Timeline" className="pane shrink-0 border-t">
      {halted && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b bg-limit/10 px-3 py-1.5">
          <span>
            Paused by the constraint policy. <span className="text-ink-2">{halted}</span>
          </span>
          <span className="flex shrink-0 gap-1.5">
            <Button size="sm" onClick={() => void command("acknowledge")}>
              Continue
            </Button>
            <Button size="sm" variant="danger" onClick={() => void command("abort")}>
              Abort approach
            </Button>
          </span>
        </div>
      )}
      <div className="flex h-11 items-center gap-0.5 overflow-x-auto pr-3 pl-1.5">
        <IconButton icon={RotateCcw} label="Back to start" side="top" onClick={reset} disabled={!run} />
        <IconButton icon={StepBack} label="Step back (,)" side="top" className="max-sm:hidden" onClick={() => void stepBy(-1)} disabled={!run} />
        <button
          type="button"
          aria-label={mission.playing ? "Pause" : "Play"}
          title={`${mission.playing ? "Pause" : "Play"} (Space)`}
          disabled={!run}
          onClick={toggle}
          className="mx-1 inline-flex h-8 w-10 shrink-0 items-center justify-center rounded-sm bg-primary text-ink hover:bg-primary-2 disabled:opacity-40"
        >
          {mission.playing ? waiting ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Pause size={15} fill="currentColor" strokeWidth={0} aria-hidden /> : <Play size={15} fill="currentColor" strokeWidth={0} aria-hidden />}
        </button>
        <IconButton icon={StepForward} label="Step forward (.)" side="top" onClick={() => void stepBy(1)} disabled={!run} />
        <IconButton icon={SkipForward} label="Go to the last computed state" side="top" className="max-sm:hidden" onClick={() => mission.seek(mission.end)} disabled={!run} />
        <IconButton icon={Square} size={13} label="Stop the run" side="top" onClick={() => setStop(true)} disabled={!run || !!status?.done} />
        <span className="mx-2 flex shrink-0 items-center gap-2">
          <SpeedSelect value={mission.speed} onChange={(s) => mission.setSpeed(s)} />
        </span>
        <span className="num shrink-0 text-md text-ink" title="Simulated mission time">
          {met(mission.t, true)}
        </span>
        <span className="num ml-1.5 shrink-0 text-ink-3">/ {met(mission.duration)}</span>
        {mission.config && <span className="num ml-4 hidden shrink-0 text-ink-3 lg:inline">{utc(mission.config.epoch, mission.t)} UTC</span>}
        <span className="ml-auto flex shrink-0 items-center gap-3 pl-3 text-ink-3">
          {run && !mission.complete && (
            <>
              <span className="hidden md:inline">
                Computed to <span className="num text-ink-2">{met(mission.end)}</span>
              </span>
              {rushing ? (
                <Button size="sm" onClick={() => useMission.setState({ rushing: false })}>
                  Stop computing
                </Button>
              ) : (
                <Button size="sm" icon={ChevronsRight} onClick={() => void computeToEnd()} title="Compute the rest of the mission without waiting for playback">
                  Compute to end
                </Button>
              )}
            </>
          )}
          {mission.complete && run && <span className="hidden md:inline">Fully computed</span>}
        </span>
      </div>
      <RangeStrip playback={mission} />
      <Confirm
        open={stop}
        onClose={() => setStop(false)}
        onConfirm={() => void command("stop")}
        title="Stop this run?"
        body={`The run ends at ${met(mission.t)} and is stored as stopped. It cannot be continued, but you can launch the scenario again.`}
        action="Stop run"
      />
    </section>
  );
}
