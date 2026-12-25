"use client";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { feedback } from "@/lib/demos";
import { fixed } from "@/lib/format";
import { History } from "@/lib/history";
import { useApi } from "@/lib/use-api";
import { C } from "../charts/defs";
import { Plot } from "../charts/plot";
import { dockChecks } from "../mission/telemetry";
import { cx, Status } from "../ui/basic";
import { Demo, Eq, Example, H, Limits, M, P, Slider, Terms } from "./parts";

function FeedbackDemo() {
  const [w, setW] = useState(0.05);
  const [zeta, setZeta] = useState(1);
  const [limit, setLimit] = useState(0.03);
  const run = useMemo(() => feedback({ w, zeta, limit, x0: 10, tEnd: 400 }), [w, zeta, limit]);
  return (
    <Demo
      title="stiffness, damping and a thrust limit"
      intro="A chaser is 10 m off its path. The law pushes it back. Orbital effects are left out here."
      controls={
        <>
          <Slider label="Natural frequency ω" value={w} onChange={setW} min={0.005} max={0.2} step={0.005} show={`${fixed(w, 3)} rad/s`} />
          <Slider label="Damping ζ" value={zeta} onChange={setZeta} min={0.1} max={2} step={0.05} show={fixed(zeta, 2)} />
          <Slider label="Largest acceleration" value={limit} onChange={setLimit} min={0.002} max={0.1} step={0.002} show={`${fixed(limit * 1000, 0)} mm/s²`} />
        </>
      }
      values={[
        ["Within 2 % after", run.settled === null ? "Not in 400 s" : `${fixed(run.settled, 0)} s`],
        ["Overshoot", `${fixed(run.overshoot, 2)} m`],
        ["Δv used", `${fixed(run.deltaV, 3)} m/s`],
        ["Time at the thrust limit", `${fixed(run.saturated, 0)} s`],
      ]}
    >
      <Plot
        className="h-full"
        title="Distance from the path"
        unit="m"
        x="Time (s)"
        y="m"
        wheel={false}
        version={run}
        fit={[0, 400, -10, 11]}
        limits={[{ value: 0, label: "Path" }]}
        frame={() => ({ lines: [{ key: "x", label: "Distance", color: C.truth, x: run.t, y: run.x }] })}
      />
    </Demo>
  );
}

