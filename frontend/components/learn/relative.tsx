"use client";
import { useMemo, useState } from "react";
import { fromLvlh, kepler, stateFrom, toLvlh } from "@/lib/demos";
import { cwPosition, MU, R_EARTH } from "@/lib/astro/orbit";
import { fixed, grouped, sig } from "@/lib/format";
import { C } from "../charts/defs";
import { Plot } from "../charts/plot";
import { Demo, Eq, Example, H, Limits, M, P, Slider, Terms } from "./parts";

const A = R_EARTH + 420e3;
const N = Math.sqrt(MU / A ** 3);
const T = (2 * Math.PI) / N;
const target = stateFrom(A, 0, 0.9, 0.7, 0, 0);
const MARK = { x: 0, y: 0, color: C.target, label: "Target", shape: "square" as const };

function DifferenceDemo() {
  const [da, setDa] = useState(0);
  const [ecc, setEcc] = useState(400);
  const [tilt, setTilt] = useState(0);
  const run = useMemo(() => {
    // The chaser starts at its perigee, so the ellipse starts at the lowest point.
    const chaser = stateFrom(A + da, ecc / A, 0.9 + tilt / A, 0.7, 0, 0);
    const [x, y, z]: number[][] = [[], [], []];
    const M = 360;
    for (let k = 0; k <= M; k++) {
      const t = (2 * T * k) / M;
      const p = toLvlh(kepler(target, t), kepler(chaser, t).r);
      x.push(p[0]);
      y.push(p[1]);
      z.push(p[2]);
    }
    return { x, y, side: Math.max(...z.map(Math.abs)), drift: y[M] / 2 - y[0] / 2 };
  }, [da, ecc, tilt]);
  return (
    <Demo
      title="two orbits, one difference"
      intro="Both spacecraft follow exact two-body orbits. The plot shows the chaser as the target sees it, over two orbits."
      controls={
        <>
          <Slider label="Difference in semi-major axis" value={da} onChange={setDa} min={-300} max={300} step={10} show={`${da} m`} />
          <Slider label="Difference in eccentricity, a × e" value={ecc} onChange={setEcc} min={0} max={1000} step={20} show={`${ecc} m`} />
          <Slider label="Difference in inclination, a × i" value={tilt} onChange={setTilt} min={0} max={1000} step={20} show={`${tilt} m`} />
        </>
      }
      values={[
        ["Drift per orbit", `${grouped(run.drift, 0)} m`],
        ["Predicted, −3π Δa", `${grouped(-3 * Math.PI * da, 0)} m`],
        ["Largest sideways distance", `${grouped(run.side)} m`],
      ]}
    >
      <Plot
        className="h-full"
        title="Relative path, LVLH"
        unit="m"
        x="Along-track (m)"
        y="Radial (m)"
        equal
        wheel={false}
        version={run}
        frame={() => ({ lines: [{ key: "p", label: "Chaser", color: C.truth, x: run.y, y: run.x, arrows: true }], marks: [MARK] })}
      />
    </Demo>
  );
}

export function RelativeMotion() {
  return (
    <>
      <P>Seen from the ground, two spacecraft near each other both race around the Earth at almost 8 km/s. Seen from one of them, the other moves slowly along curves that look strange at first: push forward, and you end up behind.</P>
      <H>Why braking makes you faster</H>
      <P>
        A burn against the direction of flight lowers the orbit. A lower orbit is shorter and has a higher speed, so after a while the spacecraft that braked is ahead. A burn forward raises the orbit and lets the spacecraft fall behind. The size of the effect follows from the period: a semi-major axis that is smaller by <M>{"\\Delta a"}</M> gains <M>{"3\\pi\\,\\Delta a"}</M> of distance on every orbit.
      </P>
      <Eq>{"\\Delta y_{\\text{per orbit}} \\approx -3\\pi\\,\\Delta a"}</Eq>
      <Example title="catching up from 2.5 km behind">
        <P>
          The chaser should close 2,500 m within two orbits, so it has to gain 1,250 m on each. That needs an orbit lower by 1,250 / 3π = {fixed(1250 / (3 * Math.PI), 0)} m. The speed of closing comes from physics alone, without any thrust along the way.
        </P>
      </Example>
      <DifferenceDemo />
      <H>What each difference does</H>
      <Limits items={["Semi-major axis: steady drift. It must be zero for two spacecraft to stay together.", "Eccentricity: a closed ellipse around the target, twice as long along the orbit as it is high. The chaser goes round once per orbit.", "Inclination or node: a sideways swing, also once per orbit, independent of the other two."]} />
      <H>Words used in rendezvous</H>
      <Terms
        heads={["Word", "Meaning", "Axis"]}
        rows={[
          ["\\text{V-bar}", "Line along the direction of flight. A chaser at rest on it stays there without thrust.", "y"],
          ["\\text{R-bar}", "Line to the centre of the Earth. A chaser at rest on it drifts away, so an approach along it slows down by itself.", "x"],
          ["\\text{H-bar}", "Line across the orbital plane.", "z"],
          ["\\text{Hold point}", "Place at a fixed distance where the approach stops until all conditions are met.", ""],
        ]}
      />
    </>
  );
}

