import { useCallback, useSyncExternalStore } from "react";
import { PHASE } from "./columns";
import { History } from "./history";
import type { Meta, MissionEvent, Scenario } from "./types";

export type Speed = number | "auto";
export const SPEEDS: Speed[] = ["auto", 1, 5, 10, 25, 50, 100, 250, 500];

/** Rates used by the automatic speed: quick through long coasts, slow where the docking is decided. */
const AUTO: Record<number, number> = {
  [PHASE.inactive]: 20,
  [PHASE.initializing]: 10,
  [PHASE.rendezvous]: 100,
  [PHASE.stationKeeping]: 40,
  [PHASE.approach]: 25,
  [PHASE.alignment]: 10,
  [PHASE.validation]: 8,
  [PHASE.completed]: 5,
  [PHASE.aborted]: 10,
  [PHASE.failed]: 5,
};

/**
 * One playhead over one history. Simulated time advances by wall time times speed; it never changes the physics.
 * Two notification channels: `frame` for everything drawn on a canvas, `subscribe` for React at about 8 Hz.
 */
/** A single orbit has only the first group; a run has everything. */
export type PlaybackMeta = Pick<Meta, "jd0" | "sun_eci" | "earth_angle0" | "mean_motion" | "period"> & Partial<Meta>;

export class Playback {
  history = new History();
  meta: PlaybackMeta | null = null;
  config: Scenario | null = null;
  events: MissionEvent[] = [];
  t = 0;
  playing = false;
  speed: Speed = "auto";
  /** Effective rate this frame; 0 while waiting for the engine. */
  rate = 0;
  waiting = false;
  /** Length of the timeline. */
  duration = 0;
  /** True when no more samples will arrive. */
  complete = true;
  loop = false;
  /** Name of the first spacecraft in the 3D view. */
  targetName = "Target";
  /** Called every frame while playing, for buffering. */
  onAdvance: (() => void) | null = null;
  onEnd: (() => void) | null = null;

  /** Incremented on every React-visible change. */
  tick = 0;
  private subs = new Set<() => void>();
  private frames = new Set<() => void>();
  private raf = 0;
  private last = 0;
  private lastNotify = 0;

  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  };
  onFrame(fn: () => void): () => void {
    this.frames.add(fn);
    return () => void this.frames.delete(fn);
  }
  notify(): void {
    this.tick++;
    this.lastNotify = performance.now();
    this.subs.forEach((f) => f());
    this.frames.forEach((f) => f());
  }

  load(o: { history: History; meta: PlaybackMeta | null; config: Scenario | null; duration: number; complete: boolean; events?: MissionEvent[]; t?: number }): void {
    this.pause();
    this.history = o.history;
    this.meta = o.meta;
    this.config = o.config;
    this.events = o.events ?? [];
    this.duration = o.duration;
    this.complete = o.complete;
    this.t = o.t ?? o.history.start;
    this.notify();
  }

  get phase(): number {
    const i = this.history.index(this.t);
    return i < 0 ? PHASE.inactive : this.history.at("phase", i);
  }

  /** The last time that can be shown now. */
  get end(): number {
    return this.history.end;
  }

  get atEnd(): boolean {
    return this.complete && this.t >= this.end - 1e-6;
  }

  get autoRate(): number {
    if (!this.meta) return 100;
    const p = this.phase;
    if (Number.isFinite(p) && AUTO[p] !== undefined && p !== PHASE.inactive) return AUTO[p];
    // Free drift: about 45 s for the whole run.
    return Math.max(1, this.duration / 45);
  }

  play(): void {
    if (this.playing) return;
    if (this.atEnd) this.t = this.history.start;
    this.playing = true;
    this.last = performance.now();
    this.notify();
    this.raf = requestAnimationFrame(this.step);
  }

  pause(): void {
    cancelAnimationFrame(this.raf);
    if (!this.playing && !this.waiting) return;
    this.playing = false;
    this.waiting = false;
    this.rate = 0;
    this.notify();
  }

  setSpeed(s: Speed): void {
    this.speed = s;
    this.notify();
  }

  seek(t: number): void {
    this.t = Math.min(Math.max(t, this.history.start), this.end);
    this.notify();
  }

  private step = (now: number) => {
    if (!this.playing) return;
    // A background tab must not jump ahead when it returns.
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.rate = this.speed === "auto" ? this.autoRate : this.speed;
    const next = this.t + dt * this.rate;
    const end = this.end;
    this.waiting = false;
    if (next >= end) {
      this.t = end;
      if (this.complete) {
        if (this.loop) this.t = this.history.start;
        else {
          this.playing = false;
          this.rate = 0;
          this.notify();
          this.onEnd?.();
          return;
        }
      } else {
        this.waiting = true;
      }
    } else {
      this.t = next;
    }
    this.onAdvance?.();
    if (now - this.lastNotify > 120) this.notify();
    else this.frames.forEach((f) => f());
    this.raf = requestAnimationFrame(this.step);
  };
}

/** Re-render about 8 times per second while playing, and on every seek or change. */
export function useTick(p: Playback): number {
  return useSyncExternalStore(
    p.subscribe,
    useCallback(() => p.tick, [p]),
    () => 0,
  );
}

/** Subscribe to one value of the playback, re-rendering only when it changes. */
export function usePlayback<T extends string | number | boolean | null | object>(p: Playback, pick: (p: Playback) => T): T {
  return useSyncExternalStore(
    p.subscribe,
    () => pick(p),
    () => pick(p),
  );
}
