"use client";
import { ChartLine, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { api } from "@/lib/api";
import { mission, useMission } from "@/lib/mission";
import { evaluate, missionOfSource, type Flight, type Mission, type Result } from "@/lib/missions";
import { usePlayback } from "@/lib/playback";
import { useProgress } from "@/lib/progress";
import { useApi } from "@/lib/use-api";
import { cx, LinkButton } from "../ui/basic";
import { Debrief } from "../missions/debrief";

/**
 * Judges a mission flight once it is computed and has been watched to its end, and counts it a single time.
 * The verdict uses the metrics and the outcome that the engine stored with the run.
 */
export function useReview(): { m: Mission; result: Result } | null {
  const run = useMission((s) => s.run);
  const commands = useMission((s) => s.commands);
  const presets = useApi("presets", api.presets, 1e9);
  const end = usePlayback(mission, (p) => p.atEnd && p.history.rows > 0);
  const m = missionOfSource(run?.source);
  const found = useMemo(() => {
    if (!m || !end || !run?.outcome || !run.metrics || !presets.data || !mission.config) return null;
    const flight: Flight = { config: mission.config, history: mission.history, metrics: run.metrics, outcome: run.outcome, reasons: run.outcome_reasons, commands };
    return { m, flight, result: evaluate(m, flight, presets.data) };
  }, [m, end, run, commands, presets.data]);
  const id = run?.id;
  useEffect(() => {
    if (found && id) useProgress.getState().record(found.m.id, id, found.result, found.flight);
  }, [found, id]);
  return found;
}

export function Review({ m, result, onClose, className }: { m: Mission; result: Result; onClose?: () => void; className?: string }) {
  const id = useMission((s) => s.run?.id);
  const news = useProgress((s) => (s.news && s.news.run === id ? s.news : null));
  return (
    <section data-ui aria-label="Flight review" className={cx("over review-in overflow-auto px-5 py-4", className)}>
      {onClose && (
        <button type="button" aria-label="Close the review" onClick={onClose} className="float-right -mr-1.5 rounded-sm p-1.5 text-ink-3 hover:bg-surface-2 hover:text-ink">
          <X size={16} aria-hidden />
        </button>
      )}
      <Debrief m={m} result={result} news={news}>
        <LinkButton href="/analysis" icon={ChartLine}>
          Analyse the flight
        </LinkButton>
      </Debrief>
    </section>
  );
}
