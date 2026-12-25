"use client";
import { Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type ConvertResult, type ElementsOut, type PropagateRequest, type PropagateResult } from "@/lib/api";
import { lvlhQuaternion } from "@/lib/astro/math";
import { elements, subpoint, OMEGA_EARTH } from "@/lib/astro/orbit";
import { fixed, grouped, sig } from "@/lib/format";
import { History } from "@/lib/history";
import { Playback, usePlayback, useTick } from "@/lib/playback";
import { useApi } from "@/lib/use-api";
import type { OrbitConfig } from "@/lib/types";
import { C } from "../charts/defs";
import { Plot } from "../charts/plot";
import { TimeChart, type ChartDef } from "../charts/time-chart";
import { OrbitForm } from "../mission/config-forms";
import { ViewportTools } from "../mission/viewport-tools";
import { Viewport } from "../scene/viewport";
import { Button, Section, Segmented, Select, Status, Switch } from "../ui/basic";
import { Field, NumberField, VectorField } from "../ui/fields";
import { Tex } from "../ui/math";
import { Player } from "../ui/player";
import { Row, Rows, Table } from "../ui/readout";
import { CELL, Cells, useBox, Workbench } from "./workbench";

const DEG = 180 / Math.PI;
const orbit = new Playback();
orbit.loop = true;
orbit.targetName = "Satellite";

type Tab = "orbit" | "frames" | "accuracy";
type Group = "motion" | "conserved" | "elements";

const START: PropagateRequest = {
  orbit: { altitude_m: 420_000, eccentricity: 0.0005, inclination_deg: 51.6, raan_deg: 40, arg_periapsis_deg: 0, true_anomaly_deg: 0 },
  integrator: "rk4",
  step_s: 10,
  relative_tolerance: 1e-10,
  orbits: 3,
  j2: false,
  drag: false,
  ballistic_m2_per_kg: 0.01,
};

const nums = (a: (number | null)[]) => Float64Array.from(a, (v) => v ?? NaN);

function toHistory(r: PropagateResult): History {
  const s = r.series;
  const n = s.t.length;
  const q = [0, 1, 2, 3].map(() => new Float64Array(n));
  const out = [0, 0, 0, 1];
  for (let i = 0; i < n; i++) {
    lvlhQuaternion([s.x[i]!, s.y[i]!, s.z[i]!], [s.vx[i]!, s.vy[i]!, s.vz[i]!], out);
    for (let k = 0; k < 4; k++) q[k][i] = out[k];
  }
  return History.fromColumns(n, {
    t: nums(s.t), trx: nums(s.x), try: nums(s.y), trz: nums(s.z), tvx: nums(s.vx), tvy: nums(s.vy), tvz: nums(s.vz),
    tqx: q[0], tqy: q[1], tqz: q[2], tqw: q[3], talt: nums(s.altitude), sunlit: nums(s.sunlit), phase: new Float64Array(n),
  });
}

