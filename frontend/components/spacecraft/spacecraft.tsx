"use client";
import { ChevronRight, RotateCcw } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { COMPONENTS, FIDELITY, sheet, type Component, type Value } from "@/lib/craft";
import { fixed } from "@/lib/format";
import { liveValue, type TermKey } from "@/lib/glossary";
import { History } from "@/lib/history";
import { useMedia } from "@/lib/hooks";
import { Playback, usePlayback, useTick } from "@/lib/playback";
import { useScene, type CraftId } from "@/lib/scene-store";
import { useEngineering } from "@/lib/settings";
import type { Scenario } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { CHASERS, TARGETS } from "@/lib/vehicles";
import { chartDefs } from "../charts/defs";
import { TimeChart } from "../charts/time-chart";
import { Viewport } from "../scene/viewport";
import { cx, IconButton, Segmented, Select, Status, Switch } from "../ui/basic";
import { Explain, ExplainFrom } from "../ui/explain";
import { Player } from "../ui/player";
import { Row, Rows } from "../ui/readout";

const Tex = dynamic(() => import("../ui/math").then((m) => m.Tex), { ssr: false });

/** The first ten minutes of this example, flown by the engine for this page: far enough away to turn first, close enough to matter. */
const EXAMPLE = "guidance-comparison";
const sample = new Playback();

function useSample() {
  const presets = useApi("presets", api.presets, 1e9);
  const config = presets.data?.find((p) => p.id === EXAMPLE)?.config;
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!config || sample.history.rows) return;
    const ctl = new AbortController();
    api.sample(config, ctl.signal).then(
      ({ header, data }) => {
        const history = History.from(data);
        sample.load({ history, meta: header.meta, config, duration: history.end, complete: true });
        sample.setSpeed(10);
        // The turn of the first minutes is over by then, so both vehicles are in their usual attitude.
        sample.seek(history.end);
      },
      (e: Error) => !ctl.signal.aborted && setError(e.message),
    );
    return () => ctl.abort();
  }, [config]);
  useEffect(() => () => sample.pause(), []);
  return { config, error: error ?? presets.error?.message ?? null };
}

const NAME: Record<CraftId, { name: string; role: string; about: string }> = {
  chaser: {
    name: "Tern", role: "chaser",
    about: "Tern is the spacecraft that you guide. It carries a sensor, a computer and small thrusters, and it does all the moving in a rendezvous.",
  },
  target: {
    name: "Meridian", role: "target",
    about: "Meridian is the platform that Tern visits. It does not help: it keeps its orbit and its attitude and waits.",
  },
};

const Values = ({ list }: { list: Value[] }) => (
  <Rows>
    {list.map((v) => (
      <Row key={v.label} term={v.term} label={v.label} value={v.value} unit={v.unit} />
    ))}
  </Rows>
);

function Entry({ c, on, pick }: { c: Component; on: boolean; pick: () => void }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        onClick={pick}
        className={cx("relative flex w-full items-center justify-between gap-3 px-4 py-2 text-left", on ? "bg-surface text-ink" : "text-ink-2 hover:bg-bg-3 hover:text-ink")}
      >
        {on && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-chaser" />}
        {c.name}
        <ChevronRight size={15} className={cx("shrink-0", on ? "text-chaser-ink" : "text-ink-3")} aria-hidden />
      </button>
    </li>
  );
}