export function Guidance() {
  return (
    <>
      <P>Guidance decides where the spacecraft should be and how it gets back when it is not there. In this simulator both parts are separate: one reference path for all laws, and five laws that turn the distance from it into thrust. That makes them comparable.</P>
      <Eq note="e is the position error, reference minus estimate.">{"\\mathbf e = \\mathbf r_{\\text{ref}} - \\hat{\\mathbf r}, \\qquad \\dot{\\mathbf e} = \\dot{\\mathbf r}_{\\text{ref}} - \\hat{\\dot{\\mathbf r}}"}</Eq>
      <H>Feedback on position and velocity</H>
      <P>Thrust changes velocity, not position. A law that reacts to position alone swings around the path for ever. The velocity term is what brings it to rest.</P>
      <Eq>{"\\mathbf a = \\omega^{2}\\,\\mathbf e + 2\\zeta\\omega\\,\\dot{\\mathbf e}"}</Eq>
      <Terms
        rows={[
          ["\\omega", "Natural frequency: how quickly the law reacts", "rad/s"],
          ["\\zeta", "Damping: below 1 it overshoots, at 1 it returns fastest without overshoot", "none"],
          ["\\Delta v", "Sum of all velocity changes: the currency of spaceflight, since propellant follows from it", "m/s"],
        ]}
      />
      <Example title="how much thrust does a gain ask for?">
        <P>With ω = 0.05 rad/s, an error of 10 m asks for 0.05² × 10 = 0.025 m/s². The chaser in the examples has 420 N and 6,500 kg, so it can give 420 / 6,500 = {fixed(420 / 6500, 3)} m/s². An error above about {fixed(420 / 6500 / 0.0025, 0)} m would already reach that limit.</P>
      </Example>
      <FeedbackDemo />
      <H>The five laws</H>
      <Terms
        heads={["Law", "How it works", "Settings"]}
        rows={[
          ["\\text{Proportional}", "Error gives a wanted velocity, velocity error gives thrust. Simple, but a steady push such as orbital gravity leaves a lasting offset.", "2 gains"],
          ["\\text{PID}", "The formula above plus an integral term that learns steady disturbances. The integral stops while thrust is at its limit.", "3 settings"],
          ["\\text{LQR}", "Computes its gains from the Clohessy-Wiltshire model and three scales: what error, speed and thrust count as large.", "3 scales"],
          ["\\text{CW targeting}", "Asks which velocity would meet the reference a few minutes ahead, and gives the difference as a short pulse. Coasts in between.", "intervals"],
          ["\\text{MPC}", "Plans the thrust over a horizon at every step with the limits on thrust, corridor and speed inside the plan, then uses only the first move.", "horizon, weights"],
        ]}
      />
      <H>The best gain</H>
      <P>
        LQR and MPC minimise a cost that adds up errors and thrust. Large <M>{"\\mathbf Q"}</M> asks for accuracy, large <M>{"\\mathbf R"}</M> asks for economy.
      </P>
      <Eq>{"J = \\int \\left(\\mathbf x^{T}\\mathbf Q\\,\\mathbf x + \\mathbf u^{T}\\mathbf R\\,\\mathbf u\\right)dt"}</Eq>
      <H>Comparing them fairly</H>
      <Limits items={["One run says little: a law can be lucky with its noise. An experiment in the Research Lab runs each law with the same set of seeds and shows the spread.", "There is no overall winner. Accuracy, Δv, computing time and behaviour near limits pull in different directions.", "Every law here sees the estimate, never the truth. A noisy filter makes the best law look bad."]} />
    </>
  );
}