/** Propagates again shortly after each change. */
function usePropagation(q: PropagateRequest) {
  const [state, setState] = useState<{ result: PropagateResult | null; error: string | null; busy: boolean }>({ result: null, error: null, busy: true });
  useEffect(() => {
    const ctl = new AbortController();
    const id = setTimeout(async () => {
      setState((s) => ({ ...s, busy: true }));
      try {
        const result = await api.propagate(q, ctl.signal);
        const history = toHistory(result);
        const playing = orbit.playing;
        const t = Math.min(orbit.t, history.end);
        orbit.load({ history, meta: result.meta, config: null, duration: history.end, complete: true, t });
        if (playing) orbit.play();
        setState({ result, error: null, busy: false });
      } catch (e) {
        if (!ctl.signal.aborted) setState((s) => ({ ...s, error: (e as Error).message, busy: false }));
      }
    }, 220);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [q]);
  useEffect(() => () => orbit.pause(), []);
  return state;
}

function charts(r: PropagateResult | null, q: PropagateRequest): Record<Group | "altitude", ChartDef[]> {
  const s = r?.series;
  const col = (k: keyof PropagateResult["series"], f = 1) => {
    const a = s ? nums(s[k]).map((v) => v * f) : new Float64Array();
    return () => a;
  };
  const size = (k: keyof PropagateResult["series"]) => {
    const a = s ? nums(s[k]).map(Math.abs) : new Float64Array();
    return () => a;
  };
  const one = (key: string, title: string, unit: string, label: string, get: () => Float64Array, more: Partial<ChartDef> = {}): ChartDef => ({ key: `orb-${key}`, title, unit, series: [{ key, label, color: C.truth, get }], ...more });
  const perturbed = q.j2 || q.drag;
  return {
    altitude: [one("altitude", "Altitude", "km", "Altitude", col("altitude", 1e-3), { minSpan: 1 })],
    motion: [
      one("speed", "Speed", "m/s", "Speed", col("speed"), { minSpan: 1 }),
      {
        key: "orb-position", title: "Position, inertial axes", unit: "km",
        series: [
          { key: "x", label: "X", color: C.r, get: col("x", 1e-3) },
          { key: "y", label: "Y", color: C.v, get: col("y", 1e-3) },
          { key: "z", label: "Z", color: C.h, get: col("z", 1e-3) },
        ],
      },
      {
        key: "orb-velocity", title: "Velocity, inertial axes", unit: "km/s",
        series: [
          { key: "vx", label: "X", color: C.r, get: col("vx", 1e-3) },
          { key: "vy", label: "Y", color: C.v, get: col("vy", 1e-3) },
          { key: "vz", label: "Z", color: C.h, get: col("vz", 1e-3) },
        ],
      },
    ],
    conserved: [
      one("energy", "Relative change of energy", "", "Size", size("energy_error"), { log: true, floor: 1e-17 }),
      one("momentum", "Relative change of angular momentum", "", "Size", size("momentum_error"), { log: true, floor: 1e-17 }),
      one("kepler", "Distance from the analytic orbit", "m", "Error", size("kepler_error"), {
        log: true, floor: 1e-9, empty: perturbed ? "The analytic solution holds only without J2 and drag." : undefined,
      }),
    ],
    elements: [
      one("a", "Semi-major axis", "km", "a", col("a", 1e-3), { minSpan: 0.1 }),
      one("raan", "Ascending node", "deg", "Node", col("raan"), { minSpan: 0.1 }),
      one("e", "Eccentricity", "", "e", col("e"), { minSpan: 1e-4 }),
    ],
  };
}

function GroundTrack({ version }: { version: number }) {
  const track = useMemo(() => {
    void version;
    const h = orbit.history;
    const th0 = orbit.meta?.earth_angle0 ?? 0;
    const x: (number | null)[] = [];
    const y: (number | null)[] = [];
    const t: number[] = [];
    let last = 0;
    for (let i = 0; i < h.rows; i++) {
      const time = h.at("t", i);
      const p = subpoint([h.at("trx", i), h.at("try", i), h.at("trz", i)], th0 + OMEGA_EARTH * time);
      const lon = p.lon * DEG;
      if (i && Math.abs(lon - last) > 180) {
        x.push(null);
        y.push(null);
        t.push(time);
      }
      x.push(lon);
      y.push(p.lat * DEG);
      t.push(time);
      last = lon;
    }
    return { x, y, t };
  }, [version]);
  return (
    <Plot
      className="h-full"
      title="Ground track"
      x="longitude, deg"
      y="latitude, deg"
      playback={orbit}
      version={version}
      image={{ src: "/textures/earth-day-2k.webp", box: [-180, 180, -90, 90], alpha: 0.4 }}
      fit={[-180, 180, -90, 90]}
      frame={() => {
        const h = orbit.history;
        if (!h.rows) return { lines: [] };
        const i = Math.max(0, h.index(orbit.t));
        const p = subpoint([h.at("trx", i), h.at("try", i), h.at("trz", i)], (orbit.meta?.earth_angle0 ?? 0) + OMEGA_EARTH * h.at("t", i));
        return {
          lines: [{ key: "track", label: "Track", color: C.target, width: 1.75, ...track }],
          marks: [{ x: p.lon * DEG, y: p.lat * DEG, color: C.target, shape: "square" as const, label: "Satellite" }],
        };
      }}
    />
  );
}

/** Degrees; a value that would round up to 360 is shown as 0. */
const angle = (v: number | null | undefined, d = 3) => {
  if (v === null || v === undefined) return "Undefined";
  const a = v * DEG;
  return fixed(a >= 360 - 0.5 * 10 ** -d ? 0 : a, d);
};

function Now({ result, q }: { result: PropagateResult | null; q: PropagateRequest }) {
  useTick(orbit);
  const h = orbit.history;
  if (!h.rows || !result) return <div className="p-3">{[...Array(8)].map((_, i) => <div key={i} className="skeleton mb-2 h-5" />)}</div>;
  const i = Math.max(0, h.index(orbit.t));
  const r = [h.at("trx", i), h.at("try", i), h.at("trz", i)];
  const v = [h.at("tvx", i), h.at("tvy", i), h.at("tvz", i)];
  const e = elements(r, v);
  return (
    <>
      <Section title="State" aside={<Status tone={h.at("sunlit", i) ? "limit" : "neutral"}>{h.at("sunlit", i) ? "In sunlight" : "In shadow"}</Status>}>
        <Rows>
          <Row term="altitude" label="Altitude" value={grouped(h.at("talt", i) / 1000, 3)} unit="km" />
          <Row term="orbitalSpeed" label="Speed" value={fixed(Math.hypot(...v), 2)} unit="m/s" />
          {["Position X", "Position Y", "Position Z"].map((l, k) => <Row key={l} label={l} value={grouped(r[k] / 1000, 3)} unit="km" title="ECI" />)}
          {["Velocity X", "Velocity Y", "Velocity Z"].map((l, k) => <Row key={l} label={l} value={fixed(v[k], 2)} unit="m/s" title="ECI" />)}
        </Rows>
      </Section>
      <Section title="Orbital elements">
        <Rows>
          <Row term="semiMajorAxis" label="Semi-major axis" value={grouped(e.a / 1000, 3)} unit="km" />
          <Row term="eccentricity" label="Eccentricity" value={fixed(e.e, 7)} />
          <Row term="inclination" label="Inclination" value={angle(e.i)} unit="deg" />
          <Row term="node" label="Ascending node" value={angle(e.raan)} unit={e.raan === null ? "" : "deg"} title="Not defined for an equatorial orbit" />
          <Row term="perigee" label="Argument of perigee" value={angle(e.argp)} unit={e.argp === null ? "" : "deg"} title="Not defined for a circular or equatorial orbit" />
          <Row term="trueAnomaly" label="True anomaly" value={angle(e.nu)} unit="deg" />
          <Row term="period" label="Period" value={e.period ? fixed(e.period / 60, 3) : "–"} unit="min" />
          <Row term="apsides" label="Perigee altitude" value={grouped(e.perigee / 1000, 2)} unit="km" />
          <Row term="apsides" label="Apogee altitude" value={e.apogee === null ? "–" : grouped(e.apogee / 1000, 2)} unit="km" />
          <Row term="energy" label="Specific energy" value={fixed(e.energy / 1e6, 4)} unit="MJ/kg" />
          <Row term="momentum" label="Angular momentum" value={grouped(e.h / 1e6, 1)} unit="km²/s" />
        </Rows>
        {e.e < 1e-3 && <p className="mt-2 text-sm text-ink-3">The orbit is nearly circular, so the direction of perigee is sensitive to small changes.</p>}
      </Section>
      <Section title="Model and equations">
        <Tex block>{q.j2 || q.drag ? `\\ddot{\\mathbf r} = -\\frac{\\mu}{r^3}\\,\\mathbf r${q.j2 ? " + \\mathbf a_{J_2}" : ""}${q.drag ? " + \\mathbf a_{D}" : ""}` : "\\ddot{\\mathbf r} = -\\frac{\\mu}{r^3}\\,\\mathbf r"}</Tex>
        {q.j2 && <Tex block>{"\\mathbf a_{J_2} = \\frac{3 J_2 \\mu R_e^2}{2 r^5} \\begin{bmatrix} x\\,(5 z^2/r^2 - 1) \\\\ y\\,(5 z^2/r^2 - 1) \\\\ z\\,(5 z^2/r^2 - 3) \\end{bmatrix}"}</Tex>}
        {q.drag && <Tex block>{"\\mathbf a_D = -\\tfrac12\\,\\rho\\,\\frac{C_D A}{m}\\,v_{rel}\\,\\mathbf v_{rel}"}</Tex>}
        <Tex block>{"\\varepsilon = \\frac{v^2}{2} - \\frac{\\mu}{r}, \\qquad \\mathbf h = \\mathbf r \\times \\mathbf v"}</Tex>
        <p className="text-ink-3">
          Point-mass Earth{q.j2 ? " with its equatorial bulge" : ""}
          {q.drag ? ", and drag in an exponential atmosphere that turns with the Earth" : ""}. No Moon, Sun or radiation pressure.{" "}
          <Link href="/lab/learn/two-body" className="text-link hover:underline">
            Read the lesson
          </Link>
        </p>
      </Section>
    </>
  );
}

function OrbitTab({ result, q }: { result: PropagateResult | null; q: PropagateRequest }) {
  const box = useBox();
  const [group, setGroup] = useState<Group>("motion");
  const version = usePlayback(orbit, (p) => p.history.epoch * 1e6 + p.history.version);
  const all = useMemo(() => charts(result, q), [result, q]);
  const defs = all[group];
  return (
    <div className="flex h-full flex-col">
      <Cells className="min-h-0 flex-1 overflow-auto lg:grid-cols-3 lg:grid-rows-[minmax(18rem,1.7fr)_auto_minmax(11rem,1fr)]">
        <div ref={box} className="relative h-[22rem] lg:col-span-2 lg:h-auto">
          <Viewport source={orbit} mode="earth" className="h-full w-full">
            <ViewportTools container={box} modes={["earth", "free", "target"]} />
          </Viewport>
        </div>
        <div className="grid h-[30rem] grid-rows-[auto_1fr] gap-px bg-line! *:min-h-0 *:bg-bg-2 lg:h-auto">
          <div className="aspect-[1.72]">
            <GroundTrack version={version} />
          </div>
          <TimeChart key={version} def={all.altitude[0]} playback={orbit} className="h-full" />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 lg:col-span-3">
          <Segmented<Group> label="Charts" value={group} onChange={setGroup} options={[{ value: "motion", label: "Motion" }, { value: "conserved", label: "Conserved quantities" }, { value: "elements", label: "Elements" }]} />
          {result && (
            <span className="text-sm text-ink-3">
              {grouped(result.steps)} steps of <span className="num">{sig(result.step_s, 4)} s</span>, computed in <span className="num">{fixed(result.compute_s * 1000, 0)} ms</span>
            </span>
          )}
        </div>
        {defs.map((d) => (
          <TimeChart key={d.key + version} def={d} playback={orbit} className={CELL} />
        ))}
      </Cells>
      <Player playback={orbit} />
    </div>
  );
}

const vec = (v: number[], d: number, k = 1) => v.map((x) => grouped(x * k, d));

function FramesTab({ q }: { q: PropagateRequest }) {
  const [from, setFrom] = useState<"orbit" | "state">("orbit");
  const [r, setR] = useState<[number, number, number]>([6_798_137, 0, 0]);
  const [v, setV] = useState<[number, number, number]>([0, 4756, 6001]);
  const [out, setOut] = useState<ConvertResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    const id = setTimeout(() => {
      api.convert(from === "orbit" ? { orbit: q.orbit } : { position_m: r, velocity_mps: v }, ctl.signal).then(
        (x) => {
          setOut(x);
          setError(null);
        },
        (e: Error) => !ctl.signal.aborted && setError(e.message),
      );
    }, 200);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [from, q.orbit, r, v]);
  const raw = (k: string) => out?.elements[k as keyof ElementsOut];
  const el = (k: string, f = 1, d = 4) => {
    const x = raw(k);
    return x === null || x === undefined ? "Undefined" : grouped(x * f, d);
  };
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-5 lg:grid-cols-[20rem_1fr]">
      <div className="grid content-start gap-3">
        <h2 className="text-md">Convert a state</h2>
        <p className="text-ink-2">Give an orbit or a position and velocity. The engine returns the same state in each frame.</p>
        <Segmented label="Start from" value={from} onChange={setFrom} options={[{ value: "orbit", label: "Orbit on the left" }, { value: "state", label: "Position and velocity" }]} />
        {from === "state" && (
          <>
            <VectorField label="Position, inertial" unit="km" scale={1e-3} step={10} names={["X", "Y", "Z"]} value={r} onChange={setR} />
            <VectorField label="Velocity, inertial" unit="m/s" step={1} names={["X", "Y", "Z"]} value={v} onChange={setV} />
          </>
        )}
        {error && <p role="alert" className="text-[#ff9a9f]">{error}</p>}
        <p className="text-sm text-ink-3">
          Earth-fixed values use the epoch 2026-03-20 14:00 UTC, when the Earth has turned <span className="num">{fixed(out?.earth_rotation_deg, 3)}°</span> from the inertial X axis. Polar motion and nutation are left out.
        </p>
        <Link href="/lab/learn/frames" className="text-link hover:underline">
          How the frames are defined
        </Link>
      </div>
      {out && (
        <div className="grid content-start gap-6">
          <Table
            caption="Position and velocity"
            head={["Frame", "X", "Y", "Z", "Unit"]}
            align={["l", "r", "r", "r", "l"]}
            rows={[
              ["Inertial position (ECI)", ...vec(out.eci.position_m, 4, 1e-3), "km"],
              ["Inertial velocity (ECI)", ...vec(out.eci.velocity_mps, 4), "m/s"],
              ["Earth-fixed position (ECEF)", ...vec(out.ecef.position_m, 4, 1e-3), "km"],
              ["Earth-fixed velocity (ECEF)", ...vec(out.ecef.velocity_mps, 4), "m/s"],
            ]}
          />
          <Table
            caption="Axes of the orbital frame (LVLH), in inertial components"
            head={["Axis", "X", "Y", "Z"]}
            align={["l", "r", "r", "r"]}
            rows={out.lvlh_axes.map((a, i) => [["Radial, outward", "Along-track", "Cross-track, orbit normal"][i], ...a.map((x) => fixed(x, 8))])}
          />
          <Table
            caption="Place over the Earth, and orbital elements"
            head={["Quantity", "Value", "Unit"]}
            align={["l", "r", "l"]}
            rows={[
              ["Geodetic latitude", fixed(out.geodetic.latitude_deg, 5), "deg"],
              ["Longitude", fixed(out.geodetic.longitude_deg, 5), "deg"],
              ["Height above the WGS 84 ellipsoid", grouped(out.geodetic.height_m / 1000, 4), "km"],
              ["Semi-major axis", el("a", 1e-3), "km"],
              ["Eccentricity", el("e", 1, 8), ""],
              ["Inclination", angle(raw("i"), 6), "deg"],
              ["Ascending node", angle(raw("raan"), 6), "deg"],
              ["Argument of perigee", angle(raw("argp"), 6), "deg"],
              ["True anomaly", angle(raw("nu"), 6), "deg"],
            ]}
          />
        </div>
      )}
    </div>
  );
}

