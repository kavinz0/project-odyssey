"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { History } from "@/lib/history";
import { Playback } from "@/lib/playback";
import type { Scenario } from "@/lib/types";

/** Player for the pictures of starting situations. It holds an unpowered drift computed by the engine, never a stored run. */
export const stage = new Playback();
stage.loop = true;

/** Computes the start of a scenario and shows it. The last picture stays until the new one is there. */
export function useStage(config: Scenario | null, animate: boolean) {
  const [error, setError] = useState<string | null>(null);
  const key = config && JSON.stringify(config);
  useEffect(() => {
    if (!config) return;
    const ctl = new AbortController();
    const id = setTimeout(
      () =>
        api.preview(config, ctl.signal).then(
          ({ header, data }) => {
            const history = History.from(data);
            stage.load({ history, meta: header.meta, config, duration: history.end, complete: true });
            setError(null);
            if (animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) stage.play();
          },
          (e: Error) => !ctl.signal.aborted && setError(e.message),
        ),
      120,
    );
    return () => {
      clearTimeout(id);
      ctl.abort();
      stage.pause();
    };
    // The text of the scenario identifies it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, animate]);
  return error;
}
