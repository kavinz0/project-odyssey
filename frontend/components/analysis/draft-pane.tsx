"use client";
import { Play } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useScenarioCheck, type Check } from "@/lib/hooks";
import { mission, useMission } from "@/lib/mission";
import { usePlayback } from "@/lib/playback";
import type { Scenario } from "@/lib/types";
import { refresh, useApi } from "@/lib/use-api";
import { LiveControls } from "../mission/config-pane";
import { Button, PaneHeader, Section } from "../ui/basic";

/** Part of the scenario draft with a launch button. The draft is the same one Mission Control edits. */
export function DraftPane({ title, sections, live = true }: { title: string; live?: boolean; sections: { title: string; body: (f: { c: Scenario; patch: (fn: (c: Scenario) => void) => void; check: Check; advanced: boolean }) => ReactNode }[] }) {
  const draft = useMission((s) => s.draft);
  const source = useMission((s) => s.draftSource);
  const loading = useMission((s) => s.loading);
  const { patchDraft: patch, setDraft, launch } = useMission.getState();
  const running = usePlayback(mission, (p) => p.config);
  const presets = useApi("presets", api.presets, 1e9);
  const check = useScenarioCheck(draft);
  useEffect(() => {
    if (!useMission.getState().draft && presets.data?.[0]) setDraft(presets.data[0].config, `preset:${presets.data[0].id}`);
  }, [presets.data, setDraft]);
  const changed = !!draft && !!running && JSON.stringify(draft) !== JSON.stringify(running);
  return (
    <div className="flex h-full flex-col">
      <PaneHeader title={title} />
      <div className="min-h-0 flex-1 overflow-auto">
        {live && <LiveControls />}
        {!draft ? (
          <div className="grid gap-2 p-3">{[...Array(6)].map((_, i) => <div key={i} className="skeleton h-7" />)}</div>
        ) : (
          sections.map((s) => (
            <Section key={s.title} title={s.title}>
              {s.body({ c: draft, patch, check, advanced: true })}
            </Section>
          ))
        )}
      </div>
      {draft && (
        <div className="grid shrink-0 gap-2 border-t p-3">
          {check.problems.length > 0 && (
            <ul className="grid gap-1 text-sm text-[#ff9a9f]" role="alert">
              {check.problems.slice(0, 3).map((p) => (
                <li key={p.path + p.message}>{p.message}</li>
              ))}
            </ul>
          )}
          <Button variant="primary" icon={Play} disabled={loading || check.problems.length > 0} onClick={() => void launch(draft, draft.name, source).then(() => refresh("runs", "overview"))}>
            {loading ? "Starting" : changed ? "Run with these settings" : "Run again"}
          </Button>
        </div>
      )}
    </div>
  );
}
