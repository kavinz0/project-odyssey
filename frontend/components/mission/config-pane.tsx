"use client";
import { Play, RotateCcw, Save, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useScenarioCheck } from "@/lib/hooks";
import { PHASE } from "@/lib/columns";
import { ALGORITHM } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { usePlayback } from "@/lib/playback";
import type { Algorithm, Scenario } from "@/lib/types";
import { refresh, useApi } from "@/lib/use-api";
import { Button, Confirm, PaneHeader, Section, Select, Switch } from "../ui/basic";
import { Field } from "../ui/fields";
import {
  GuidanceForm, LimitsForm, NavigationForm, ObjectiveForm, OrbitForm, PropagationForm, RelativeForm, SimulationForm, SpacecraftForm,
} from "./config-forms";

/** Commands that act on the running engine at the playhead. */
export function LiveControls() {
  const status = useMission((s) => s.status);
  const config = usePlayback(mission, (p) => p.config);
  const ended = usePlayback(mission, (p) => p.atEnd);
  const aborted = usePlayback(mission, (p) => p.phase === PHASE.aborted);
  const command = useMission.getState().command;
  const [confirm, setConfirm] = useState(false);
  if (!status || !config || config.objective === "free_drift") return null;
  if (ended && status.done) return null;
  return (
    <Section title="Live commands">
      <div className="grid gap-2">
        <Field label="Control law">
          <Select<Algorithm>
            label="Control law of the running mission"
            value={status.algorithm}
            options={Object.entries(ALGORITHM).map(([value, label]) => ({ value: value as Algorithm, label }))}
            onChange={(v) => void useMission.getState().setGuidance(v)}
          />
        </Field>
        <Field label="Sensor noise">
          <Select
            label="Sensor noise of the running mission"
            value={String(status.noise_scale)}
            options={["0.5", "1", "2", "5", "10"].map((v) => ({ value: v, label: `${v}× nominal` }))}
            onChange={(v) => void command("set_noise_scale", { scale: Number(v) })}
          />
        </Field>
        <div className="grid grid-cols-2 gap-1.5">
          <Button size="sm" onClick={() => void command("sensor_outage", { duration_s: 60 })} title="No measurements for one minute of mission time">
            Sensor outage, 60 s
          </Button>
          <Button size="sm" variant="danger" disabled={aborted} onClick={() => setConfirm(true)}>
            Abort approach
          </Button>
        </div>
        <p className="text-sm text-ink-3">Applied at the playhead. Everything after it is computed again.</p>
      </div>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => void command("abort")}
        title="Abort the approach?"
        body="The chaser backs away from the target and the run ends as aborted. The part after the playhead is replaced."
        action="Abort approach"
      />
    </Section>
  );
}