const METHODS = [
  { value: "rk4", label: "RK4", color: C.truth },
  { value: "verlet", label: "Velocity Verlet", color: "#c9803a" },
  { value: "dopri54", label: "Dormand-Prince 5(4)", color: C.target },
] as const;
const STUDY = [5, 10, 20, 40, 60, 90, 120];
interface Point {
  h: number;
  error: number;
  energy: number;
  ms: number;
}
const largest = (a: (number | null)[]) => a.reduce<number>((m, v) => Math.max(m, Math.abs(v ?? 0)), 0);

function AccuracyTab({ q }: { q: PropagateRequest }) {
  const checks = useApi("validation", api.validation, 6e5);
  const [data, setData] = useState<Record<string, Point[]> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const run = async () => {
    setBusy(true);
    setError(null);
    const out: Record<string, Point[]> = {};
    try {
      for (const m of METHODS) {
        out[m.value] = [];
        for (const h of STUDY) {
          const r = await api.propagate({ ...q, integrator: m.value, step_s: h, orbits: 2, j2: false, drag: false });
          if (!alive.current) return;
          out[m.value].push({ h: r.step_s, error: largest(r.series.kepler_error), energy: largest(r.series.energy_error), ms: r.compute_s * 1000 });
        }
        setData({ ...out });
        setVersion((v) => v + 1);
      }
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const lines = (k: "error" | "energy") => ({
    lines: METHODS.filter((m) => data?.[m.value]).flatMap((m) => {
      const l = { label: m.label, color: m.color, x: data![m.value].map((p) => p.h), y: data![m.value].map((p) => p[k]) };
      return [{ key: m.value, ...l }, { key: `${m.value}-dots`, dots: true, ...l }];
    }),
  });
  return (
    <div className="mx-auto grid max-w-6xl gap-8 p-5">
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="text-md">Integrators against the analytic orbit</h2>
            <p className="mt-1 text-ink-2">
              Two orbits from the start on the left, without J2 and drag, so that Kepler&apos;s equation gives the exact answer. Each point is one propagation.
            </p>
          </div>
          <Button variant="primary" icon={Play} disabled={busy} onClick={() => void run()}>
            {busy ? "Running" : data ? "Run again" : `Run ${METHODS.length * STUDY.length} propagations`}
          </Button>
        </div>
        {error && <p role="alert" className="mt-2 text-[#ff9a9f]">{error}</p>}
        {data && (
          <>
            <div className="mt-3 grid gap-px border bg-line *:min-w-0 *:bg-bg-2 md:grid-cols-2">
              {(["error", "energy"] as const).map((k) => (
                <Plot
                  key={k}
                  className="h-72"
                  wheel={false}
                  title={k === "error" ? "Largest position error" : "Largest relative change of energy"}
                  unit={k === "error" ? "m" : ""}
                  x="step, s"
                  y={k === "error" ? "error" : "change"}
                  logY
                  version={version}
                  legend={METHODS.map((m) => ({ label: m.label, color: m.color }))}
                  frame={() => lines(k)}
                />
              ))}
            </div>
            <Table
              className="mt-4"
              caption="Same data as numbers"
              head={["Method", "Step, s", "Largest position error, m", "Largest energy change", "Time, ms"]}
              align={["l", "r", "r", "r", "r"]}
              rows={METHODS.flatMap((m) => (data[m.value] ?? []).map((p) => [m.label, fixed(p.h, 2), sig(p.error), sig(p.energy), fixed(p.ms, 1)]))}
            />
            <p className="mt-2 text-sm text-ink-3">
              Halving the step divides the error of RK4 by about 16 and that of Verlet by about 4, until rounding takes over. Dormand-Prince splits a step further when its own error estimate is above the relative tolerance of {sig(q.relative_tolerance, 1)}.
            </p>
          </>
        )}
      </section>
      <section>
        <h2 className="text-md">Checks of this engine</h2>
        <p className="mt-1 mb-3 text-ink-2">Run on the server now, not stored results.</p>
        {checks.error && <p role="alert" className="text-[#ff9a9f]">{checks.error.message}</p>}
        {checks.data && (
          <Table
            caption="Validation checks"
            head={["Check", "What is compared", "Result", "Limit", ""]}
            align={["l", "l", "r", "r", "l"]}
            rows={checks.data.checks.map((c) => [c.name, c.what, `${sig(c.value)} ${c.unit}`, `${sig(c.limit)} ${c.unit}`, <Status key="s" tone={c.ok ? "ok" : "fail"}>{c.ok ? "Within limit" : "Outside limit"}</Status>])}
          />
        )}
      </section>
    </div>
  );
}

function Settings({ q, set, error }: { q: PropagateRequest; set: (p: Partial<PropagateRequest>) => void; error: string | null }) {
  const presets: { label: string; o: OrbitConfig }[] = [
    { label: "Low orbit, 420 km", o: START.orbit },
    { label: "Sun-synchronous, 700 km", o: { altitude_m: 700_000, eccentricity: 0.001, inclination_deg: 98.19, raan_deg: 90, arg_periapsis_deg: 90, true_anomaly_deg: 0 } },
    { label: "Navigation orbit, 20,180 km", o: { altitude_m: 20_180_000, eccentricity: 0.01, inclination_deg: 55, raan_deg: 0, arg_periapsis_deg: 0, true_anomaly_deg: 0 } },
    { label: "Transfer orbit, 300 to 35,786 km", o: { altitude_m: 18_043_000, eccentricity: 0.72655, inclination_deg: 28.5, raan_deg: 0, arg_periapsis_deg: 180, true_anomaly_deg: 0 } },
    { label: "Geostationary, 35,786 km", o: { altitude_m: 35_786_000, eccentricity: 0, inclination_deg: 0, raan_deg: 0, arg_periapsis_deg: 0, true_anomaly_deg: 0 } },
  ];
  return (
    <>
      <Section title="Orbit">
        <Select
          className="mb-2 w-full!"
          label="Example orbit"
          placeholder="Choose an example orbit"
          value={presets.find((p) => JSON.stringify(p.o) === JSON.stringify(q.orbit))?.label}
          options={presets.map((p) => ({ value: p.label, label: p.label }))}
          onChange={(l) => {
            const o = presets.find((p) => p.label === l)!.o;
            set({ orbit: o, step_s: o.altitude_m > 5e6 ? 60 : 10 });
          }}
        />
        <OrbitForm
          c={{ orbit: q.orbit }}
          advanced
          check={{ at: (k) => (k === "orbit" && error ? error : undefined) }}
          patch={(fn) => {
            const c = { orbit: { ...q.orbit } };
            fn(c);
            set(c);
          }}
        />
      </Section>
      <Section title="Propagation">
        <div className="grid gap-2">
          <Field label="Integrator">
            <Select label="Integrator" value={q.integrator} options={METHODS.map((m) => ({ value: m.value, label: m.label }))} onChange={(integrator) => set({ integrator })} />
          </Field>
          <NumberField label={q.integrator === "dopri54" ? "Largest step" : "Step"} unit="s" min={0.1} max={600} step={5} value={q.step_s} onChange={(step_s) => set({ step_s })} />
          {q.integrator === "dopri54" && <NumberField label="Relative tolerance" min={1e-13} max={1e-4} value={q.relative_tolerance} onChange={(relative_tolerance) => set({ relative_tolerance })} />}
          <NumberField label="Length" unit="orbits" min={0.1} max={60} step={1} value={q.orbits} onChange={(orbits) => set({ orbits })} />
          <Switch label="J2 oblateness" hint="Turns the orbit plane and the perigee" checked={q.j2} onChange={(j2) => set({ j2 })} />
          <Switch label="Atmospheric drag" checked={q.drag} onChange={(drag) => set({ drag })} />
          {q.drag && <NumberField label="Drag area over mass" unit="m²/kg" min={0} max={1} step={0.005} value={q.ballistic_m2_per_kg} onChange={(ballistic_m2_per_kg) => set({ ballistic_m2_per_kg })} hint="Drag coefficient times area, divided by mass" />}
        </div>
      </Section>
    </>
  );
}

export function OrbitalPage() {
  const [q, setQ] = useState(START);
  const [tab, setTab] = useState<Tab>("orbit");
  const { result, error, busy } = usePropagation(q);
  const set = (p: Partial<PropagateRequest>) => setQ((o) => ({ ...o, ...p }));
  return (
    <Workbench
      id="orbital"
      title="Orbital mechanics"
      about={{
        ask: "What shapes an orbit?",
        text: "Six numbers describe it completely. Open the settings, change the altitude or the eccentricity, and see how the speed and the period follow.",
        lesson: "elements",
      }}
      timeline={false}
      bar={
        <>
          <Segmented<Tab> label="View" value={tab} onChange={setTab} options={[{ value: "orbit", label: "Orbit" }, { value: "frames", label: "Coordinates" }, { value: "accuracy", label: "Accuracy" }]} />
          <span className="text-sm text-ink-3" aria-live="polite">
            {error ? <span className="text-[#ff9a9f]">{error}</span> : busy && !result ? "Computing" : result?.note ? result.note : ""}
          </span>
        </>
      }
      left={{ title: "Orbit settings", body: <Settings q={q} set={set} error={error} /> }}
      right={tab === "orbit" ? { title: "State and elements", body: <Now result={result} q={q} /> } : undefined}
    >
      {tab === "orbit" ? <OrbitTab result={result} q={q} /> : tab === "frames" ? <FramesTab q={q} /> : <AccuracyTab q={q} />}
    </Workbench>
  );
}
