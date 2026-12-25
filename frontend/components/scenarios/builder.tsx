"use client";
import { Check as Tick, ChevronRight, Copy, EllipsisVertical, FilePlus, FolderOpen, Play, Save, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { api } from "@/lib/api";
import { ALGORITHM, distance, duration, fixed, grouped, OBJECTIVE, when } from "@/lib/format";
import { History } from "@/lib/history";
import { useScenarioCheck } from "@/lib/hooks";
import { useMission } from "@/lib/mission";
import { useEngineering } from "@/lib/settings";
import { Playback, usePlayback } from "@/lib/playback";
import type { Problem, SavedScenario, Scenario } from "@/lib/types";
import { refresh, useApi } from "@/lib/use-api";
import { CHASERS, TARGETS, vehicleId } from "@/lib/vehicles";
import {
  AXIS, GuidanceForm, LimitsForm, NavigationForm, ObjectiveForm, OrbitForm, PropagationForm, RelativeForm, SimulationForm, SpacecraftForm, type FormProps,
} from "../mission/config-forms";
import { ViewportTools } from "../mission/viewport-tools";
import { Viewport } from "../scene/viewport";
import { Button, Confirm, cx, IconButton, Menu, Status, Switch } from "../ui/basic";
import { TextField } from "../ui/fields";
import { Row, Rows } from "../ui/readout";
import { useBox, Workbench } from "../analysis/workbench";
import { StartSketch } from "./sketch";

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

const chaserName = (c: Scenario) => CHASERS.find((v) => v.id === vehicleId(CHASERS, c.chaser))?.label ?? "Custom chaser";
const targetName = (c: Scenario) => TARGETS.find((v) => v.id === vehicleId(TARGETS, c.target))?.label ?? "Custom target";
const far = (m: number) => distance(m).join(" ");
const estimator = (c: Scenario) => (c.navigation.estimator === "raw" ? "raw readings" : c.navigation.sensor === "range_bearing" ? "extended Kalman filter" : "Kalman filter");

interface Group {
  key: string;
  title: string;
  hint: string;
  paths: string[];
  /** The present choice in a few words, so that a closed group still says something. */
  now: (c: Scenario) => string;
  body: (f: FormProps) => React.ReactNode;
}
const GROUPS: Group[] = [
  {
    key: "spacecraft", title: "Goal and spacecraft", hint: "What the flight should achieve, and with which two vehicles.", paths: ["objective", "target", "chaser"],
    now: (c) => `${OBJECTIVE[c.objective]}, ${chaserName(c)}`,
    body: (f) => (
      <>
        <ObjectiveForm {...f} />
        <SpacecraftForm {...f} />
      </>
    ),
  },
  {
    key: "orbit", title: "Orbit of Meridian", hint: "A higher orbit takes longer. Planning works best when the orbit is close to a circle.", paths: ["orbit", "epoch"],
    now: (c) => `${grouped(c.orbit.altitude_m / 1000)} km, eccentricity ${fixed(c.orbit.eccentricity, 4)}`,
    body: (f) => <OrbitForm {...f} />,
  },
  {
    key: "relative", title: "Where Tern starts", hint: "Position and speed of Tern, seen from Meridian.", paths: ["relative"],
    now: (c) => `${far(Math.hypot(...c.relative.position_m))} from Meridian`,
    body: (f) => <RelativeForm {...f} />,
  },
  {
    key: "navigation", title: "Navigation", hint: "What the sensor measures, how noisy it is, and what turns its readings into an estimate.", paths: ["navigation"],
    now: (c) => `${c.navigation.sensor === "range_bearing" ? "Range and angles" : "Position and velocity"}, ${estimator(c)}`,
    body: (f) => <NavigationForm {...f} />,
  },
  {
    key: "guidance", title: "Guidance and limits", hint: "How Tern follows its path, and the limits it is checked against.", paths: ["guidance", "constraints", "docking"],
    now: (c) => (c.objective === "free_drift" ? "None, the flight is unpowered" : `${ALGORITHM[c.guidance.algorithm]}, hold at ${far(c.guidance.hold_distance_m)}`),
    body: (f) => (
      <>
        <GuidanceForm {...f} />
        <h3 className="mt-3 border-t pt-3 font-medium">Limits</h3>
        <LimitsForm {...f} />
      </>
    ),
  },
  {
    key: "simulation", title: "Time and method", hint: "How long the flight may take, the random seed, and how the engine computes it.", paths: ["dynamics", "timing", "seed"],
    now: (c) => `${duration(c.timing.duration_s)} at most, seed ${c.seed}`,
    body: (f) => (
      <>
        <SimulationForm {...f} />
        <h3 className="mt-3 border-t pt-3 font-medium">Propagation</h3>
        <PropagationForm {...f} />
      </>
    ),
  },
];
const STAGES = ["Scenario", "Parameters", "Review"] as const;

const belongs = (p: Problem, paths: string[]) => paths.some((k) => p.path === k || p.path.startsWith(`${k}.`));

function Review({ c, patch, check }: FormProps) {
  const period = 2 * Math.PI * Math.sqrt((6378137 + c.orbit.altitude_m) ** 3 / 3.986004418e14);
  const steps = c.timing.duration_s / c.timing.control_step_s;
  const guided = c.objective !== "free_drift";
  return (
    <>
      <TextField label="Name" value={c.name} maxLength={120} onChange={(v) => patch((d) => void (d.name = v))} error={check.at("name")} />
      <TextField label="Description" multiline maxLength={2000} value={c.description} onChange={(v) => patch((d) => void (d.description = v))} />
      <Rows>
        <Row label="Objective" value={OBJECTIVE[c.objective]} />
        <Row label="Chaser" value={chaserName(c)} />
        <Row label="Target" value={targetName(c)} />
        {c.objective === "dock" && <Row term="vbar" label="Approach" value={AXIS[c.target.approach_axis]} />}
        <Row term="altitude" label="Altitude" value={grouped(c.orbit.altitude_m / 1000, 1)} unit="km" />
        <Row term="period" label="Orbital period" value={fixed(period / 60, 2)} unit="min" />
        <Row term="distance" label="Start separation" value={grouped(Math.hypot(...c.relative.position_m), 1)} unit="m" />
        {guided && <Row term="controlLaw" label="Control law" value={ALGORITHM[c.guidance.algorithm]} />}
        {guided && <Row term="filter" label="Estimator" value={estimator(c)} />}
        <Row label="Longest duration" value={duration(c.timing.duration_s)} />
        <Row label="Control steps, at most" value={grouped(steps)} />
        <Row term="seed" label="Random seed" value={String(c.seed)} />
      </Rows>
    </>
  );
}

const row = (on: boolean) => cx("flex w-full items-center gap-3 rounded-sm border px-2.5 py-2 text-left transition-colors", on ? "border-primary-2 bg-surface" : "border-line hover:border-line-strong hover:bg-surface");

/** Examples and saved scenarios, each with its start drawn to scale. */
function Picker({ chosen, onOpen }: { chosen: string | null; onOpen: (c: Scenario, id: string | null, key: string) => void }) {
  const presets = useApi("presets", api.presets, 1e9);
  const saved = useApi("scenarios", api.scenarios);
  const [gone, setGone] = useState<SavedScenario | null>(null);
  const list = saved.data ?? [];
  const entry = (c: Scenario, on: boolean, note: string, pick: () => void) => (
    <button type="button" aria-pressed={on} onClick={pick} className={cx(row(on), "min-w-0 flex-1")}>
      <StartSketch c={c} className="w-24 shrink-0" />
      <span className="min-w-0">
        <span className="block font-medium">{c.name}</span>
        <span className="block text-sm text-ink-3">{note}</span>
      </span>
    </button>
  );
  return (
    <div className="grid gap-6">
      {!!list.length && (
        <section aria-label="Saved scenarios">
          <h3 className="mb-2 text-ink-3">Your saved scenarios</h3>
          <ul className="grid gap-1.5">
            {list.map((s) => (
              <li key={s.id} className="flex items-center gap-1">
                {entry(s.config, chosen === s.id, `${OBJECTIVE[s.config.objective]}, saved ${when(s.updated)}`, () => onOpen(s.config, s.id, s.id))}
                <Menu
              align="end"
              label={`Options for ${s.name}`}
              trigger={
                <button type="button" aria-label={`Options for ${s.name}`} className="rounded-sm p-1 text-ink-3 hover:bg-surface-2 hover:text-ink">
                  <EllipsisVertical size={14} aria-hidden />
                </button>
              }
              items={[
                { label: "Open", icon: FolderOpen, onSelect: () => onOpen(s.config, s.id, s.id) },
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
        </section>
      )}
      <section aria-label="Examples">
        <h3 className="mb-2 text-ink-3">Examples to start from</h3>
        {presets.error && <p role="alert" className="text-[#ff9a9f]">{presets.error.message}</p>}
        <ul className="grid gap-1.5">
          {presets.data?.map((p) => (
            <li key={p.id} className="flex">
              {entry(p.config, chosen === `preset:${p.id}`, `${OBJECTIVE[p.config.objective]}, starts ${far(Math.hypot(...p.config.relative.position_m))} away`, () => onOpen(p.config, null, `preset:${p.id}`))}
            </li>
          )) ?? <li className="skeleton h-72" />}
        </ul>
        <p className="mt-3 text-sm text-ink-3">The pictures show the start from the side, to scale: Meridian is the teal square, Tern the blue diamond, and the flight goes to the right.</p>
      </section>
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
    </div>
  );
}

/** One parameter group. Closed, it shows the present choice; only one is open at a time. */
function GroupPanel({ g, f, open, flip, problems }: { g: Group; f: FormProps; open: boolean; flip: () => void; problems: number }) {
  const body = useId();
  return (
    <section className="border-b" aria-label={g.title}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={body} onClick={flip} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left hover:bg-surface">
          <ChevronRight size={15} className={cx("shrink-0 text-ink-3 transition-transform duration-150", open && "rotate-90")} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{g.title}</span>
            {!open && <span className="block truncate text-sm font-normal text-ink-3">{g.now(f.c)}</span>}
          </span>
          {problems > 0 && <Status tone="fail">{problems === 1 ? "1 problem" : `${problems} problems`}</Status>}
        </button>
      </h3>
      <div id={body} hidden={!open} className="px-4 pt-0.5 pb-4">
        <p className="mb-3.5 text-ink-2">{g.hint}</p>
        <div className="grid gap-3">{open && g.body(f)}</div>
      </div>
    </section>
  );
}

export function ScenarioBuilder() {
  const router = useRouter();
  const wanted = useSearchParams().get("open");
  const { config: c, id, base, load, patch } = useBuilder();
  const presets = useApi("presets", api.presets, 1e9);
  const saved = useApi("scenarios", api.scenarios);
  const [stage, setStage] = useState(0);
  const [group, setGroup] = useState<string | null>(GROUPS[0].key);
  const engineering = useEngineering();
  // Follows the mode of the program until it is set here.
  const [own, setOwn] = useState<boolean | null>(null);
  const advanced = own ?? engineering;
  const [example, setExample] = useState<string | null>(null);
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
  const go = (i: number, open?: string) => {
    setStage(i);
    if (open) setGroup(open);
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
  const [ask, setAsk] = useState<(() => void) | null>(null);
  const open = (cfg: Scenario, key: string | null, from: string) => {
    const act = () => {
      load(cfg, key);
      setExample(from);
      opened.current = key;
      router.replace(key ? `/lab/scenarios?open=${key}` : "/lab/scenarios", { scroll: false });
    };
    // Choosing another scenario would throw away edits that are not saved.
    if (changed && from !== chosen) setAsk(() => act);
    else act();
  };

  const chosen = id ?? example ?? (c ? (presets.data?.find((p) => JSON.stringify(p.config) === base)?.id.replace(/^/, "preset:") ?? null) : null);
  const trouble = (g: Group) => check.problems.filter((p) => belongs(p, g.paths)).length;
  const place = (p: Problem) => GROUPS.find((g) => belongs(p, g.paths));
  const form = c && { c, patch, check, advanced };

  return (
    <Workbench
      id="scenarios"
      title="Scenario builder"
      timeline={false}
      bar={
        c && (
          <>
            <span className="max-w-60 truncate text-ink-2" title={c.name}>
              {c.name}
            </span>
            <span className="text-sm text-ink-3">{!id ? "Not saved" : changed ? "Unsaved changes" : "Saved"}</span>
            <span className="hidden flex-1 md:block" />
            <Button icon={Save} disabled={busy || !valid || (!!id && !changed)} onClick={() => void save()}>
              Save
            </Button>
            {id && <IconButton icon={FilePlus} label="Save as a new scenario" disabled={busy || !valid} onClick={() => void save(true)} />}
          </>
        )
      }
    >
      {!c ? (
        <div className="grid h-full grid-cols-2 gap-4 p-4">
          {presets.error ? <p className="text-ink-2">{presets.error.message}</p> : [...Array(2)].map((_, i) => <div key={i} className="skeleton" />)}
        </div>
      ) : (
        <div className="flex h-full flex-col lg:flex-row">
          <div className="pane order-2 flex min-h-0 flex-col lg:order-1 lg:w-104 lg:shrink-0 lg:border-r">
            <nav aria-label="Steps" className="border-b px-4 py-2.5">
              <ol className="flex gap-1.5">
                {STAGES.map((x, i) => (
                  <li key={x} className="flex-1">
                    <button
                      type="button"
                      aria-current={i === stage ? "step" : undefined}
                      onClick={() => go(i)}
                      className={cx("flex w-full items-center gap-2 border-t-2 pt-2 pb-0.5 text-left", i === stage ? "border-chaser text-ink" : i < stage ? "border-line-strong text-ink-2 hover:text-ink" : "border-line text-ink-3 hover:text-ink")}
                    >
                      {i < stage ? <Tick size={14} className="text-chaser-ink" aria-hidden /> : <span className="num text-sm">{i + 1}</span>}
                      {x}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
            <div ref={top} className="min-h-0 flex-1 overflow-auto">
              {stage === 0 && (
                <div className="p-4">
                  <h2 className="text-md">Choose a starting point</h2>
                  <p className="mt-1 mb-4 text-ink-2">Pick a flight that is close to your idea. You can change every part of it in the next step.</p>
                  <Picker chosen={chosen} onOpen={open} />
                </div>
              )}
              {stage === 1 && form && (
                <>
                  <div className="border-b p-4">
                    <h2 className="text-md">Change the parameters</h2>
                    <p className="mt-1 mb-3 text-ink-2">{c.description || "Open a group to change it. The picture shows the new start after each change."}</p>
                    <Switch label="Advanced parameters" hint="Gains, noise models, numerical settings and more" checked={advanced} onChange={setOwn} />
                  </div>
                  {GROUPS.map((g) => (
                    <GroupPanel key={g.key} g={g} f={form} open={group === g.key} flip={() => setGroup(group === g.key ? null : g.key)} problems={trouble(g)} />
                  ))}
                </>
              )}
              {stage === 2 && form && (
                <div className="p-4">
                  <h2 className="text-md">Review and launch</h2>
                  <p className="mt-1 mb-4 text-ink-2">Give the scenario a name. Launching flies it on the Flight page and stores the result.</p>
                  <div className="grid gap-3">
                    <Review {...form} />
                  </div>
                </div>
              )}
            </div>
            <div className="border-t p-3">
              {(check.problems.length > 0 || check.advisories.length > 0) && (
                <ul className="mb-3 grid max-h-32 gap-1 overflow-auto text-sm" aria-live="polite">
                  {check.problems.map((p) => {
                    const at = place(p);
                    return (
                      <li key={p.path + p.message} className="border-l-2 border-fail pl-2 text-[#ff9a9f]">
                        {p.message}
                        {at && !(stage === 1 && group === at.key) && (
                          <button type="button" onClick={() => go(1, at.key)} className="ml-1.5 underline underline-offset-2">
                            Go to {at.title.toLowerCase()}
                          </button>
                        )}
                      </li>
                    );
                  })}
                  {check.advisories.map((a) => (
                    <li key={a} className="border-l-2 border-limit pl-2 text-ink-2">
                      {a}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center justify-between">
                <Button disabled={stage === 0} onClick={() => go(stage - 1)}>
                  Back
                </Button>
                {valid ? <Status tone="ok">Valid scenario</Status> : check.problems.length > 0 && <Status tone="fail">{check.problems.length === 1 ? "1 problem" : `${check.problems.length} problems`}</Status>}
                {stage < 2 ? (
                  <Button variant="primary" onClick={() => go(stage + 1)}>
                    {stage === 0 ? "Set parameters" : "Review"}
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
      <Confirm
        open={!!ask}
        onClose={() => setAsk(null)}
        title="Leave the unsaved changes?"
        body="This scenario has changes that are not saved. Opening another one replaces them."
        action="Replace"
        onConfirm={() => ask?.()}
      />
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