export function ConfigPane({ onLaunch }: { onLaunch?: () => void }) {
  const draft = useMission((s) => s.draft);
  const source = useMission((s) => s.draftSource);
  const loading = useMission((s) => s.loading);
  const { setDraft, patchDraft: patch, launch } = useMission.getState();
  const running = usePlayback(mission, (p) => p.config);
  const presets = useApi("presets", api.presets, 1e9);
  const saved = useApi("scenarios", api.scenarios);
  const check = useScenarioCheck(draft);
  const [advanced, setAdvanced] = useState(false);

  useEffect(() => {
    if (!useMission.getState().draft && presets.data?.[0]) setDraft(presets.data[0].config, `preset:${presets.data[0].id}`);
  }, [presets.data, setDraft]);

  const changed = useMemo(() => !!draft && !!running && JSON.stringify(draft) !== JSON.stringify(running), [draft, running]);
  const origin = useMemo(() => {
    const [kind, id] = source.split(":");
    return kind === "preset" ? presets.data?.find((p) => p.id === id)?.config : kind === "scenario" ? saved.data?.find((s) => s.id === id)?.config : undefined;
  }, [source, presets.data, saved.data]);
  const edited = !!origin && JSON.stringify(origin) !== JSON.stringify(draft);

  if (!draft)
    return (
      <div className="pane flex h-full flex-col">
        <PaneHeader title="Configuration" />
        <div className="grid gap-2 p-3">
          {presets.error ? <p className="text-ink-2">{presets.error.message}</p> : [...Array(8)].map((_, i) => <div key={i} className="skeleton h-7" />)}
        </div>
      </div>
    );

  const f = { c: draft, patch, check, advanced };
  const pick = (v: string) => {
    const [kind, id] = v.split(":");
    const c: Scenario | undefined = kind === "preset" ? presets.data?.find((p) => p.id === id)?.config : saved.data?.find((s) => s.id === id)?.config;
    if (c) setDraft(c, v);
  };
  const options = [
    ...(presets.data ?? []).map((p) => ({ value: `preset:${p.id}`, label: p.config.name, hint: "Example" })),
    ...(saved.data ?? []).map((s) => ({ value: `scenario:${s.id}`, label: s.name, hint: "Saved" })),
  ];
  const known = options.some((o) => o.value === source);
  return (
    <div className="pane flex h-full flex-col">
      <PaneHeader title="Configuration">
        <Link href="/lab/scenarios" title="Open the scenario builder" aria-label="Open the scenario builder" className="rounded-sm p-1.5 text-ink-2 hover:bg-surface-2 hover:text-ink">
          <SlidersHorizontal size={14} aria-hidden />
        </Link>
      </PaneHeader>
      <div className="min-h-0 flex-1 overflow-auto">
        <LiveControls />
        <Section title="Scenario">
          <div className="grid gap-2">
            <Select label="Scenario" value={known ? source : undefined} placeholder={draft.name} options={options} onChange={pick} />
            {draft.description && <p className="text-sm text-ink-3">{draft.description}</p>}
            <ObjectiveForm {...f} />
            <Switch label="Show every setting" checked={advanced} onChange={setAdvanced} />
          </div>
        </Section>
        <Section title="Spacecraft">
          <SpacecraftForm {...f} />
        </Section>
        <Section title="Guidance">
          <GuidanceForm {...f} />
        </Section>
        <Section title="Navigation">
          <NavigationForm {...f} />
        </Section>
        <Section title="Target orbit" defaultOpen={false}>
          <OrbitForm {...f} />
        </Section>
        <Section title="Relative start" defaultOpen={false}>
          <RelativeForm {...f} />
        </Section>
        <Section title="Propagation" defaultOpen={false}>
          <PropagationForm {...f} />
        </Section>
        <Section title="Limits" defaultOpen={false}>
          <LimitsForm {...f} />
        </Section>
        <Section title="Simulation" defaultOpen={false}>
          <SimulationForm {...f} />
        </Section>
      </div>
      <div className="grid shrink-0 gap-2 border-t p-3">
        {check.problems.length > 0 && (
          <ul className="grid gap-1 text-sm text-[#ff9a9f]" role="alert">
            {check.problems.slice(0, 3).map((p) => (
              <li key={p.path + p.message}>{p.message}</li>
            ))}
          </ul>
        )}
        {!check.problems.length && check.advisories.length > 0 && (
          <ul className="grid gap-1 text-sm text-ink-2">
            {check.advisories.slice(0, 2).map((a) => (
              <li key={a} className="border-l-2 border-limit pl-2">
                {a}
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-1.5">
          <Button
            variant="primary"
            icon={Play}
            className="flex-1"
            disabled={loading || check.problems.length > 0}
            onClick={() => {
              onLaunch?.();
              void launch(draft, draft.name, source).then(() => refresh("runs", "overview"));
            }}
          >
            {loading ? "Starting" : running ? (changed ? "Launch with changes" : "Launch again") : "Launch"}
          </Button>
          {edited && (
            <>
              <Button icon={RotateCcw} aria-label="Undo changes to the scenario" title="Undo changes to the scenario" className="px-2" onClick={() => origin && setDraft(origin, source)} />
              <Button
                icon={Save}
                aria-label="Save as a scenario"
                title="Save as a scenario"
                className="px-2"
                disabled={check.problems.length > 0}
                onClick={async () => {
                  try {
                    const own = source.startsWith("scenario:");
                    const s = own ? await api.updateScenario(source.slice(9), draft) : await api.createScenario({ ...draft, name: `${draft.name}, edited`.slice(0, 120) });
                    refresh("scenarios", "overview");
                    setDraft(s.config, `scenario:${s.id}`);
                    toast.success(own ? "Scenario saved" : `Saved as "${s.name}"`);
                  } catch (e) {
                    toast.error("The scenario was not saved", { description: (e as Error).message });
                  }
                }}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
