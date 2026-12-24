"use client";
import { Pause, Play, RotateCcw } from "lucide-react";
import { met } from "@/lib/format";
import { useTick, type Playback } from "@/lib/playback";
import { cx, IconButton } from "./basic";
import { SpeedSelect } from "../mission/transport";

/** Small play bar for a recording that is not the current mission. */
export function Player({ playback: p, className }: { playback: Playback; className?: string }) {
  useTick(p);
  const ready = p.history.rows > 1;
  return (
    <div className={cx("flex h-10 shrink-0 items-center gap-2 border-t bg-bg-2 px-3", className)} role="group" aria-label="Playback">
      <IconButton icon={RotateCcw} label="Back to the start" disabled={!ready} onClick={() => p.seek(p.history.start)} />
      <IconButton icon={p.playing ? Pause : Play} label={p.playing ? "Pause" : "Play"} disabled={!ready} onClick={() => (p.playing ? p.pause() : p.play())} />
      <SpeedSelect value={p.speed} onChange={(s) => p.setSpeed(s)} />
      <input
        type="range"
        aria-label="Time"
        aria-valuetext={met(p.t)}
        disabled={!ready}
        min={ready ? p.history.start : 0}
        max={ready ? p.end : 1}
        step="any"
        value={p.t}
        onChange={(e) => p.seek(Number(e.target.value))}
        className="slider min-w-20 flex-1"
      />
      <span className="num whitespace-nowrap">
        {met(p.t)} <span className="text-ink-3 max-sm:hidden">/ {met(p.end)}</span>
      </span>
    </div>
  );
}
