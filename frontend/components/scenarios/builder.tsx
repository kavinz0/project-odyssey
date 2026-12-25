"use client";
import { ArrowLeft, ArrowRight, Copy, EllipsisVertical, FilePlus, FolderOpen, Play, Save, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { api } from "@/lib/api";
import { ALGORITHM, duration, fixed, grouped, OBJECTIVE, when } from "@/lib/format";
import { History } from "@/lib/history";
import { useScenarioCheck } from "@/lib/hooks";
import { useMission } from "@/lib/mission";
import { Playback, usePlayback } from "@/lib/playback";
import type { Problem, SavedScenario, Scenario } from "@/lib/types";
import { refresh, useApi } from "@/lib/use-api";
import { CHASERS, TARGETS, vehicleId } from "@/lib/vehicles";
import {
  AXIS, GuidanceForm, LimitsForm, NavigationForm, ObjectiveForm, OrbitForm, PropagationForm, RelativeForm, SimulationForm, SpacecraftForm, type FormProps,
} from "../mission/config-forms";
import { ViewportTools } from "../mission/viewport-tools";
import { Viewport } from "../scene/viewport";
import { Button, Confirm, cx, IconButton, Menu, Section, Segmented, Select, Status } from "../ui/basic";
import { TextField } from "../ui/fields";
import { Row, Rows } from "../ui/readout";
import { useBox, Workbench } from "../analysis/workbench";

interface Builder {
  config: Scenario | null;
  /** Saved scenario being edited, or null for a new one. */
  id: string | null;
  /** JSON of the last saved or loaded state. */
  base: string;
  load: (c: Scenario, id: string | null) => void;
  patch: (fn: (c: Scenario) => void) => void;
}

/** Survives a reload and visits to other pages; saving to the database is a separate, explicit step. */
const useBuilder = create<Builder>()(
  persist(
    (set, get) => ({
      config: null,
      id: null,
      base: "",
      load: (c, id) => set({ config: structuredClone(c), id, base: JSON.stringify(c) }),
      patch: (fn) => {
        const c = structuredClone(get().config);
        if (!c) return;
        fn(c);
        set({ config: c });
      },
    }),
    { name: "odyssey.builder", storage: createJSONStorage(() => sessionStorage), partialize: (s) => ({ config: s.config, id: s.id, base: s.base }) as Builder },
  ),
);

const preview = new Playback();
preview.loop = true;

/** Asks the engine for one orbit of unpowered motion after each change. */
function usePreview(c: Scenario | null, valid: boolean) {
  const [error, setError] = useState<string | null>(null);
  // Only these parts change the drift. Editing a gain must not reload the picture.
  const key = c && valid ? JSON.stringify([c.orbit, c.relative, c.epoch, c.dynamics, c.target, c.chaser, c.guidance.hold_distance_m, c.guidance.alignment_distance_m, c.guidance.keep_out_radius_m, c.constraints, c.objective]) : null;
  const now = useRef(c);
  useEffect(() => {
    now.current = c;
  });
  useEffect(() => {
    if (!key) return;
    const ctl = new AbortController();
    const id = setTimeout(async () => {
      try {
        const { header, data } = await api.preview(now.current!, ctl.signal);
        const history = History.from(data);
        const t = Math.min(preview.t, history.end);
        const playing = preview.playing;
        preview.load({ history, meta: header.meta, config: now.current, duration: history.end, complete: true, t });
        if (playing) preview.play();
        setError(null);
      } catch (e) {
        if (!ctl.signal.aborted) setError((e as Error).message);
      }
    }, 30);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [key]);
  useEffect(() => () => preview.pause(), []);
  return error;
}

const STEPS: { key: string; title: string; hint: string; paths: string[]; body: (f: FormProps) => React.ReactNode }[] = [
  {
    key: "spacecraft", title: "Spacecraft", hint: "Choose the two vehicles and what the mission should achieve.", paths: ["objective", "target", "chaser"],
    body: (f) => (
      <>
        <ObjectiveForm {...f} />
        <SpacecraftForm {...f} />
      </>
    ),
  },
  { key: "orbit", title: "Target orbit", hint: "The orbit of the target. The linear relative-motion model needs it to be close to circular.", paths: ["orbit", "epoch"], body: (f) => <OrbitForm {...f} /> },
  { key: "relative", title: "Relative start", hint: "Where the chaser is when the simulation begins, seen from the target.", paths: ["relative"], body: (f) => <RelativeForm {...f} /> },
  { key: "navigation", title: "Navigation", hint: "What the sensor measures, how noisy it is and how the state is estimated.", paths: ["navigation"], body: (f) => <NavigationForm {...f} /> },
  {
    key: "guidance", title: "Guidance and limits", hint: "How the chaser follows its path, and the limits it is checked against.", paths: ["guidance", "constraints", "docking"],
    body: (f) => (
      <>
        <GuidanceForm {...f} />
        <h3 className="mt-3 border-t pt-3 font-medium">Limits</h3>
        <LimitsForm {...f} />
      </>
    ),
  },
  {
    key: "simulation", title: "Simulation", hint: "Numerical method, forces, step size and duration.", paths: ["dynamics", "timing", "seed"],
    body: (f) => (
      <>
        <SimulationForm {...f} />
        <h3 className="mt-3 border-t pt-3 font-medium">Propagation</h3>
        <PropagationForm {...f} />
      </>
    ),
  },
  { key: "review", title: "Review", hint: "Check the scenario, give it a name, then save or launch it.", paths: ["name", "description"], body: (f) => <Review {...f} /> },
];

const belongs = (p: Problem, paths: string[]) => paths.some((k) => p.path === k || p.path.startsWith(`${k}.`));

function Review({ c, patch, check }: FormProps) {
  const period = 2 * Math.PI * Math.sqrt((6378137 + c.orbit.altitude_m) ** 3 / 3.986004418e14);
  const steps = c.timing.duration_s / c.timing.control_step_s;
  const vehicle = CHASERS.find((v) => v.id === vehicleId(CHASERS, c.chaser))?.label ?? "Custom chaser";
  const station = TARGETS.find((v) => v.id === vehicleId(TARGETS, c.target))?.label ?? "Custom target";
  const guided = c.objective !== "free_drift";
  return (
    <>
      <TextField label="Name" value={c.name} maxLength={120} onChange={(v) => patch((d) => void (d.name = v))} error={check.at("name")} />
      <TextField label="Description" multiline maxLength={2000} value={c.description} onChange={(v) => patch((d) => void (d.description = v))} />
      <Rows>
        <Row label="Objective" value={OBJECTIVE[c.objective]} />
        <Row label="Chaser" value={vehicle} />
        <Row label="Target" value={station} />
        {c.objective === "dock" && <Row term="vbar" label="Approach" value={AXIS[c.target.approach_axis]} />}
        <Row term="altitude" label="Altitude" value={grouped(c.orbit.altitude_m / 1000, 1)} unit="km" />
        <Row term="period" label="Orbital period" value={fixed(period / 60, 2)} unit="min" />
        <Row term="distance" label="Start separation" value={grouped(Math.hypot(...c.relative.position_m), 1)} unit="m" />
        {guided && <Row term="controlLaw" label="Control law" value={ALGORITHM[c.guidance.algorithm]} />}
        {guided && <Row term="filter" label="Estimator" value={c.navigation.estimator === "raw" ? "None, raw readings" : c.navigation.sensor === "range_bearing" ? "Extended Kalman filter" : "Kalman filter"} />}
        <Row label="Longest duration" value={duration(c.timing.duration_s)} />
        <Row label="Control steps, at most" value={grouped(steps)} />
        <Row term="seed" label="Random seed" value={String(c.seed)} />
      </Rows>
    </>
  );
}

function SavedList({ current, onOpen }: { current: string | null; onOpen: (s: SavedScenario) => void }) {
  const saved = useApi("scenarios", api.scenarios);
  const [gone, setGone] = useState<SavedScenario | null>(null);
  const list = saved.data ?? [];
  return (
    <Section title="Saved scenarios">
      {saved.data && !list.length && <p className="text-ink-3">None yet. Save this scenario to find it here and in Mission Control.</p>}
      <ul className="-mx-1">
        {list.map((s) => (
          <li key={s.id} className={cx("flex items-center rounded-sm pr-1 hover:bg-surface", s.id === current && "bg-surface")}>
            <button type="button" onClick={() => onOpen(s)} className="min-w-0 flex-1 px-1.5 py-1 text-left">
              <span className="block truncate">{s.name}</span>
              <span className="block text-sm text-ink-3">
                {OBJECTIVE[s.config.objective]}, {when(s.updated)}
              </span>
            </button>
            <Menu
              align="end"
              label={`Options for ${s.name}`}
              trigger={
                <button type="button" aria-label={`Options for ${s.name}`} className="rounded-sm p-1 text-ink-3 hover:bg-surface-2 hover:text-ink">
                  <EllipsisVertical size={14} aria-hidden />
                </button>
              }
              items={[
                { label: "Open", icon: FolderOpen, onSelect: () => onOpen(s) },
                {
                  label: "Duplicate", icon: Copy,
                  onSelect: () =>
                    void api.createScenario({ ...s.config, name: `${s.name}, copy`.slice(0, 120) }).then(
                      () => refresh("scenarios", "overview"),
                      (e: Error) => toast.error("The scenario could not be copied", { description: e.message }),
                    ),
                },
                { label: "Delete", icon: Trash2, onSelect: () => setGone(s) },
              ]}
            />
          </li>
        ))}
      </ul>
      <Confirm
        open={!!gone}
        onClose={() => setGone(null)}
        title="Delete this scenario?"
        body={`"${gone?.name}" is removed from the saved scenarios. Runs made from it keep their own copy of the settings.`}
        action="Delete scenario"
        onConfirm={() => {
          const s = gone!;
          void api.deleteScenario(s.id).then(
            () => {
              if (useBuilder.getState().id === s.id) useBuilder.setState({ id: null, base: "" });
              refresh("scenarios", "overview");
              toast.success("Scenario deleted");
            },
            (e: Error) => toast.error("The scenario could not be deleted", { description: e.message }),
          );
        }}
      />
    </Section>
  );
}

export function ScenarioBuilder() {
  const router = useRouter();
  const wanted = useSearchParams().get("open");
  const { config: c, id, base, load, patch } = useBuilder();
  const presets = useApi("presets", api.presets, 1e9);
  const saved = useApi("scenarios", api.scenarios);
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<"basic" | "advanced">("basic");
  const [busy, setBusy] = useState(false);
  const check = useScenarioCheck(c);
  const valid = !!c && check.problems.length === 0;
  const error = usePreview(c, valid && check.of === c);
  const box = useBox();
  const top = useRef<HTMLDivElement>(null);
  const has = usePlayback(preview, (p) => p.history.rows > 0);

  // A link to one scenario wins over the draft; without either, the first example is the starting point.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (wanted && saved.data && opened.current !== wanted) {
      opened.current = wanted;
      const s = saved.data.find((x) => x.id === wanted);
      if (s) load(s.config, s.id);
      else toast.error("That scenario no longer exists");
    } else if (!wanted && !useBuilder.getState().config && presets.data?.[0]) load(presets.data[0].config, null);
  }, [wanted, saved.data, presets.data, load]);

  const changed = useMemo(() => !!c && JSON.stringify(c) !== base, [c, base]);
  const go = (i: number) => {
    setStep(Math.max(0, Math.min(STEPS.length - 1, i)));
    top.current?.scrollTo({ top: 0 });
  };
  const save = async (copy = false) => {
    if (!c) return;
    setBusy(true);
    try {
      const s = id && !copy ? await api.updateScenario(id, c) : await api.createScenario(copy ? { ...c, name: `${c.name}, copy`.slice(0, 120) } : c);
      load(s.config, s.id);
      opened.current = s.id;
      router.replace(`/lab/scenarios?open=${s.id}`, { scroll: false });
      refresh("scenarios", "overview");
      toast.success(copy ? `Saved as "${s.name}"` : "Scenario saved");
    } catch (e) {
      toast.error("The scenario could not be saved", { description: (e as Error).message });
    }
    setBusy(false);
  };
  const launch = () => {
    if (!c) return;
    const m = useMission.getState();
    const source = id ? `scenario:${id}` : "";
    m.setDraft(c, source);
    router.push("/flight");
    void m.launch(c, c.name, source).then(() => refresh("runs", "overview"));
  };
  const open = (cfg: Scenario, key: string | null) => {
    load(cfg, key);
    opened.current = key;
    router.replace(key ? `/lab/scenarios?open=${key}` : "/lab/scenarios", { scroll: false });
    go(0);
  };

  const s = STEPS[step];
  const trouble = (i: number) => check.problems.filter((p) => belongs(p, STEPS[i].paths)).length;
  const other = check.problems.filter((p) => !STEPS.some((x) => belongs(p, x.paths)));

  const steps = (
    <>
      <nav aria-label="Scenario steps" className="border-b py-1.5">
        <ol>
          {STEPS.map((x, i) => {
            const n = trouble(i);
            return (
              <li key={x.key}>
                <button
                  type="button"
                  aria-current={i === step ? "step" : undefined}
                  onClick={() => go(i)}
                  className={cx("relative flex h-8 w-full items-center gap-2.5 px-3 text-left", i === step ? "bg-surface text-ink before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-chaser" : "text-ink-2 hover:bg-surface hover:text-ink")}
                >
                  <span className="num w-3 text-ink-3">{i + 1}</span>
                  <span className="flex-1">{x.title}</span>
                  {n > 0 && <Status tone="fail">{n}</Status>}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <Section title="Start from">
        <Select
          label="Example to start from"
          value={undefined}
          placeholder="Choose an example"
          options={(presets.data ?? []).map((p) => ({ value: p.id, label: p.config.name }))}
          onChange={(v) => {
            const p = presets.data?.find((x) => x.id === v);
            if (p) open({ ...p.config, name: p.config.name }, null);
          }}
        />
      </Section>
      <SavedList current={id} onOpen={(x) => open(x.config, x.id)} />
    </>
  );

  return (
    <Workbench
      id="scenarios"
      title="Scenario Builder"
      timeline={false}
      bar={
        c && (
          <>
            <span className="max-w-60 truncate text-ink-2" title={c.name}>
              {c.name}
            </span>
            <span className="text-sm text-ink-3">{!id ? "Not saved" : changed ? "Unsaved changes" : "Saved"}</span>
            <span className="hidden flex-1 md:block" />
            <Segmented label="Settings shown" value={mode} onChange={setMode} options={[{ value: "basic", label: "Basic" }, { value: "advanced", label: "Advanced" }]} />
            <Button icon={Save} disabled={busy || !valid || (!!id && !changed)} onClick={() => void save()}>
              Save
            </Button>
            {id && <IconButton icon={FilePlus} label="Save as a new scenario" disabled={busy || !valid} onClick={() => void save(true)} />}
            <Button variant="primary" icon={Play} disabled={!valid} onClick={launch}>
              Launch
            </Button>
          </>
        )
      }
      left={{ title: "Steps and saved scenarios", body: steps, size: 260 }}
    >
      {!c ? (
        <div className="grid h-full grid-cols-2 gap-4 p-4">
          {presets.error ? <p className="text-ink-2">{presets.error.message}</p> : [...Array(2)].map((_, i) => <div key={i} className="skeleton" />)}
        </div>
      ) : (
        <div className="flex h-full flex-col lg:flex-row">
          <div className="pane order-2 flex min-h-0 flex-col lg:order-1 lg:w-104 lg:shrink-0 lg:border-r">
            <div ref={top} className="min-h-0 flex-1 overflow-auto p-4">
              <h2 className="text-md">
                {s.title}
                <span className="ml-2 text-sm font-normal text-ink-3">
                  Step {step + 1} of {STEPS.length}
                </span>
              </h2>
              <p className="mt-1 mb-4 text-ink-2">{s.hint}</p>
              <div className="grid gap-3">{s.body({ c, patch, check, advanced: mode === "advanced" })}</div>
            </div>
            <div className="border-t p-3">
              {(check.problems.length > 0 || check.advisories.length > 0) && (
                <ul className="mb-3 grid max-h-32 gap-1 overflow-auto text-sm" aria-live="polite">
                  {check.problems.map((p) => {
                    const at = STEPS.findIndex((x) => belongs(p, x.paths));
                    return (
                      <li key={p.path + p.message} className="border-l-2 border-fail pl-2 text-[#ff9a9f]">
                        {p.message}
                        {at >= 0 && at !== step && (
                          <button type="button" onClick={() => go(at)} className="ml-1.5 underline underline-offset-2">
                            Go to {STEPS[at].title.toLowerCase()}
                          </button>
                        )}
                      </li>
                    );
                  })}
                  {!other.length &&
                    check.advisories.map((a) => (
                      <li key={a} className="border-l-2 border-limit pl-2 text-ink-2">
                        {a}
                      </li>
                    ))}
                </ul>
              )}
              <div className="flex items-center justify-between">
                <Button icon={ArrowLeft} disabled={step === 0} onClick={() => go(step - 1)}>
                  Back
                </Button>
                {valid ? <Status tone="ok">Valid scenario</Status> : check.problems.length > 0 && <Status tone="fail">{check.problems.length === 1 ? "1 problem" : `${check.problems.length} problems`}</Status>}
                {step < STEPS.length - 1 ? (
                  <Button onClick={() => go(step + 1)}>
                    Next <ArrowRight size={14} aria-hidden />
                  </Button>
                ) : (
                  <Button variant="primary" icon={Play} disabled={!valid} onClick={launch}>
                    Launch
                  </Button>
                )}
              </div>
            </div>
          </div>
          <div ref={box} className="relative order-1 h-80 shrink-0 lg:order-2 lg:h-auto lg:flex-1">
            <Viewport source={preview} mode="relative" className="h-full w-full">
              {has && <ViewportTools container={box} modes={["relative", "plane", "both", "earth"]} />}
              <PreviewBar error={error} />
            </Viewport>
          </div>
        </div>
      )}
    </Workbench>
  );
}

function PreviewBar({ error }: { error: string | null }) {
  const playing = usePlayback(preview, (p) => p.playing);
  const min = usePlayback(preview, (p) => {
    const r = p.history.col("range");
    let m = Infinity;
    for (const v of r) if (v < m) m = v;
    return m;
  });
  return (
    <div data-ui className="absolute right-2 bottom-2 z-10 flex max-w-[calc(100%-1rem)] items-center gap-3 rounded-sm border border-line-strong bg-bg-2 py-1.5 pr-3 pl-1.5">
      <Button size="sm" icon={playing ? undefined : Play} onClick={() => (playing ? preview.pause() : preview.play())}>
        {playing ? "Pause" : "Play"}
      </Button>
      <span className="text-sm text-ink-2">
        {error ?? (
          <>
            Unpowered drift from this start over one orbit, computed by the engine.
            {Number.isFinite(min) && (
              <>
                {" "}
                Closest <span className="num text-ink">{grouped(min, 1)} m</span>
              </>
            )}
          </>
        )}
      </span>
    </div>
  );
}