function List({ craft, picked, pick }: { craft: CraftId; picked: string | null; pick: (id: string) => void }) {
  const all = COMPONENTS[craft];
  const groups = [
    { title: "Systems in the simulation", list: all.filter((c) => c.fidelity !== "drawn") },
    { title: "Drawn for appearance", list: all.filter((c) => c.fidelity === "drawn") },
  ];
  return (
    <nav aria-label="Components" className="grid gap-4 py-4">
      {groups.map((g) => (
        <div key={g.title}>
          <h2 className="px-4 pb-1.5 text-sm text-ink-3">{g.title}</h2>
          <ul>
            {g.list.map((c) => (
              <Entry key={c.id} c={c} on={picked === c.id} pick={() => pick(c.id)} />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Detail({ c, config }: { c: Component; config: Scenario }) {
  const engineering = useEngineering();
  const f = FIDELITY[c.fidelity];
  const values = c.values?.(config);
  return (
    <article className="step-in p-5" key={c.id}>
      <h2 className="text-lg">{c.name}</h2>
      <p className="mt-0.5 text-sm">
        <Status tone={f.tone} className="text-ink">
          {f.label}
        </Status>
        <span className="ml-2 text-ink-3">{f.text}</span>
      </p>
      <p className="mt-3">{c.simple}</p>
      <h3 className="mt-4 text-sm font-medium text-ink-3">What it means for a flight</h3>
      <p className="mt-0.5 text-ink-2">{c.why}</p>
      {values && (
        <div className="mt-4 border-t border-line-strong pt-2">
          <Values list={values} />
        </div>
      )}
      <details open={engineering} className="group mt-4 border-t border-line-strong pt-2.5">
        <summary className="flex list-none items-center gap-1 text-link hover:underline [&::-webkit-details-marker]:hidden">
          <ChevronRight size={14} className="transition-transform duration-150 group-open:rotate-90" aria-hidden />
          How the engine models it
        </summary>
        <p className="mt-2 text-ink-2">{c.model}</p>
        {c.math && <Tex block className="mt-2">{c.math}</Tex>}
      </details>
      {c.lesson && (
        <Link href={`/lab/learn/${c.lesson}`} className="mt-3 inline-block text-link hover:underline">
          Read the lesson with the mathematics
        </Link>
      )}
    </article>
  );
}

/** Data sheet with the versions that a scenario can choose. Choosing one here only changes this sheet. */
function Sheet({ craft, config }: { craft: CraftId; config: Scenario }) {
  const engineering = useEngineering();
  const versions = craft === "chaser" ? CHASERS : TARGETS;
  const [id, setId] = useState(versions[0].id);
  const [all, setAll] = useState(false);
  const v = versions.find((x) => x.id === id) ?? versions[0];
  const list = sheet(craft, { ...config, [craft]: { ...config[craft], ...v.values } });
  const short = !engineering && !all && list.length > 5;
  return (
    <article className="step-in p-5">
      <h2 className="text-lg">
        {NAME[craft].name} <span className="text-ink-3">{NAME[craft].role}</span>
      </h2>
      <p className="mt-2 text-ink-2">{NAME[craft].about}</p>
      <p className="mt-2 text-ink-2">Choose a component in the list, or click a part of the model.</p>
      <div className="mt-4 border-t border-line-strong pt-3">
        <Select label="Version" value={v.id} onChange={setId} options={versions.map((x) => ({ value: x.id, label: x.label, hint: x.hint }))} />
        <div className="mt-2">
          <Values list={short ? list.slice(0, 4) : list} />
        </div>
        {short && (
          <button type="button" className="mt-1.5 text-link hover:underline" onClick={() => setAll(true)}>
            Show the full data sheet
          </button>
        )}
        <p className="mt-3 text-sm text-ink-3">
          Both vehicles are fictional. These numbers are the ones the engine calculates with.{" "}
          <Link href="/lab/scenarios" className="text-link hover:underline">
            Change them in a scenario
          </Link>
        </p>
      </div>
    </article>
  );
}

const FRAMES: { term: TermKey; name: string; text: string; layer?: "axes" | "body"; keys?: { name: string; color: string }[] }[] = [
  { term: "eci", name: "Fixed to the stars", text: "The engine computes both orbits here. Seen in this frame everything moves at more than 7 km/s." },
  { term: "lvlh", name: "Moving with Meridian", text: "R points away from the Earth, V along the flight, H across the orbit. All distances of a rendezvous are given in it.", layer: "axes", keys: [{ name: "R", color: "#c9803a" }, { name: "V", color: "#3e8fe0" }, { name: "H", color: "#b7689c" }] },
  { term: "bodyFrame", name: "Fixed to the hull", text: "x points out of the docking port. When Tern turns, these axes turn with it.", layer: "body", keys: [{ name: "x", color: "#f3f6fc" }, { name: "y", color: "#40c6b0" }, { name: "z", color: "#e6d36a" }] },
];

function Frames({ craft, show }: { craft: CraftId; show: (id: CraftId) => void }) {
  useTick(sample);
  const layers = useScene((s) => s.layers);
  const engineering = useEngineering();
  const h = sample.history;
  const i = h.index(sample.t);
  const x = sample.config && i >= 0 ? { h, i, t: sample.t, config: sample.config, status: null } : null;
  const row = (term: TermKey, label: string) => {
    const v = liveValue(term, x);
    return <Row term={term} label={label} value={v?.[0] ?? "–"} unit={v?.[1]} />;
  };
  return (
    <ExplainFrom.Provider value={sample}>
      <div className="p-5">
        <h2 className="text-lg">Three ways to say where something is</h2>
        <p className="mt-2 text-ink-2">A position only makes sense together with the axes it is measured in. Rendezvous needs three sets of them.</p>
        <ul className="mt-3">
          {FRAMES.map((f) => (
            <li key={f.term} className="border-t border-line-strong py-3">
              <div className="flex items-center justify-between gap-3">
                <Explain term={f.term} className="font-medium">
                  {f.name}
                </Explain>
                {f.keys && (
                  <span className="num flex gap-2.5 text-sm">
                    {f.keys.map((k) => (
                      <span key={k.name} className="flex items-center gap-1">
                        <span aria-hidden className="h-0.5 w-3" style={{ background: k.color }} />
                        {k.name}
                      </span>
                    ))}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-ink-2">{f.text}</p>
              {f.layer && (
                <div className="mt-2">
                  <Switch label="Show in the picture" checked={layers[f.layer]} onChange={() => useScene.getState().toggleLayer(f.layer!)} />
                  {f.layer === "axes" && craft === "chaser" && layers.axes && (
                    <p className="mt-1 text-sm text-ink-3">
                      The origin is in Meridian, so they are drawn there.{" "}
                      <button type="button" className="text-link hover:underline" onClick={() => show("target")}>
                        Look at Meridian
                      </button>
                    </p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="border-t border-line-strong pt-3">
          <h2 className="font-medium">How Tern is turned right now</h2>
          <Rows>
            {row("orientation", "Orientation error")}
            {row("roll", "Roll error")}
            {row("angularRate", "Relative rate")}
          </Rows>
          {engineering && i >= 0 && (
            <Rows>
              {(["cqx", "cqy", "cqz", "cqw"] as const).map((k) => (
                <Row key={k} term="bodyFrame" label={`Quaternion ${k.at(-1)}`} value={fixed(h.at(k, i), 5)} />
              ))}
              {(["cwx", "cwy", "cwz"] as const).map((k) => (
                <Row key={k} term="angularRate" label={`Body rate ${k.at(-1)}`} value={fixed((h.at(k, i) * 180) / Math.PI, 4)} unit="deg/s" />
              ))}
            </Rows>
          )}
          <p className="mt-2 text-sm text-ink-3">The engine flew these ten minutes for this page, starting 250 m from Meridian. Tern begins turned away and has to find its attitude first. Drag the time bar to follow it.</p>
        </div>
      </div>
    </ExplainFrom.Provider>
  );
}

export function SpacecraftPage() {
  const { config, error } = useSample();
  const [tab, setTab] = useState<"parts" | "frames">("parts");
  const [craft, setCraft] = useState<CraftId>("chaser");
  const [picked, setPicked] = useState<string | null>(null);
  const wide = useMedia("(min-width: 1100px)");
  const loaded = usePlayback(sample, (p) => p.history.rows > 0);
  const body = useRef<HTMLDivElement>(null);
  const selection = useScene((s) => s.selection);
  const defs = useMemo(() => chartDefs(config ?? null), [config]);

  // A click on the model chooses the component, and the other way round.
  const seen = useRef(selection);
  useEffect(() => {
    if (seen.current === selection) return;
    seen.current = selection;
    if (!selection?.part) return;
    const hit = COMPONENTS[selection.craft].find((c) => c.part === selection.part);
    if (!hit) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows a click inside the canvas
    setCraft(selection.craft);
    setPicked(hit.id);
  }, [selection]);

  const pick = (id: string) => {
    setPicked(id);
    const c = COMPONENTS[craft].find((x) => x.id === id);
    const s = useScene.getState();
    seen.current = c?.part ? { craft, part: c.part } : null;
    s.select(seen.current);
    if (c?.part) s.aimAt(craft, c.part);
    // On a small screen the list is below the model: go back up, so the part and its text are both visible.
    if (!wide) body.current?.scrollTo({ top: 0, behavior: "smooth" });
  };
  const show = (id: CraftId) => {
    setCraft(id);
    setPicked(null);
    seen.current = null;
    useScene.getState().select(null);
    useScene.getState().setMode(id);
  };
  const open = (t: "parts" | "frames") => {
    setTab(t);
    setPicked(null);
    seen.current = null;
    const s = useScene.getState();
    s.select(null);
    s.setLayers({ axes: t === "frames", body: t === "frames" });
    // The turn worth watching is Tern's.
    const next = t === "frames" ? "chaser" : craft;
    setCraft(next);
    s.setMode(next);
    if (t === "parts") {
      sample.pause();
      sample.seek(sample.end);
    } else {
      sample.seek(0);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) sample.play();
    }
  };
  const item = COMPONENTS[craft].find((c) => c.id === picked);

  return (
    <div className="flex h-full flex-col">
      <h1 className="sr-only">Spacecraft</h1>
      <div className="pane flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-1.5">
        <Segmented label="Spacecraft shown" value={craft} onChange={show} options={[{ value: "chaser", label: "Tern, the chaser" }, { value: "target", label: "Meridian, the target" }]} />
        <Segmented label="Topic" value={tab} onChange={open} options={[{ value: "parts", label: "Components" }, { value: "frames", label: "Axes and attitude" }]} />
      </div>
      <div ref={body} className="min-h-0 flex-1 max-lg:overflow-auto lg:grid lg:grid-cols-[auto_minmax(0,1fr)_23rem]">
        <aside className={cx("pane border-r lg:w-60 lg:overflow-auto", tab === "frames" && "hidden", !wide && "hidden")}>
          <List craft={craft} picked={picked} pick={pick} />
        </aside>
        <div className="flex min-w-0 flex-col max-lg:h-[19rem] lg:col-start-2 lg:h-full">
          <Viewport source={sample} mode={craft} layers={{ history: false, predicted: false, reference: false, distance: false, corridor: false, uncertainty: false, orbits: false, axes: false, labels: false }} className="min-h-0 flex-1">
            <div data-ui className="absolute right-3 bottom-3 z-10 flex items-center gap-2">
              <span className="rounded-sm bg-bg/70 px-2 py-1 text-sm text-ink-2 max-sm:hidden">Drag to turn, scroll to zoom</span>
              <span className="rounded-sm border border-line-strong bg-bg-2">
                <IconButton icon={RotateCcw} label="Reset the camera" onClick={() => useScene.getState().resetCamera()} />
              </span>
            </div>
            {error && <p role="alert" className="absolute inset-x-4 top-4 z-10 rounded-sm border border-fail/50 bg-bg-2 px-3 py-2">{error}</p>}
          </Viewport>
          {tab === "frames" && loaded && (
            <>
              <TimeChart def={defs.orientation} playback={sample} className="h-44 shrink-0 border-t bg-bg-2" />
              <Player playback={sample} />
            </>
          )}
        </div>
        <div className="pane max-lg:border-t lg:overflow-auto lg:border-l">
          {tab === "frames" ? <Frames craft={craft} show={show} /> : !config ? <div className="skeleton m-5 h-64" /> : item ? <Detail c={item} config={config} /> : <Sheet key={craft} craft={craft} config={config} />}
          {tab === "parts" && item && (
            <button type="button" className="mx-5 mb-5 text-link hover:underline" onClick={() => show(craft)}>
              Back to the data sheet of {NAME[craft].name}
            </button>
          )}
        </div>
        {!wide && tab === "parts" && (
          <div className="pane border-t">
            <List craft={craft} picked={picked} pick={pick} />
          </div>
        )}
      </div>
    </div>
  );
}
