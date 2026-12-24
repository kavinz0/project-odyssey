"use client";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "./api";
import { useMission } from "./mission";
import type { Problem, Scenario } from "./types";
import { lastRun } from "./last-run";

/** null while rendering on the server. */
export function useMedia(query: string): boolean | null {
  return useSyncExternalStore(
    (f) => {
      const m = matchMedia(query);
      m.addEventListener("change", f);
      return () => m.removeEventListener("change", f);
    },
    () => matchMedia(query).matches,
    () => null,
  );
}

/** Opens the given run; without one, the last used or the newest stored run when none is loaded. */
export function useEnsureRun(wanted?: string | null): { ready: boolean } {
  const run = useMission((s) => s.run);
  const loading = useMission((s) => s.loading);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!wanted && (run || loading || tried)) return;
    let live = true;
    void (async () => {
      const last = wanted ?? lastRun.get();
      let ok = last ? await useMission.getState().open(last) : false;
      if (!ok && live) {
        const newest = await api.runs().then((r) => r[0], () => undefined);
        if (newest && live) ok = await useMission.getState().open(newest.id);
      }
      if (live) setTried(true);
    })();
    return () => {
      live = false;
    };
    // Runs once per page; later changes of the run come from the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { ready: !!run || tried };
}

export interface Check {
  problems: Problem[];
  advisories: string[];
  checking: boolean;
  /** The scenario these answers belong to; behind the current one for a moment after each change. */
  of: Scenario | null;
  /** Finds the message for a field path such as "orbit.altitude_m". */
  at: (path: string) => string | undefined;
}

/** Asks the engine whether a scenario is valid, shortly after the last change. */
export function useScenarioCheck(c: Scenario | null): Check {
  const [state, setState] = useState<{ problems: Problem[]; advisories: string[]; checking: boolean; of: Scenario | null }>({ problems: [], advisories: [], checking: false, of: null });
  useEffect(() => {
    if (!c) return;
    const ctl = new AbortController();
    const id = setTimeout(async () => {
      setState((s) => ({ ...s, checking: true }));
      try {
        const r = await api.validate(c, ctl.signal);
        setState({ problems: r.problems.map((p) => ({ ...p, message: p.message.charAt(0).toUpperCase() + p.message.slice(1) })), advisories: r.advisories, checking: false, of: c });
      } catch (e) {
        if (!ctl.signal.aborted) setState({ problems: [{ path: "", message: (e as Error).message }], advisories: [], checking: false, of: c });
      }
    }, 250);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [c]);
  return { ...state, at: (path) => state.problems.find((p) => p.path === path || p.path.startsWith(`${path}.`))?.message };
}

/** Latest value in a ref, for callbacks that outlive a render. A layout effect, so that later layout effects see it. */
export function useLatest<T>(v: T) {
  const r = useRef(v);
  useLayoutEffect(() => {
    r.current = v;
  });
  return r;
}
