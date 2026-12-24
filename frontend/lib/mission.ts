"use client";
/** The current mission: one stored run, its buffered history and the operator actions on it. */
import { toast } from "sonner";
import { create } from "zustand";
import { api, ApiError, type CommandResult } from "./api";
import { History } from "./history";
import { Playback } from "./playback";
import type { Algorithm, EngineStatus, HistoryHeader, OperatorCommand, RunSummary, Scenario } from "./types";

export const mission = new Playback();

interface MissionState {
  run: RunSummary | null;
  status: EngineStatus | null;
  commands: OperatorCommand[];
  loading: boolean;
  /** Computing to the end without waiting for the playhead. */
  rushing: boolean;
  error: string | null;
  /** Scenario being edited in Mission Control. It becomes a run on launch. */
  draft: Scenario | null;
  draftSource: string;
  setDraft: (c: Scenario, source?: string) => void;
  patchDraft: (fn: (c: Scenario) => void) => void;
  launch: (config: Scenario, name?: string, source?: string) => Promise<string | null>;
  open: (id: string, at?: "start" | "end") => Promise<boolean>;
  close: () => void;
  toggle: () => void;
  stepBy: (dir: 1 | -1) => Promise<void>;
  reset: () => void;
  computeToEnd: () => Promise<void>;
  command: (kind: string, params?: Record<string, unknown>) => Promise<void>;
  setGuidance: (a: Algorithm) => Promise<void>;
}

let inflight: Promise<void> | null = null;
/** Changes whenever another run is opened, so late answers are dropped. */
let token = 0;

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

function accept(h: Omit<HistoryHeader, "rows" | "width"> | CommandResult) {
  mission.meta = h.meta;
  mission.events = h.events;
  mission.complete = h.status.done;
  if (h.status.done) mission.duration = Math.max(mission.end, h.status.t);
  useMission.setState((s) => ({ run: h.run ?? s.run, status: h.status, commands: h.commands ?? s.commands, error: null }));
}

/** Ask the engine for the next stretch of the mission. Only one request runs at a time. */
function fetchMore(seconds: number): Promise<void> {
  if (inflight) return inflight;
  const run = useMission.getState().run;
  if (!run || mission.complete) return Promise.resolve();
  const mine = token;
  inflight = (async () => {
    try {
      const after = mission.history.rows ? mission.end : null;
      const { header, data } = await api.advance(run.id, seconds, after);
      if (mine !== token) return;
      mission.history.append(data);
      accept(header);
      mission.notify();
      if (header.status.halted) {
        mission.pause();
        toast.warning("Run paused by the constraint policy", { description: header.status.halted });
      }
    } catch (e) {
      if (mine !== token) return;
      mission.pause();
      useMission.setState({ error: message(e), rushing: false });
      toast.error("The run stopped receiving data", { description: message(e) });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function buffer() {
  const halted = useMission.getState().status?.halted;
  if (mission.complete || inflight || halted) return;
  const rate = Math.max(1, mission.rate);
  // Keep about three seconds of wall time ahead. A command recomputes from the playhead, so more would be wasted.
  if (mission.end - mission.t < rate * 3) void fetchMore(Math.min(3000, Math.max(60, rate * 5)));
}
mission.onAdvance = buffer;

export const useMission = create<MissionState>((set, get) => ({
  run: null,
  status: null,
  commands: [],
  loading: false,
  rushing: false,
  error: null,
  draft: null,
  draftSource: "",

  setDraft: (draft, draftSource = "") => set({ draft: structuredClone(draft), draftSource }),
  patchDraft: (fn) => {
    const d = get().draft;
    if (!d) return;
    const next = structuredClone(d);
    fn(next);
    set({ draft: next });
  },

  launch: async (config, name = "", source = "") => {
    const mine = ++token;
    set({ loading: true, error: null, rushing: false });
    mission.pause();
    try {
      const run = await api.createRun(config, name, source);
      if (mine !== token) return null;
      mission.load({
        history: new History(), meta: run.meta, config: run.config, duration: run.duration_s, complete: false, t: 0,
      });
      set({ run, status: null, commands: [], loading: false });
      await fetchMore(180);
      if (mine === token) mission.play();
      return run.id;
    } catch (e) {
      if (mine === token) set({ loading: false, error: message(e) });
      toast.error("The run could not start", { description: message(e) });
      return null;
    }
  },

  open: async (id, at = "start") => {
    if (get().run?.id === id && mission.history.rows) return true;
    const mine = ++token;
    set({ loading: true, error: null, rushing: false });
    mission.pause();
    try {
      const [detail, { header, data }] = await Promise.all([api.run(id), api.history(id)]);
      if (mine !== token) return false;
      const done = header.status.done;
      const history = History.from(data);
      mission.load({
        history, meta: header.meta, config: detail.config, events: header.events, complete: done,
        duration: done ? Math.max(history.end, header.status.t) : detail.duration_s,
        t: at === "end" ? history.end : 0,
      });
      set({ run: detail, status: header.status, commands: header.commands ?? [], loading: false, draft: structuredClone(detail.config), draftSource: detail.source });
      if (!history.rows) await fetchMore(180);
      return true;
    } catch (e) {
      if (mine !== token) return false;
      const gone = e instanceof ApiError && e.status === 404;
      set({ loading: false, error: gone ? null : message(e) });
      toast.error(gone ? "That run no longer exists" : "The run could not be opened", { description: gone ? undefined : message(e) });
      return false;
    }
  },

  close: () => {
    token++;
    mission.load({ history: new History(), meta: null, config: null, duration: 0, complete: true });
    set({ run: null, status: null, commands: [], loading: false, rushing: false, error: null });
  },

  toggle: () => {
    if (!get().run) return;
    if (mission.playing) mission.pause();
    else {
      mission.play();
      buffer();
    }
  },

  stepBy: async (dir) => {
    if (!get().run) return;
    mission.pause();
    const h = mission.history;
    const i = h.index(mission.t);
    if (dir > 0 && i >= h.rows - 1) await fetchMore(60);
    const j = Math.min(h.rows - 1, Math.max(0, i + dir));
    if (j >= 0) mission.seek(h.at("t", j));
  },

  reset: () => {
    mission.pause();
    mission.seek(0);
  },

  computeToEnd: async () => {
    const mine = token;
    set({ rushing: true });
    while (!mission.complete && mine === token && get().rushing && !get().status?.halted) {
      const before = mission.end;
      await fetchMore(6000);
      if (get().error || mission.end === before) break;
    }
    if (mine === token) set({ rushing: false });
  },

  command: async (kind, params = {}) => {
    const run = get().run;
    if (!run) return;
    set({ rushing: false });
    const playing = mission.playing;
    mission.pause();
    while (inflight) await inflight;
    const mine = token;
    try {
      const r = await api.command(run.id, kind, params, mission.t);
      if (mine !== token) return;
      mission.history.truncate(r.truncate_from);
      mission.duration = run.duration_s;
      accept(r);
      mission.t = Math.min(mission.t, Math.max(mission.end, 0));
      mission.notify();
      if (!r.status.done) await fetchMore(60);
      if (playing || kind === "abort" || kind === "acknowledge") mission.play();
    } catch (e) {
      toast.error("The command was not accepted", { description: message(e) });
    }
  },

  setGuidance: (algorithm) => get().command("set_guidance", { algorithm }),
}));
