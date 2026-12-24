"use client";
import { useMemo, useState } from "react";
import { integrate, stateFrom, type Method } from "@/lib/demos";
import { cross, dot, norm } from "@/lib/astro/math";
import { elements, MU, orbitAround, R_EARTH } from "@/lib/astro/orbit";
import { fixed, grouped, sig } from "@/lib/format";
import { C } from "../charts/defs";
import { Plot } from "../charts/plot";
import { Segmented } from "../ui/basic";
import { Demo, Eq, Example, H, Limits, M, P, Slider, Terms } from "./parts";

const RAD = Math.PI / 180;
/** Server and browser disagree in the last digit of a sine, so drawn coordinates are rounded. */
const px = (v: number) => Math.round(v * 100) / 100;
const circle = (r: number, n = 180): [number, number][] => Array.from({ length: n + 1 }, (_, k) => [r * Math.cos((2 * Math.PI * k) / n), r * Math.sin((2 * Math.PI * k) / n)]);

function OrbitShape() {
  const [alt, setAlt] = useState(420);
  const [share, setShare] = useState(1.08);
  const { x, y, el, v } = useMemo(() => {
    const r = R_EARTH + alt * 1000;
    const v = Math.sqrt(MU / r) * share;
    const R = [r, 0, 0];
    const V = [0, v, 0];
    const pts = new Float64Array(721 * 3);
    orbitAround(R, V, 720, pts);
    const x: number[] = [];
    const y: number[] = [];
    for (let k = 0; k <= 720; k++) {
      x.push((pts[3 * k] + r) / 1000);
      y.push(pts[3 * k + 1] / 1000);
    }
    return { x, y, el: elements(R, V), v };
  }, [alt, share]);
  const hits = el.perigee < 0;
  return (
    <Demo
      title="one speed, one orbit"
      intro="A satellite starts on the right and moves straight up. Only its height and speed decide the rest."
      controls={
        <>
          <Slider label="Starting altitude" value={alt} onChange={setAlt} min={200} max={3000} step={10} show={`${alt} km`} />
          <Slider label="Speed, share of circular speed" value={share} onChange={setShare} min={0.8} max={1.3} step={0.005} show={`${(share * 100).toFixed(1)} %`} />
        </>
      }
      values={[
        ["Speed", `${fixed(v / 1000, 3)} km/s`],
        ["Eccentricity", fixed(el.e, 4)],
        ["Lowest altitude", `${grouped(el.perigee / 1000)} km`],
        ["Highest altitude", `${grouped((el.apogee ?? 0) / 1000)} km`],
        ["Period", hits ? "Hits the Earth" : `${fixed((el.period ?? 0) / 60, 1)} min`],
      ]}
    >
      <Plot
        className="h-full"
        title="Orbit seen from above its plane"
        unit="km"
        x="km"
        y="km"
        equal
        wheel={false}
        version={x}
        frame={() => ({
          lines: [{ key: "o", label: "Orbit", color: hits ? "#e5545b" : C.target, x, y }],
          shapes: [{ points: circle(R_EARTH / 1000), color: "#3e6fa8", fill: "rgb(36 78 130 / 0.45)", closed: true }],
          marks: [{ x: R_EARTH / 1000 + alt, y: 0, color: C.truth, label: "Start" }],
        })}
      />
    </Demo>
  );
}