function ContactDemo() {
  const model = useApi("model", api.model, 1e9);
  const [lat, setLat] = useState(0.06);
  const [speed, setSpeed] = useState(0.06);
  const [tilt, setTilt] = useState(1);
  const [roll, setRoll] = useState(0.5);
  const c = model.data?.defaults;
  const checks = useMemo(() => {
    if (!c) return [];
    const h = History.fromColumns(1, { t: [0], lateral: [lat], closing: [speed], latspeed: [0.004], orient: [tilt], roll: [roll], angrate: [0.02], nav3s: [0.05] });
    return dockChecks(h, 0, c);
  }, [c, lat, speed, tilt, roll]);
  const failed = checks.filter((q) => q.ok === false);
  const k = 95 / 0.4;
  const tol = c?.docking.lateral_tolerance_m ?? 0.12;
  return (
    <Demo
      title="would this contact count?"
      intro="The tolerances are the default values of a scenario. Move the chaser out of them, one at a time."
      controls={
        <>
          <Slider label="Lateral offset" value={lat} onChange={setLat} min={0} max={0.4} step={0.01} show={`${fixed(lat, 2)} m`} />
          <Slider label="Closing speed" value={speed} onChange={setSpeed} min={0} max={0.25} step={0.005} show={`${fixed(speed, 3)} m/s`} />
          <Slider label="Orientation error" value={tilt} onChange={setTilt} min={0} max={8} step={0.1} show={`${fixed(tilt, 1)}°`} />
          <Slider label="Roll error" value={roll} onChange={setRoll} min={0} max={8} step={0.1} show={`${fixed(roll, 1)}°`} />
        </>
      }
    >
      <div className="grid h-full grid-cols-[minmax(0,1fr)] content-center gap-3 overflow-auto p-4 sm:grid-cols-[13rem_minmax(0,1fr)] sm:items-center">
        <svg viewBox="-110 -110 220 220" className="mx-auto hidden w-full max-w-52 sm:block" role="img" aria-label={`Chaser port ${fixed(lat, 2)} metres from the axis, limit ${tol} metres`}>
          <circle r="100" fill="none" stroke={C.target} strokeWidth="2" />
          <circle r={tol * k} fill="rgb(255 184 74 / 0.08)" stroke="#ffb84a" strokeDasharray="4 3" />
          <path d="M-100 0H100M0 -100V100" stroke="#2a3b55" />
          <g transform={`translate(${lat * k * 0.8} ${-lat * k * 0.6}) rotate(${roll})`} stroke={C.truth} fill="none" strokeWidth="2">
            <ellipse rx={Math.round(6200 * Math.cos((tilt * Math.PI) / 180)) / 100} ry="62" />
            <path d="M-10 0H10M0 -10V10M0 -62V-74" />
          </g>
        </svg>
        <div>
          <p className="mb-2 text-md font-medium">
            {!c ? "Loading the tolerances" : <Status tone={failed.length ? "fail" : "ok"}>{failed.length ? "Docking failed" : "Docked"}</Status>}
          </p>
          <ul>
            {checks.map((q) => (
              <li key={q.label} className="flex h-6 items-center gap-2">
                <Status tone={q.ok ? "ok" : "fail"}>
                  <span className="sr-only">{q.ok ? "Inside" : "Outside"}</span>
                </Status>
                <span className={cx("min-w-0 flex-1 truncate", q.ok ? "text-ink-3" : "text-ink")}>{q.label}</span>
                <span className="num">{q.value}</span>
                <span className="num w-28 text-right text-sm text-ink-3">
                  {q.limit} {q.unit}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Demo>
  );
}

export function Docking() {
  return (
    <>
      <P>Reaching the target is not docking. At the moment of contact seven conditions must hold at once, and the engine checks each of them on the true state. If one fails, the run ends as failed, however good the approach looked.</P>
      <H>Port to port</H>
      <P>
        Distance is measured between the two docking ports, not between the centres of mass. With <M>{"\\mathbf d"}</M> from the target port to the chaser port and <M>{"\\mathbf u"}</M> along the axis of the target port, the offset splits into two parts.
      </P>
      <Eq>{"g = \\mathbf d\\cdot\\mathbf u, \\qquad \\ell = \\left|\\mathbf d - g\\,\\mathbf u\\right|"}</Eq>
      <Terms
        rows={[
          ["g", "Gap along the port axis. Contact is at zero.", "m"],
          ["\\ell", "Lateral offset from the axis", "m"],
          ["\\theta", "Orientation error: angle between the two docking axes", "deg"],
          ["\\varphi", "Roll error about the docking axis", "deg"],
        ]}
      />
      <Example title="why pointing matters twice">
        <P>The port of the chaser sits 3.55 m in front of its centre of mass. A pointing error of 2° moves the port sideways by 3.55 × sin 2° = {fixed(3.55 * Math.sin((2 * Math.PI) / 180), 3)} m. That alone is the whole lateral tolerance of 0.12 m, even with a centre of mass exactly on the axis.</P>
      </Example>
      <ContactDemo />
      <H>The way there</H>
      <P>The mission moves through phases. A phase ends when its conditions are met and have stayed met, never because time has passed.</P>
      <ol className="my-3 max-w-[72ch] list-decimal pl-6 leading-relaxed text-ink-2 marker:text-ink-3">
        <li className="my-1">Rendezvous: a transfer arc to the first hold point, planned to stay outside the keep-out sphere.</li>
        <li className="my-1">Approach: along the port axis inside a corridor, with a closing-speed limit that shrinks with the distance.</li>
        <li className="my-1">Alignment: hold in front of the port until offset, pointing and rates have been inside their limits long enough.</li>
        <li className="my-1">Docking validation: the last metres at contact speed, and the check at contact.</li>
      </ol>
      <Eq note="Limits during the approach: base speed plus an allowance per metre of gap.">{"v_{\\max}(g) = v_{\\text{base}} + k\\,g"}</Eq>
      <H>Limits of the model</H>
      <Limits items={["The tolerances are assumptions of the scenario. They are not the limits of any real docking system.", "The run ends at contact. Capture, latching, bouncing off and loads in the structure are not simulated.", "The target holds its attitude or turns slowly in a prescribed way. A tumbling target is outside this model.", "Exhaust from the thrusters does not push the target."]} />
    </>
  );
}
