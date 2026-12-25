"use client";
import { ChevronsRight, LoaderCircle, Pause, Play, RotateCcw, SkipForward, Square, StepBack, StepForward } from "lucide-react";
import { useState } from "react";
import { met, utc } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { SPEEDS, useTick, type Speed } from "@/lib/playback";
import { useEngineering } from "@/lib/settings";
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

/** Play controls and the timeline of the current mission. Guided mode leaves out what only an engineer needs. */
export function Transport({ compact }: { compact?: boolean }) {
  useTick(mission);
  const engineering = useEngineering();
  const run = useMission((s) => s.run);
  const status = useMission((s) => s.status);
  const rushing = useMission((s) => s.rushing);
  const { toggle, stepBy, reset, computeToEnd, command } = useMission.getState();
  const [stop, setStop] = useState(false);
  const halted = status?.halted;
  const waiting = mission.waiting;
  const left = run && !mission.atEnd;
  const share = mission.duration > 0 ? Math.min(1, mission.t / (mission.complete ? mission.end || 1 : mission.duration)) : 0;
  const skip = async () => {
    mission.pause();
    if (!mission.complete) await computeToEnd();
    if (mission.complete) mission.seek(mission.end);
  };
  return (
    <section aria-label="Timeline" className="pane shrink-0 border-t">
      {halted && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b bg-limit/10 px-3 py-1.5">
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
      <div className="flex h-12 items-center gap-0.5 overflow-x-auto pr-3 pl-1.5">
        <IconButton icon={RotateCcw} label="Back to start" side="top" onClick={reset} disabled={!run} />
        {engineering && <IconButton icon={StepBack} label="Step back (,)" side="top" className="max-sm:hidden" onClick={() => void stepBy(-1)} disabled={!run} />}
        <button
          type="button"
          aria-label={mission.playing ? "Pause" : "Play"}
          title={`${mission.playing ? "Pause" : "Play"} (Space)`}
          disabled={!run}
          onClick={toggle}
          className="mx-1 inline-flex h-9 w-12 shrink-0 items-center justify-center rounded-sm bg-primary text-ink transition-colors duration-100 hover:bg-primary-2 disabled:opacity-40"
        >
          {mission.playing ? waiting ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Pause size={16} fill="currentColor" strokeWidth={0} aria-hidden /> : <Play size={16} fill="currentColor" strokeWidth={0} aria-hidden />}
        </button>
        {engineering && (
          <>
            <IconButton icon={StepForward} label="Step forward (.)" side="top" onClick={() => void stepBy(1)} disabled={!run} />
            <IconButton icon={SkipForward} label="Go to the last computed state" side="top" className="max-sm:hidden" onClick={() => mission.seek(mission.end)} disabled={!run} />
            <IconButton icon={Square} size={13} label="Stop the run" side="top" onClick={() => setStop(true)} disabled={!run || !!status?.done} />
          </>
        )}
        <span className="mx-2 flex shrink-0 items-center gap-2">
          <SpeedSelect value={mission.speed} onChange={(s) => mission.setSpeed(s)} />
        </span>
        <span className="num shrink-0 text-md text-ink" title="Simulated mission time">
          {met(mission.t, engineering)}
        </span>
        <span className="num ml-1.5 shrink-0 text-ink-3 max-sm:hidden">/ {met(mission.complete ? mission.end : mission.duration)}</span>
        {run && (
          <span className="num ml-3 hidden shrink-0 text-ink-3 sm:inline" title="Part of the flight that has been shown">
            {Math.round(share * 100)} %
          </span>
        )}
        {engineering && mission.config && <span className="num ml-4 hidden shrink-0 text-ink-3 lg:inline">{utc(mission.config.epoch, mission.t)} UTC</span>}
        <span className="ml-auto flex shrink-0 items-center gap-3 pl-3 text-ink-3">
          {!engineering && <span className="hidden text-sm xl:inline">Educational simulation, not for real spacecraft</span>}
          {engineering && run && !mission.complete && (
            <span className="hidden md:inline">
              Computed to <span className="num text-ink-2">{met(mission.end)}</span>
            </span>
          )}
          {rushing ? (
            <Button size="sm" onClick={() => useMission.setState({ rushing: false })}>
              Stop computing
            </Button>
          ) : (
            <>
              {engineering && run && !mission.complete && (
                <Button size="sm" onClick={() => void computeToEnd()} title="Compute the rest of the mission without waiting for playback">
                  Compute to end
                </Button>
              )}
              {left && (
                <Button size="sm" icon={ChevronsRight} onClick={() => void skip()} aria-label="Skip to the end" title="Compute the rest of the flight and go to its end">
                  <span className="max-sm:hidden">Skip to the end</span>
                  {!engineering && <span className="sm:hidden">Skip</span>}
                </Button>
              )}
            </>
          )}
          {engineering && mission.complete && run && <span className="hidden md:inline">Fully computed</span>}
        </span>
      </div>
      <RangeStrip playback={mission} height={compact ? 48 : engineering ? 72 : 64} />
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