export function TwoBody() {
  const r = R_EARTH + 420e3;
  const v = Math.sqrt(MU / r);
  const T = 2 * Math.PI * Math.sqrt(r ** 3 / MU);
  return (
    <>
      <P>A spacecraft in orbit is falling all the time. It moves sideways so fast that the ground curves away as quickly as it falls. If gravity of a perfectly round Earth is the only force, the motion has an exact solution, and everything else in this simulator is built on it.</P>
      <H>The equation of motion</H>
      <Eq note="Gravity points to the centre of the Earth and weakens with the square of the distance.">{"\\ddot{\\mathbf r} = -\\frac{\\mu}{r^{3}}\\,\\mathbf r"}</Eq>
      <Terms
        rows={[
          ["\\mathbf r", "Position from the centre of the Earth", "m"],
          ["\\mu", "Gravitational parameter of the Earth, 3.986004418 × 10¹⁴", "m³/s²"],
          ["a", "Semi-major axis, half the length of the ellipse", "m"],
          ["\\varepsilon", "Specific energy, energy per kilogram", "J/kg"],
          ["\\mathbf h", "Specific angular momentum", "m²/s"],
        ]}
      />
      <H>Two things never change</H>
      <P>
        The energy <M>{"\\varepsilon"}</M> and the angular momentum <M>{"\\mathbf h"}</M> stay constant along the orbit. Constant energy fixes the size of the orbit. Constant angular momentum fixes its plane.
      </P>
      <Eq>{"\\varepsilon = \\frac{v^{2}}{2} - \\frac{\\mu}{r} = -\\frac{\\mu}{2a}, \\qquad \\mathbf h = \\mathbf r \\times \\mathbf v"}</Eq>
      <P>That gives two practical checks. Solving the first equation for speed tells you how fast a satellite is at any height, and the period depends on the size of the orbit alone. The engine also uses both constants to test its own integration: if they drift, the numbers are wrong.</P>
      <Eq>{"v = \\sqrt{\\mu\\left(\\frac{2}{r}-\\frac{1}{a}\\right)}, \\qquad T = 2\\pi\\sqrt{\\frac{a^{3}}{\\mu}}"}</Eq>
      <Example title="a circular orbit at 420 km">
        <P>
          The radius is 6,378.137 km + 420 km = {grouped(r / 1000, 3)} km. On a circle <M>{"a = r"}</M>, so the speed is <M>{"\\sqrt{\\mu / r}"}</M> = {fixed(v, 1)} m/s. One turn takes {grouped(T)} s, or {fixed(T / 60, 1)} minutes.
        </P>
      </Example>
      <OrbitShape />
      <H>What the simple picture leaves out</H>
      <Limits items={["The Earth is flattened. The engine can add the largest effect of that, the J2 term, which slowly turns the plane of the orbit.", "Thin air still slows satellites below about 600 km. Drag can be switched on with a simple exponential atmosphere.", "Moon, Sun and solar pressure are not modelled. Over the hours of a rendezvous they matter far less than thruster errors."]} />
    </>
  );
}