function CwDemo() {
  const [x0, setX0] = useState(-100);
  const [extra, setExtra] = useState(0);
  const [size, setSize] = useState(0);
  const run = useMemo(() => {
    const k = 10 ** size;
    const p = [x0 * k, -500 * k, 0];
    const v = [0, -2 * N * x0 * k + (extra / 1000) * k, 0];
    const chaser = fromLvlh(target, p, v);
    const [x, y, lx, ly]: number[][] = [[], [], [], []];
    const M = 240;
    let worst = 0;
    for (let q = 0; q <= M; q++) {
      const t = (1.5 * T * q) / M;
      const e = toLvlh(kepler(target, t), kepler(chaser, t).r);
      const l = cwPosition(N, [...p, ...v], t, [0, 0, 0]);
      x.push(e[0]);
      y.push(e[1]);
      lx.push(l[0]);
      ly.push(l[1]);
      worst = Math.max(worst, Math.hypot(e[0] - l[0], e[1] - l[1]));
    }
    return { x, y, lx, ly, worst, far: Math.max(...x.map((q, j) => Math.hypot(q, y[j]))) };
  }, [x0, extra, size]);
  return (
    <Demo
      title="the linear model against the exact one"
      intro="One and a half orbits of free drift. Raise the scale to see where the linear equations stop being good enough."
      controls={
        <>
          <Slider label="Radial start" value={x0} onChange={setX0} min={-200} max={200} step={10} show={`${x0} m`} />
          <Slider label="Speed beyond the closed ellipse" value={extra} onChange={setExtra} min={-100} max={100} step={5} show={`${extra} mm/s`} />
          <Slider label="Scale of everything" value={size} onChange={setSize} min={0} max={2.7} step={0.1} show={`× ${sig(10 ** size, 2)}`} />
        </>
      }
      values={[
        ["Largest separation", `${grouped(run.far / 1000, 2)} km`],
        ["Largest error of the model", `${sig(run.worst, 3)} m`],
        ["Error, share of separation", `${sig((100 * run.worst) / run.far, 2)} %`],
      ]}
    >
      <Plot
        className="h-full"
        title="Free drift, LVLH"
        unit="m"
        x="Along-track (m)"
        y="Radial (m)"
        equal
        wheel={false}
        version={run}
        legend={[{ label: "Exact", color: C.truth }, { label: "Linear model", color: C.reference, dash: true }]}
        frame={() => ({
          lines: [
            { key: "e", label: "Exact", color: C.truth, x: run.y, y: run.x },
            { key: "l", label: "Linear model", color: C.reference, x: run.ly, y: run.lx, dash: true },
          ],
          marks: [MARK, { x: run.y[0], y: run.x[0], color: C.truth, label: "Start", shape: "ring" }],
        })}
      />
    </Demo>
  );
}

export function Clohessy() {
  const dv = 0.1;
  return (
    <>
      <P>The Clohessy-Wiltshire equations describe the motion of one spacecraft relative to another in simple linear form. Planning, filtering and three of the five guidance laws in this simulator use them. The true motion never does.</P>
      <H>The equations</H>
      <Eq note="x radial, y along-track, z cross-track; a is thrust acceleration.">{"\\begin{aligned}\\ddot x &= 3n^{2}x + 2n\\dot y + a_x\\\\ \\ddot y &= -2n\\dot x + a_y\\\\ \\ddot z &= -n^{2}z + a_z\\end{aligned}"}</Eq>
      <Terms
        rows={[
          ["n", "Mean motion of the target, 2π divided by the period", "rad/s"],
          ["3n^2x", "Gravity minus centrifugal effect: anything below the target is pulled further down", "m/s²"],
          ["2n\\dot y,\\;2n\\dot x", "Coriolis terms, because the frame turns", "m/s²"],
          ["-n^2z", "Restoring term: sideways motion swings back", "m/s²"],
        ]}
      />
      <H>Solution without thrust</H>
      <P>Without thrust the equations can be solved exactly. That is why the engine can plan a two-burn transfer at once: it asks which starting speed leads to the goal after a chosen time.</P>
      <Eq>{"\\begin{aligned} x(t) &= (4-3\\cos nt)\\,x_0 + \\frac{\\sin nt}{n}\\,\\dot x_0 + \\frac{2}{n}(1-\\cos nt)\\,\\dot y_0\\\\ y(t) &= 6(\\sin nt - nt)\\,x_0 + y_0 - \\frac{2}{n}(1-\\cos nt)\\,\\dot x_0 + \\frac{4\\sin nt - 3nt}{n}\\,\\dot y_0\\end{aligned}"}</Eq>
      <P>
        The terms with <M>{"nt"}</M> outside a sine grow for ever. They cancel when <M>{"\\dot y_0 = -2n x_0"}</M>. Then the path is a closed ellipse, and a chaser can circle the target without spending propellant.
      </P>
      <Example title="a push of 0.1 m/s forward">
        <P>
          From rest at the origin with 0.1 m/s along the orbit, after one full turn <M>{"nt = 2\\pi"}</M> the sine is zero and y = −3 × 2π / n × 0.1 = {grouped((-6 * Math.PI * dv) / N, 0)} m. A gentle push forward leaves the chaser almost {fixed((6 * Math.PI * dv) / N / 1000, 1)} km behind.
        </P>
      </Example>
      <CwDemo />
      <H>Assumptions</H>
      <Limits items={["The target flies a circular orbit. The default eccentricity of 0.0005 is small enough for the equations.", "The separation is small compared with the radius of the orbit. The error grows with the square of the distance.", "Only point-mass gravity acts on both. Differences in drag and J2 are missing.", "The engine watches the separation and reports when the linear model is used beyond the range set in the scenario."]} />
      <P>For an eccentric target the equations of Yamanaka and Ankersen replace them. They are listed in the research library; this simulator does not implement them.</P>
    </>
  );
}
