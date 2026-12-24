"use client";
import { RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { averaging, filter1d } from "@/lib/demos";
import { fixed, sig } from "@/lib/format";
import { C } from "../charts/defs";
import { Plot } from "../charts/plot";
import { Button } from "../ui/basic";
import { Demo, Eq, Example, H, Limits, M, P, Slider, Terms } from "./parts";

const seq = (n: number) => Array.from({ length: n }, (_, k) => k + 1);

function AverageDemo() {
  const [sigma, setSigma] = useState(0.5);
  const [n, setN] = useState(60);
  const [seed, setSeed] = useState(1);
  const run = useMemo(() => averaging(10, sigma, n, seed), [sigma, n, seed]);
  const k = seq(n);
  const err = run.mean.at(-1)! - 10;
  return (
    <Demo
      title="how much does averaging help?"
      intro="A sensor reads a distance of exactly 10 m again and again. The line is the mean of all readings so far."
      controls={
        <>
          <Slider label="Sensor noise, 1σ" value={sigma} onChange={setSigma} min={0.05} max={2} step={0.05} show={`${fixed(sigma, 2)} m`} />
          <Slider label="Number of readings" value={n} onChange={setN} min={2} max={400} step={1} show={String(n)} />
          <Button size="sm" onClick={() => setSeed((s) => s + 1)}>
            <RefreshCw size={13} aria-hidden /> New noise
          </Button>
        </>
      }
      values={[
        ["Mean", `${fixed(run.mean.at(-1), 3)} m`],
        ["Actual error", `${fixed(err, 3)} m`],
        ["Expected error, σ/√N", `${fixed(sigma / Math.sqrt(n), 3)} m`],
      ]}
    >
      <Plot
        className="h-full"
        title="Readings and their mean"
        unit="m"
        x="Reading"
        y="m"
        wheel={false}
        version={run}
        legend={[{ label: "Readings", color: C.measured, mark: true }, { label: "Mean", color: C.estimate }, { label: "3σ of the mean", color: "#9a87ff", dash: true }]}
        frame={() => ({
          lines: [
            { key: "z", label: "Reading", color: C.measured, x: k, y: run.z, dots: true },
            { key: "u", label: "+3σ", color: "#9a87ff", x: k, y: run.bound.map((b) => 10 + b), dash: true, width: 1.5 },
            { key: "d", label: "−3σ", color: "#9a87ff", x: k, y: run.bound.map((b) => 10 - b), dash: true, width: 1.5 },
            { key: "m", label: "Mean", color: C.estimate, x: k, y: run.mean },
          ],
        })}
      />
    </Demo>
  );
}

export function Estimation() {
  return (
    <>
      <P>A spacecraft does not know where it is. It has sensors, and each reading is a little wrong. Estimation turns many imperfect readings into one best guess together with an honest statement of how good that guess is.</P>
      <H>Three versions of the same quantity</H>
      <Terms
        rows={[
          ["\\mathbf x", "Truth. Exists only inside the simulator. Guidance never sees it.", "state"],
          ["\\mathbf z", "Measurement: truth plus noise, sometimes missing, sometimes far off", "sensor"],
          ["\\hat{\\mathbf x}", "Estimate: what the spacecraft believes. Guidance works with this.", "state"],
          ["\\mathbf P", "Covariance: the size of the error the estimator expects", "state²"],
        ]}
      />
      <P>The colours follow this everywhere: blue is truth, grey is measured, cyan is estimated and violet shows uncertainty.</P>
      <H>Noise</H>
      <P>
        The simulated sensors add random errors with a normal distribution. Its width is the standard deviation <M>{"\\sigma"}</M>. About 68 % of errors are smaller than 1σ and 99.7 % are smaller than 3σ, which is why limits are often drawn at 3σ.
      </P>
      <Eq note="Averaging N independent readings of a constant makes the error smaller by the square root of N.">{"\\sigma_{\\text{mean}} = \\frac{\\sigma}{\\sqrt N}"}</Eq>
      <Example title="from 3 cm to 3 mm">
        <P>A range sensor with 1σ = 0.03 m should give 0.003 m. That takes (0.03 / 0.003)² = 100 readings. For another factor of ten it would take 10,000, and by then the spacecraft has moved. Averaging alone is not enough for something that moves.</P>
      </Example>
      <AverageDemo />
      <H>What sensors are modelled</H>
      <Limits items={["Relative state: position and velocity in all three axes, as from relative satellite navigation.", "Range and bearing: distance and two angles, as from a camera with a laser ranger. Velocity has to be inferred from the change.", "Noise has a constant floor and a part that grows with distance. Readings can drop out, and rare outliers can be switched on.", "Biases, delays and wrong clock times are not modelled. Real navigation spends much of its effort on exactly those."]} />
    </>
  );
}

function FilterDemo() {
  const [q, setQ] = useState(Math.log10(0.02));
  const [r, setR] = useState(0.5);
  const [seed, setSeed] = useState(1);
  const run = useMemo(() => filter1d({ q: 10 ** q, r, trueQ: 0.02, trueR: 0.5, seed }), [q, r, seed]);
  const raw = Math.sqrt(run.noise.reduce((s, e) => s + e * e, 0) / run.noise.length);
  return (
    <Demo
      title="tune a filter"
      intro="One axis. The true motion is disturbed by 0.02 m/s² and the sensor is wrong by 0.5 m. Tell the filter something else and watch its confidence."
      controls={
        <>
          <Slider label="Assumed disturbance" value={q} onChange={setQ} min={-4} max={0} step={0.05} show={`${sig(10 ** q, 2)} m/s²`} />
          <Slider label="Assumed sensor noise, 1σ" value={r} onChange={setR} min={0.05} max={3} step={0.05} show={`${fixed(r, 2)} m`} />
          <Button size="sm" onClick={() => setSeed((s) => s + 1)}>
            <RefreshCw size={13} aria-hidden /> New noise
          </Button>
        </>
      }
      values={[
        ["RMS error of the sensor", `${fixed(raw, 3)} m`],
        ["RMS error of the filter", `${fixed(run.rms, 3)} m`],
        ["Mean NIS, 1 expected", fixed(run.nis, 2)],
        ["Inside 3σ", `${fixed(run.inside * 100, 0)} %`],
      ]}
    >
      <Plot
        className="h-full"
        title="Position error"
        unit="m"
        x="Time (s)"
        y="m"
        wheel={false}
        version={run}
        fit={[0, 300, -2.2, 2.2]}
        legend={[{ label: "Sensor", color: C.measured, mark: true }, { label: "Filter", color: C.estimate }, { label: "Its own 3σ", color: "#9a87ff", dash: true }]}
        frame={() => ({
          lines: [
            { key: "z", label: "Sensor", color: C.measured, x: run.t, y: run.noise, dots: true, alpha: 0.6 },
            { key: "u", label: "+3σ", color: "#9a87ff", x: run.t, y: run.bound, dash: true, width: 1.5 },
            { key: "d", label: "−3σ", color: "#9a87ff", x: run.t, y: run.bound.map((b) => -b), dash: true, width: 1.5 },
            { key: "e", label: "Filter", color: C.estimate, x: run.t, y: run.error },
          ],
        })}
      />
    </Demo>
  );
}

export function Kalman() {
  const [P0, R0] = [4, 1];
  const K = P0 / (P0 + R0);
  return (
    <>
      <P>A Kalman filter knows how things move. Between two readings it predicts where the spacecraft should be, and at each reading it corrects the prediction. How strongly it corrects depends on which of the two it trusts more.</P>
      <H>Predict</H>
      <Eq note="Φ moves the state forward with the Clohessy-Wiltshire solution, Γu adds the commanded thrust, Q admits that the model is not perfect.">{"\\hat{\\mathbf x}^{-} = \\Phi\\,\\hat{\\mathbf x} + \\Gamma\\,\\mathbf u, \\qquad \\mathbf P^{-} = \\Phi\\,\\mathbf P\\,\\Phi^{T} + \\mathbf Q"}</Eq>
      <H>Correct</H>
      <Eq note="The bracket is the innovation: what was measured minus what was expected.">{"\\hat{\\mathbf x} = \\hat{\\mathbf x}^{-} + \\mathbf K\\left(\\mathbf z - \\mathbf H\\hat{\\mathbf x}^{-}\\right), \\qquad \\mathbf K = \\mathbf P^{-}\\mathbf H^{T}\\left(\\mathbf H\\mathbf P^{-}\\mathbf H^{T} + \\mathbf R\\right)^{-1}"}</Eq>
      <Terms
        rows={[
          ["\\mathbf P", "Covariance of the estimate. Grows while predicting, shrinks with each reading.", "m², m²/s²"],
          ["\\mathbf Q", "Process noise: how far the true motion may differ from the model per step", "m², m²/s²"],
          ["\\mathbf R", "Covariance of the measurement noise", "m², rad²"],
          ["\\mathbf H", "Which parts of the state the sensor sees", "none"],
          ["\\mathbf K", "Gain. Near 1 the filter follows the sensor, near 0 it follows its model.", "none"],
        ]}
      />
      <Example title="one number, one correction">
        <P>
          The filter expects 100 m with a variance of {P0} m². The sensor reads 103 m with a variance of {R0} m². The gain is {P0} / ({P0} + {R0}) = {fixed(K, 1)}, so the new estimate is 100 + {fixed(K, 1)} × 3 = {fixed(100 + 3 * K, 1)} m. The variance falls to (1 − {fixed(K, 1)}) × {P0} = {fixed((1 - K) * P0, 1)} m², better than either source alone.
        </P>
      </Example>
      <FilterDemo />
      <H>Is the filter honest?</H>
      <P>A filter can be wrong and sure of itself. Two numbers show it. NIS compares each innovation with its expected size, and can be computed on board. NEES compares the true error with the covariance, and needs the truth, so only a simulation can give it.</P>
      <Eq>{"\\text{NIS} = \\boldsymbol\\nu^{T}\\mathbf S^{-1}\\boldsymbol\\nu, \\qquad \\text{NEES} = (\\mathbf x-\\hat{\\mathbf x})^{T}\\mathbf P^{-1}(\\mathbf x-\\hat{\\mathbf x})"}</Eq>
      <P>On average NIS should equal the number of measured values and NEES the number of estimated states, 6 in this simulator. Clearly higher means too confident. Clearly lower means too careful.</P>
      <H>In the engine</H>
      <Limits items={["With the relative-state sensor the measurement is linear and the filter is a standard Kalman filter. Range and bearing are not linear, so an extended Kalman filter takes the slope at the current estimate.", "A reading whose NIS exceeds the chosen probability gate is rejected. After ten rejections in a row the reading is accepted, because then the filter is more likely to be lost than the sensor.", "The covariance update uses the Joseph form, which keeps P symmetric and positive in floating-point arithmetic."]} />
    </>
  );
}
