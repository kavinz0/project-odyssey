"use client";
import { useEffect, useState } from "react";
import { api, type RunDetail } from "./api";
import { History } from "./history";
import type { Playback } from "./playback";
import type { EngineStatus, OperatorCommand } from "./types";

export interface Recording {
  run: RunDetail;
  status: EngineStatus;
  commands: OperatorCommand[];
  history: History;
}

/** Finished runs never change, so the last few are kept. A run that can still grow is always read again. */
const kept = new Map<string, Recording>();

export async function loadRecording(id: string, signal?: AbortSignal): Promise<Recording> {
  const old = kept.get(id);
  if (old) return old;
  const [run, { header, data }] = await Promise.all([api.run(id), api.history(id, signal)]);
  const rec = { run: { ...run, meta: header.meta, events: header.events }, status: header.status, commands: header.commands ?? [], history: History.from(data) };
  if (header.status.done) {
    kept.set(id, rec);
    if (kept.size > 6) kept.delete(kept.keys().next().value!);
  }
  return rec;
}
export const forgetRecording = (id: string) => kept.delete(id);

/** Loads a stored run into its own player, apart from the current mission. */
export function useRecording(id: string | null, into?: Playback, at?: (r: Recording) => number) {
  const [state, setState] = useState<{ id: string | null; data: Recording | null; error: Error | null }>({ id: null, data: null, error: null });
  useEffect(() => {
    if (!id) return;
    const ctl = new AbortController();
    loadRecording(id, ctl.signal).then(
      (data) => {
        if (ctl.signal.aborted) return;
        into?.load({
          history: data.history, meta: data.run.meta, config: data.run.config, events: data.run.events,
          duration: data.history.end, complete: true, t: at?.(data),
        });
        setState({ id, data, error: null });
      },
      (error: Error) => !ctl.signal.aborted && setState({ id, data: null, error }),
    );
    return () => {
      ctl.abort();
      into?.pause();
    };
    // `at` only picks the first position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, into]);
  const current = state.id === id;
  return { data: current ? state.data : null, error: current ? state.error : null, loading: !!id && !current };
}