/** Orbit in three dimensions, drawn with parallel projection. */
function ElementsDemo() {
  const [e, setE] = useState(0.25);
  const [i, setI] = useState(50);
  const [O, setO] = useState(30);
  const [w, setW] = useState(60);
  const [nu, setNu] = useState(80);
  const a = 12e6;
  const view = useMemo(() => {
    const [az, el] = [-55 * RAD, 24 * RAD];
    const right = [-Math.sin(az), Math.cos(az), 0];
    const toward = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
    const up = cross(toward, right);
    return { right, up, toward };
  }, []);
  const s = stateFrom(a, e, i * RAD, O * RAD, w * RAD, nu * RAD);
  const k = 150 / 15e6;
  const put = (p: number[]) => [px(200 + dot(p, view.right) * k), px(160 - dot(p, view.up) * k)];
  const hidden = (p: number[]) => {
    const d = dot(p, view.toward);
    return d < 0 && Math.hypot(dot(p, view.right), dot(p, view.up)) < R_EARTH;
  };
  const path = (pts: number[][], back: boolean) => {
    let out = "";
    let pen = false;
    for (const p of pts) {
      const show = hidden(p) === back;
      if (show) {
        const [x, y] = put(p);
        out += `${pen ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      pen = show;
    }
    return out;
  };
  const orbit = Array.from({ length: 241 }, (_, q) => stateFrom(a, e, i * RAD, O * RAD, w * RAD, (q * Math.PI) / 120).r);
  const ring = (r: number) => Array.from({ length: 121 }, (_, q) => [r * Math.cos((q * Math.PI) / 60), r * Math.sin((q * Math.PI) / 60), 0]);
  const node = [Math.cos(O * RAD), Math.sin(O * RAD), 0];
  const line = (p: number[], q: number[]) => {
    const [x1, y1] = put(p);
    const [x2, y2] = put(q);
    return { x1, y1, x2, y2 };
  };
  const at = (p: number[]) => {
    const [cx, cy] = put(p);
    return { cx, cy };
  };
  // Labels near the edge are written towards the middle.
  const text = (p: number[], dx = 7, dy = 4) => {
    const [x, y] = put(p);
    const flip = x > 300;
    return { x: px(flip ? x - dx : x + dx), y: px(y + dy), textAnchor: flip ? ("end" as const) : ("start" as const) };
  };
  const perigee = stateFrom(a, e, i * RAD, O * RAD, w * RAD, 0).r;
  const [ex, ey] = [200, 160];
  return (
    <Demo
      title="the six elements"
      intro="The semi-major axis is fixed at 12,000 km. The other five are yours."
      controls={
        <>
          <Slider label="Eccentricity e" value={e} onChange={setE} min={0} max={0.45} step={0.01} show={fixed(e, 2)} />
          <Slider label="Inclination i" value={i} onChange={setI} min={0} max={180} step={1} show={`${i}°`} />
          <Slider label="Ascending node Ω" value={O} onChange={setO} min={0} max={360} step={1} show={`${O}°`} />
          <Slider label="Argument of perigee ω" value={w} onChange={setW} min={0} max={360} step={1} show={`${w}°`} />
          <Slider label="True anomaly ν" value={nu} onChange={setNu} min={0} max={360} step={1} show={`${nu}°`} />
        </>
      }
      values={[
        ["Radius", `${grouped(norm(s.r) / 1000)} km`],
        ["Speed", `${fixed(norm(s.v) / 1000, 3)} km/s`],
      ]}
    >
      <svg viewBox="0 0 400 320" className="h-full w-full" role="img" aria-label={`Orbit with inclination ${i} degrees and eccentricity ${fixed(e, 2)}`}>
        <g fill="none" strokeWidth="1">
          <path d={path(ring(15e6), true)} stroke="#2a3b55" />
          <path d={path(orbit, true)} stroke={C.target} strokeOpacity="0.3" />
          <circle cx={ex} cy={ey} r={px(R_EARTH * k)} fill="#142a48" stroke="#3e6fa8" />
          <path d={path(ring(R_EARTH), false)} stroke="#3e6fa8" />
          <path d={path(ring(15e6), false)} stroke="#2a3b55" />
          <line {...line([0, 0, 0], [15e6, 0, 0])} stroke="#73849b" />
          <line {...line(node.map((q) => -15e6 * q), node.map((q) => 15e6 * q))} stroke="#c9803a" strokeDasharray="4 3" />
          <path d={path(orbit, false)} stroke={C.target} strokeWidth="2" />
          <line {...line([0, 0, 0], s.r)} stroke={C.truth} />
        </g>
        <circle {...at(perigee)} r="3" fill="none" stroke={C.target} strokeWidth="1.5" />
        <circle {...at(s.r)} r="4.5" fill={C.truth} />
        <g fill="#aab8cb" fontSize="10.5">
          <text {...text([15e6, 0, 0], 2, 14)}>Vernal equinox</text>
          <text {...text(node.map((q) => 15e6 * q), 2, -7)}>Ascending node</text>
          <text {...text(perigee, 7, 12)}>Perigee</text>
          <text {...text(s.r, 8, -6)} fill="#f3f6fc">Satellite</text>
        </g>
      </svg>
    </Demo>
  );
}

export function ElementsLesson() {
  const s = stateFrom(R_EARTH + 420e3, 0.0005, 51.6 * RAD, 40 * RAD, 0, 0);
  return (
    <>
      <P>Three position and three velocity numbers describe a satellite completely, but nobody can picture an orbit from them. Orbital elements are the same six numbers in a form that can be read: two for the shape, three for the direction, one for the place on the orbit.</P>
      <Terms
        rows={[
          ["a", "Semi-major axis: the size", "m"],
          ["e", "Eccentricity: 0 is a circle, towards 1 it gets longer", "none"],
          ["i", "Inclination: tilt of the plane against the equator", "deg"],
          ["\\Omega", "Right ascension of the ascending node: where the orbit crosses the equator going north, measured from the vernal equinox", "deg"],
          ["\\omega", "Argument of perigee: from the node to the lowest point", "deg"],
          ["\\nu", "True anomaly: from the lowest point to the satellite", "deg"],
        ]}
      />
      <ElementsDemo />
      <H>From elements to position</H>
      <P>First the distance follows from the shape. Then the point is placed in the orbital plane and turned into the inertial frame by three rotations.</P>
      <Eq>{"r = \\frac{a(1-e^{2})}{1+e\\cos\\nu}, \\qquad \\mathbf r_{\\mathrm{ECI}} = R_z(\\Omega)\\,R_x(i)\\,R_z(\\omega)\\begin{bmatrix} r\\cos\\nu \\\\ r\\sin\\nu \\\\ 0\\end{bmatrix}"}</Eq>
      <Example title="the orbit used in the examples">
        <P>
          a = 6,798.137 km, e = 0.0005, i = 51.6°, Ω = 40°, ω = 0°, ν = 0°. The satellite is at perigee and at the node, so its position lies in the equatorial plane: x = {grouped(s.r[0] / 1000, 1)} km, y = {grouped(s.r[1] / 1000, 1)} km, z = {fixed(Math.abs(s.r[2]) / 1000, 1)} km. Its speed is {fixed(norm(s.v), 1)} m/s.
        </P>
      </Example>
      <H>When elements stop working</H>
      <Limits items={["A circular orbit has no lowest point, so ω and ν are undefined. An equatorial orbit has no node, so Ω is undefined. The engine then reports the angle it can still define.", "With J2, drag or thrust the elements change all the time. Displayed elements are osculating: they describe the orbit the satellite would follow if all of that stopped now.", "For these reasons the engine integrates position and velocity, and computes elements only for display."]} />
    </>
  );
}

function Axis({ from, deg, len, color, name }: { from: [number, number]; deg: number; len: number; color: string; name: string }) {
  const [c, q] = [Math.cos(deg * RAD), Math.sin(deg * RAD)];
  return (
    <g>
      <line x1={from[0]} y1={from[1]} x2={px(from[0] + len * c)} y2={px(from[1] - len * q)} stroke={color} strokeWidth="1.5" />
      <text x={px(from[0] + (len + 8) * c)} y={px(from[1] - (len + 8) * q + 3.5)} fill="#f3f6fc" fontSize="10.5" textAnchor="middle">
        {name}
      </text>
    </g>
  );
}

function FramesDemo() {
  const [u, setU] = useState(50);
  const [th, setTh] = useState(110);
  const R = 7000;
  const k = 0.0165;
  const P2 = (r: number, deg: number): [number, number] => [px(200 + r * k * Math.cos(deg * RAD)), px(160 - r * k * Math.sin(deg * RAD))];
  const sat = P2(R, u);
  const lon = ((((u - th) % 360) + 540) % 360) - 180;
  return (
    <Demo
      title="three frames at once"
      intro="An equatorial orbit seen from above the north pole. Turn the satellite and the Earth."
      controls={
        <>
          <Slider label="Satellite, angle from X" value={u} onChange={setU} min={0} max={360} step={1} show={`${u}°`} />
          <Slider label="Earth rotation angle" value={th} onChange={setTh} min={0} max={360} step={1} show={`${th}°`} />
        </>
      }
      values={[
        ["ECI X, Y", `${grouped(R * Math.cos(u * RAD))}, ${grouped(R * Math.sin(u * RAD))} km`],
        ["ECEF x, y", `${grouped(R * Math.cos((u - th) * RAD))}, ${grouped(R * Math.sin((u - th) * RAD))} km`],
        ["LVLH of the target", "0, 0 km"],
        ["Longitude below", `${fixed(Math.abs(lon), 0)}° ${lon < 0 ? "W" : "E"}`],
      ]}
    >
      <svg viewBox="0 0 400 320" className="h-full w-full" role="img" aria-label={`Satellite at ${u} degrees, Earth turned by ${th} degrees`}>
        <circle cx="200" cy="160" r={R * k} fill="none" stroke="#2a3b55" />
        <circle cx="200" cy="160" r={6378 * k} fill="#142a48" stroke="#3e6fa8" />
        <Axis from={[200, 160]} deg={0} len={152} color="#8093ac" name="X" />
        <Axis from={[200, 160]} deg={90} len={142} color="#8093ac" name="Y" />
        <Axis from={[200, 160]} deg={th} len={85} color={C.estimate} name="x" />
        <Axis from={[200, 160]} deg={th + 90} len={85} color={C.estimate} name="y" />
        <Axis from={sat} deg={u} len={34} color={C.r} name="R" />
        <Axis from={sat} deg={u + 90} len={34} color={C.v} name="V" />
        <circle cx={sat[0]} cy={sat[1]} r="4" fill={C.target} />
        <g fontSize="10.5" fill="#aab8cb">
          <text x="10" y="20">Grey X, Y: ECI</text>
          <text x="10" y="35">Cyan x, y: ECEF</text>
          <text x="10" y="50">R, V at the satellite: LVLH</text>
        </g>
      </svg>
    </Demo>
  );
}

export function Frames() {
  return (
    <>
      <P>A position only means something together with the axes it is measured in. The simulator uses four frames, and every number on screen names the one it belongs to.</P>
      <Terms
        heads={["Frame", "Axes and use", "Unit"]}
        rows={[
          ["\\text{ECI}", "Earth-centred inertial. Origin at the centre of the Earth, X to the vernal equinox, Z to the north pole. It does not rotate, so Newton's laws hold in it. All integration happens here.", "m"],
          ["\\text{ECEF}", "Earth-centred, Earth-fixed. Turns with the ground. Used for latitude, longitude and the ground track.", "m"],
          ["\\text{LVLH}", "Local vertical, local horizontal. Moves with the target: x radially outward (R), y along-track (V), z along the orbit normal (H).", "m"],
          ["\\text{Body}", "Fixed to one spacecraft, x through its docking port. Its direction is stored as a quaternion.", "m"],
        ]}
      />
      <FramesDemo />
      <H>Between ECI and ECEF</H>
      <P>
        The two share the Z axis, so one rotation by the Earth rotation angle <M>{"\\theta"}</M> is enough. It grows by 7.292115 × 10⁻⁵ rad/s, one turn in 23 h 56 min.
      </P>
      <Eq>{"\\mathbf r_{\\mathrm{ECEF}} = \\begin{bmatrix} \\cos\\theta & \\sin\\theta & 0 \\\\ -\\sin\\theta & \\cos\\theta & 0 \\\\ 0 & 0 & 1\\end{bmatrix}\\mathbf r_{\\mathrm{ECI}}"}</Eq>
      <H>Into the frame of the target</H>
      <P>The LVLH axes come straight from the state of the target. Because the frame turns with the orbit, a velocity needs one more term than a position.</P>
      <Eq>{"\\hat{\\mathbf x} = \\frac{\\mathbf r}{r}, \\quad \\hat{\\mathbf z} = \\frac{\\mathbf r\\times\\mathbf v}{|\\mathbf r\\times\\mathbf v|}, \\quad \\hat{\\mathbf y} = \\hat{\\mathbf z}\\times\\hat{\\mathbf x}"}</Eq>
      <Eq note="C turns ECI into LVLH. ω is the rotation rate of the LVLH frame.">{"\\boldsymbol\\rho = C\\,(\\mathbf r_c - \\mathbf r_t), \\qquad \\dot{\\boldsymbol\\rho} = C\\,(\\mathbf v_c - \\mathbf v_t) - \\boldsymbol\\omega\\times\\boldsymbol\\rho"}</Eq>
      <Example title="forgetting the rotation">
        <P>
          A chaser sits still 1,000 m below the target in LVLH. In a 420 km orbit the frame turns at 0.001126 rad/s, so the two inertial velocities differ by 0.001126 × 1,000 = 1.13 m/s. Reading that difference as closing speed would be a serious mistake.
        </P>
      </Example>
      <H>What is simplified</H>
      <Limits items={["The rotation axis of the Earth is fixed: precession, nutation and polar motion are left out.", "The ground track uses geocentric latitude, which differs from the latitude on a map by up to 0.19°. The converter on the page Orbital Mechanics gives the geodetic latitude on the flattened Earth.", "Some authors order the LVLH axes differently or point z to the Earth. Check the convention before comparing numbers with another source."]} />
    </>
  );
}

const METHODS: { value: Method; label: string }[] = [
  { value: "euler", label: "Euler" },
  { value: "verlet", label: "Verlet" },
  { value: "rk4", label: "RK4" },
];
function IntegrationDemo() {
  const [method, setMethod] = useState<Method>("euler");
  const [steps, setSteps] = useState(120);
  const r = R_EARTH + 420e3;
  const out = useMemo(() => integrate(method, r, steps, 3), [method, steps, r]);
  const km = useMemo(() => ({ x: out.x.map((q) => q / 1000), y: out.y.map((q) => q / 1000) }), [out]);
  const T = 2 * Math.PI * Math.sqrt(r ** 3 / MU);
  return (
    <Demo
      title="three orbits, three methods"
      intro="A circular orbit at 420 km integrated with a fixed step. The dashed circle is the exact answer."
      controls={
        <>
          <Segmented label="Method" value={method} onChange={setMethod} options={METHODS} />
          <Slider label="Steps per orbit" value={steps} onChange={setSteps} min={12} max={600} step={4} show={`${steps}`} />
        </>
      }
      values={[
        ["Step", `${fixed(T / steps, 1)} s`],
        ["Position error at the end", out.error >= 1000 ? `${grouped(out.error / 1000, 1)} km` : `${sig(out.error, 3)} m`],
        ["Change of energy", `${sig(out.energy * 100, 2)} %`],
        ["Evaluations of gravity", grouped(out.work)],
      ]}
    >
      <Plot
        className="h-full"
        title="Computed path"
        unit="km"
        x="km"
        y="km"
        equal
        wheel={false}
        version={km}
        fit={[-11500, 11500, -9500, 9500]}
        frame={() => ({
          lines: [{ key: "p", label: "Computed", color: C.truth, x: km.x, y: km.y, width: 1.5 }],
          shapes: [
            { points: circle(R_EARTH / 1000), color: "#3e6fa8", fill: "rgb(36 78 130 / 0.3)", closed: true },
            { points: circle(r / 1000), color: C.reference, dash: true, closed: true },
          ],
          marks: [{ x: km.x.at(-1)!, y: km.y.at(-1)!, color: C.truth, label: "End" }],
        })}
      />
    </Demo>
  );
}

export function Integration() {
  return (
    <>
      <P>With J2, drag, or thrust there is no formula for where a spacecraft will be. The engine moves the state forward in small steps instead. Each step makes a small error, and the choice of method decides how those errors add up.</P>
      <Eq note="The state holds position and velocity. The function f returns velocity and acceleration.">{"\\mathbf y = \\begin{bmatrix}\\mathbf r\\\\ \\mathbf v\\end{bmatrix}, \\qquad \\dot{\\mathbf y} = f(t,\\mathbf y)"}</Eq>
      <H>From one slope to four</H>
      <P>Euler&apos;s method follows the slope at the start of the step. On an orbit it always cuts to the outside, so the satellite gains energy out of nothing. The classical Runge-Kutta method, RK4, probes the slope four times and averages.</P>
      <Eq>{"\\mathbf y_{k+1} = \\mathbf y_k + \\tfrac{h}{6}\\left(\\mathbf k_1 + 2\\mathbf k_2 + 2\\mathbf k_3 + \\mathbf k_4\\right)"}</Eq>
      <IntegrationDemo />
      <H>The three choices in the engine</H>
      <Terms
        heads={["Method", "What it does", "Work"]}
        rows={[
          ["\\text{RK4}", "Fourth order with a fixed step. Halving the step makes the error about 16 times smaller. The default.", "4 per step"],
          ["\\text{Verlet}", "Second order and symplectic: the energy error swings but does not grow. Good for long free motion. With drag on, that property is lost.", "1 per step"],
          ["\\text{DP5(4)}", "Dormand-Prince. Compares a fifth-order and a fourth-order result in each step and adapts the step to a tolerance.", "about 6"],
        ]}
      />
      <Example title="is a 1 s step enough?">
        <P>
          At 420 km one orbit has about 5,580 steps of 1 s. {(() => {
            const e = integrate("rk4", R_EARTH + 420e3, 5578, 1).error;
            return `RK4 ends one orbit ${sig(e, 2)} m from the exact position.`;
          })()} The position sensor in the examples is wrong by about 3 cm, so the integration is not what limits the result.
        </P>
      </Example>
      <H>How to trust a result</H>
      <Limits items={["Repeat it with half the step. If the answer moves, the step was too large.", "Watch energy and angular momentum while no thrust acts. The page Orbital Mechanics plots both.", "Smaller is not always better: below some step size the rounding of 64-bit numbers dominates."]} />
    </>
  );
}

