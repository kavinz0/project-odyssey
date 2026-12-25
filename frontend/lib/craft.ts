import { ALGORITHM, fixed, grouped, sig } from "./format";
import type { TermKey } from "./glossary";
import type { CraftId } from "./scene-store";
import type { Scenario } from "./types";

/** How much of a component the engine computes. Stated on the page for every component. */
export type Fidelity = "simulated" | "simplified" | "drawn";
export const FIDELITY: Record<Fidelity, { label: string; tone: "ok" | "limit" | "neutral"; text: string }> = {
  simulated: { label: "Simulated", tone: "ok", text: "The engine computes it and it changes the flight." },
  simplified: { label: "Simplified", tone: "limit", text: "It changes the flight, but through a simpler model than the real hardware." },
  drawn: { label: "Drawn only", tone: "neutral", text: "Part of the picture. It has no effect on the flight." },
};

export type Value = { label: string; value: string; unit?: string; term?: TermKey };

export interface Component {
  id: string;
  name: string;
  /** Part of the 3D model that stands for it. */
  part: string | null;
  fidelity: Fidelity;
  /** What it does, for somebody who hears of it for the first time. */
  simple: string;
  /** What it means for a flight. */
  why: string;
  /** What the engine does, exactly. */
  model: string;
  math?: string;
  lesson?: string;
  values?: (c: Scenario) => Value[];
}

const SENSOR = { relative_state: "Position and velocity", range_bearing: "Range and two angles" };

const docking = (own: "chaser" | "target"): Component => ({
  id: "docking-interface", name: "Docking port", part: "docking-interface", fidelity: "simulated",
  simple: own === "chaser" ? "A ring with guide petals that has to meet the ring on Meridian." : "The ring that Tern has to meet. Its plane is where contact is judged.",
  why: "The flight ends here. The two rings must meet slowly, on the centre line and without a twist.",
  model: "Both ports are points with an axis, fixed to their vehicle. Gap, lateral offset, closing speed, tilt, roll and relative rate are measured between them, with the rotation of both vehicles included. The simulation ends at contact; capture, latches and loads are not modelled.",
  lesson: "docking",
  values: (c) => [
    { label: "Distance from centre of mass", value: fixed(c[own].port_offset_m, 2), unit: "m" },
    { label: "Offset allowed", value: fixed(c.docking.lateral_tolerance_m, 2), unit: "m", term: "lateralOffset" },
    { label: "Contact speed allowed", value: `${fixed(c.docking.min_closing_speed_mps, 2)} to ${fixed(c.docking.max_closing_speed_mps, 2)}`, unit: "m/s", term: "contactSpeed" },
    { label: "Tilt allowed", value: fixed(c.docking.orientation_tolerance_deg, 0), unit: "deg", term: "orientation" },
    { label: "Twist allowed", value: fixed(c.docking.roll_tolerance_deg, 0), unit: "deg", term: "roll" },
  ],
});

export const COMPONENTS: Record<CraftId, Component[]> = {
  chaser: [
    {
      id: "sensor", name: "Relative sensor", part: "sensors", fidelity: "simplified",
      simple: "The eyes of Tern. It measures where Meridian is, once a second, and every reading is slightly wrong.",
      why: "Everything Tern knows about Meridian comes from here. Noise, missed readings and outages end up in the flight.",
      model: "Takes the true relative state and adds Gaussian noise with a fixed part and a part that grows with distance. Readings can be missing or grossly wrong with set probabilities. No optics, radar or image processing is imitated.",
      math: "\\sigma=\\sigma_0+k\\,d",
      lesson: "estimation",
      values: (c) => {
        const n = c.navigation;
        const angles = n.sensor === "range_bearing";
        return [
          { label: "Measures", value: SENSOR[n.sensor], term: "measurement" },
          { label: angles ? "Range noise, 1σ" : "Position noise, 1σ", value: fixed(angles ? n.sigma_range_m : n.sigma_position_m, 3), unit: "m", term: "noise" },
          angles ? { label: "Angle noise, 1σ", value: fixed(n.sigma_angle_deg, 3), unit: "deg", term: "noise" } : { label: "Velocity noise, 1σ", value: fixed(n.sigma_velocity_mps, 4), unit: "m/s", term: "noise" },
          { label: "Extra noise with distance", value: fixed(n.range_fraction * 100, 2), unit: "%" },
          { label: "Time between readings", value: fixed(n.interval_s, 1), unit: "s" },
          { label: "Readings missed", value: fixed(n.dropout_probability * 100, 1), unit: "%" },
        ];
      },
    },
    {
      id: "filter", name: "Navigation filter", part: null, fidelity: "simulated",
      simple: "Software that turns jumpy readings into a calm estimate of position and speed.",
      why: "It knows how things move in orbit, so it can tell a real change from noise. It also states how sure it is, and Tern waits until that is good enough.",
      model: "Kalman filter on six states, relative position and velocity in LVLH. Prediction with the Clohessy-Wiltshire equations and the commanded thrust, update in Joseph form, rejection of readings outside a chi-square gate. It never sees the true state. With range and angle readings it becomes an extended Kalman filter.",
      math: "\\hat{\\mathbf x}^+=\\hat{\\mathbf x}^-+K\\,(\\mathbf z-H\\hat{\\mathbf x}^-)",
      lesson: "kalman",
      values: (c) => [
        { label: "Estimator", value: c.navigation.estimator === "kalman" ? "Kalman filter" : "None, raw readings", term: "filter" },
        { label: "Uncertainty at the start, 1σ", value: fixed(c.navigation.initial_sigma_position_m, 0), unit: "m", term: "nav3s" },
        { label: "Process noise", value: sig(c.navigation.process_noise, 2), unit: "m/s²" },
        { label: "Gate probability", value: fixed(c.navigation.gate_probability * 100, 2), unit: "%" },
      ],
    },
    {
      id: "guidance", name: "Guidance computer", part: null, fidelity: "simulated",
      simple: "Decides where Tern should be at every moment, and which push brings it there.",
      why: "It plans the transfer, slows Tern down along the corridor and corrects every deviation on the way.",
      model: "Scans transfer times and takes the arc with the lowest Δv that stays outside the keep-out sphere, then follows a braking profile along the docking axis. One of five control laws turns the difference between estimate and reference into thrust.",
      math: "v(s)=\\min\\left(v_{max},\\sqrt{v_{end}^2+2as}\\right)",
      lesson: "guidance",
      values: (c) => [
        { label: "Control law", value: ALGORITHM[c.guidance.algorithm], term: "controlLaw" },
        { label: "Hold point", value: fixed(c.guidance.hold_distance_m, 0), unit: "m", term: "holdPoint" },
        { label: "Highest approach speed", value: fixed(c.guidance.max_approach_speed_mps, 2), unit: "m/s", term: "approachSpeed" },
        { label: "Planned contact speed", value: fixed(c.guidance.contact_speed_mps, 2), unit: "m/s", term: "contactSpeed" },
        { label: "Decisions per second", value: fixed(1 / c.timing.control_step_s, 1) },
      ],
    },
    {
      id: "thrusters", name: "Thrusters", part: "thrusters", fidelity: "simplified",
      simple: "Small engines that push Tern in any direction. Pushing one way means blowing gas the other way.",
      why: "They are weak on purpose. A push of 420 N needs about 15 seconds to change the speed of 6.5 t by 1 m/s, so braking has to start early.",
      model: "One force vector in any direction, limited in size, with a random error in size and direction. No single thrusters, valve times or smallest pulse. The thrust makes no torque. The plumes in the picture show the direction and size of the recorded force.",
      math: "\\dot m=-\\dfrac{F}{I_{sp}\\,g_0}",
      lesson: "guidance",
      values: (c) => [
        { label: "Largest force", value: fixed(c.chaser.max_thrust_n, 0), unit: "N", term: "thrust" },
        { label: "Largest acceleration", value: fixed(c.chaser.max_thrust_n / c.chaser.mass_kg, 4), unit: "m/s²", term: "thrust" },
        { label: "Specific impulse", value: fixed(c.chaser.isp_s, 0), unit: "s", term: "propellant" },
        { label: "Error of the force, 1σ", value: fixed(c.chaser.thrust_magnitude_error * 100, 1), unit: "%" },
        { label: "Error of the direction, 1σ", value: fixed(c.chaser.thrust_direction_error_deg, 1), unit: "deg" },
      ],
    },
    {
      id: "attitude", name: "Attitude control", part: null, fidelity: "simulated",
      simple: "Turns Tern so that its docking port faces Meridian, and holds it there.",
      why: "The port must point the right way at contact. Turning takes time, because a heavy spacecraft resists being turned.",
      model: "Rigid body with principal axes, Euler's equations solved with RK4 at steps of at most 1 s. A critically damped PD controller commands a torque with a limit per axis and a limit on the turning rate. No reaction wheels, moving fuel or flexible arrays.",
      math: "I\\dot{\\boldsymbol\\omega}+\\boldsymbol\\omega\\times I\\boldsymbol\\omega=\\boldsymbol\\tau",
      lesson: "frames",
      values: (c) => [
        { label: "Largest torque per axis", value: fixed(c.chaser.max_torque_nm, 0), unit: "N·m" },
        { label: "Fastest turn", value: fixed(c.chaser.max_slew_rate_dps, 1), unit: "deg/s", term: "angularRate" },
        { label: "Inertia about x", value: grouped(c.chaser.inertia_kgm2[0]), unit: "kg·m²" },
        { label: "Inertia about y and z", value: grouped(c.chaser.inertia_kgm2[1]), unit: "kg·m²" },
      ],
    },
    docking("chaser"),
    {
      id: "capsule", name: "Forward module", part: "capsule", fidelity: "drawn",
      simple: "The front of Tern, with windows, sensors and the docking port.",
      why: "On a real spacecraft crew or cargo would travel here.",
      model: "Drawn for appearance. Only its share of the total mass exists in the model, as one point mass and one inertia for the whole vehicle.",
    },
    {
      id: "trunk", name: "Service module", part: "trunk", fidelity: "drawn",
      simple: "The rear of Tern. Tanks and electronics sit under gold insulation.",
      why: "The insulation keeps equipment between the heat of the Sun and the cold of the shadow.",
      model: "Drawn for appearance. Tanks have no size in the model: propellant use lowers the mass, but it cannot run out.",
    },
    {
      id: "engine", name: "Main engine", part: "engine", fidelity: "drawn",
      simple: "A larger engine for big changes of orbit.",
      why: "A rendezvous needs only small pushes, so it stays off here.",
      model: "Drawn for appearance. All simulated thrust comes from the bounded force of the thrusters.",
    },
    {
      id: "solar-array", name: "Solar arrays", part: "solar-array", fidelity: "drawn",
      simple: "Wings that turn sunlight into electricity.",
      why: "In low orbit a spacecraft is in the shadow for about a third of the time, so real ones also carry batteries.",
      model: "Drawn for appearance. Power is not simulated. The shadow of the Earth is computed and only changes the light in the picture.",
    },
    {
      id: "antenna", name: "Antenna", part: "antenna", fidelity: "drawn",
      simple: "A dish for talking to the ground and to other spacecraft.",
      why: "On a real mission the ground can watch and stop an approach through it.",
      model: "Drawn for appearance. Communication and its delays are not simulated.",
    },
  ],
  target: [
    docking("target"),
    {
      id: "attitude", name: "Attitude hold", part: null, fidelity: "simplified",
      simple: "Keeps Meridian pointing the same way relative to the Earth, so that the port stays where Tern expects it.",
      why: "A platform that tilts or turns slowly makes the last metres much harder. Try the tilted version in a scenario.",
      model: "The attitude is prescribed: fixed in the LVLH frame, with an optional constant offset and an optional constant rate. No torque acts on Meridian and it does not react to contact.",
      lesson: "frames",
      values: (c) => [
        { label: "Pointing offset", value: fixed(Math.hypot(...c.target.attitude_offset_deg), 1), unit: "deg", term: "orientation" },
        { label: "Residual rate", value: fixed(Math.hypot(...c.target.residual_rate_dps), 3), unit: "deg/s", term: "angularRate" },
      ],
    },
    {
      id: "orbit", name: "Orbit", part: null, fidelity: "simulated",
      simple: "Meridian has no engine running. It simply falls around the Earth, and Tern has to match that motion.",
      why: "All distances and speeds of a rendezvous are measured from Meridian, so its orbit is the reference for everything.",
      model: "Point mass in the inertial frame with point-mass gravity, optional J2 and optional drag, integrated separately from Tern. The relative state is the difference of the two, never the linear equations.",
      math: "\\ddot{\\mathbf r}=-\\dfrac{\\mu}{r^3}\\,\\mathbf r+\\mathbf a_{J_2}+\\mathbf a_D",
      lesson: "two-body",
      values: (c) => [
        { label: "Mass", value: grouped(c.target.mass_kg), unit: "kg" },
        { label: "Drag factor", value: fixed(c.target.ballistic_m2_per_kg, 3), unit: "m²/kg" },
      ],
    },
    {
      id: "pressure-module", name: "Pressurised module", part: "pressure-module", fidelity: "drawn",
      simple: "The living and working space of the platform, covered by panels against small debris.",
      why: "It is the reason for the strict speed limits: nobody wants a hard knock on a pressurised hull.",
      model: "Drawn for appearance. There is no general collision check between the two hulls; the corridor and the keep-out sphere stand in for it.",
    },
    {
      id: "service-module", name: "Service section", part: "service-module", fidelity: "drawn",
      simple: "Houses power, cooling and pointing equipment.",
      why: "It is what keeps the platform alive between visits.",
      model: "Drawn for appearance.",
    },
    {
      id: "solar-array", name: "Solar arrays", part: "solar-array", fidelity: "drawn",
      simple: "Large wings that turn sunlight into electricity.",
      why: "Thruster gas can push on them. Real approaches fire their thrusters with care for that reason.",
      model: "Drawn for appearance. Neither power nor the push of the plumes is simulated.",
    },
    {
      id: "radiator", name: "Radiators", part: "radiator", fidelity: "drawn",
      simple: "Panels that give off heat into space.",
      why: "There is no air to carry heat away, so radiation is the only way to cool.",
      model: "Drawn for appearance. Temperatures are not simulated.",
    },
    {
      id: "truss", name: "Truss", part: "truss", fidelity: "drawn",
      simple: "A light frame that carries the arrays and radiators.",
      why: "It keeps large, delicate panels away from the approaching spacecraft.",
      model: "Drawn for appearance. Structures are rigid in the model.",
    },
    {
      id: "sensors", name: "Docking aids", part: "sensors", fidelity: "drawn",
      simple: "Lights and marks around the port that help an approaching spacecraft to aim.",
      why: "A real camera or laser on Tern would measure these marks.",
      model: "Drawn for appearance. The sensor model on Tern works with the true state plus noise and does not look at the marks.",
    },
    {
      id: "thrusters", name: "Thrusters", part: "thrusters", fidelity: "drawn",
      simple: "Small engines that a real platform uses to hold its attitude.",
      why: "During the last metres a real platform often switches them off, so that it does not push back.",
      model: "Drawn for appearance. Meridian holds its attitude without them.",
    },
    {
      id: "antenna", name: "Antenna", part: "antenna", fidelity: "drawn",
      simple: "A steerable dish for the link to the ground.",
      why: "It carries data and voice.",
      model: "Drawn for appearance. Communication is not simulated.",
    },
  ],
};

/** Data sheet of the vehicle in a scenario. The first entries are the ones a newcomer needs. */
export function sheet(craft: CraftId, c: Scenario): Value[] {
  if (craft === "target")
    return [
      { label: "Mass", value: grouped(c.target.mass_kg), unit: "kg" },
      { label: "Port to centre of mass", value: fixed(c.target.port_offset_m, 2), unit: "m" },
      { label: "Pointing offset", value: fixed(Math.hypot(...c.target.attitude_offset_deg), 1), unit: "deg" },
      { label: "Residual rate", value: fixed(Math.hypot(...c.target.residual_rate_dps), 3), unit: "deg/s" },
      { label: "Drag factor", value: fixed(c.target.ballistic_m2_per_kg, 3), unit: "m²/kg" },
    ];
  const v = c.chaser;
  return [
    { label: "Mass", value: grouped(v.mass_kg), unit: "kg" },
    { label: "Largest thrust", value: fixed(v.max_thrust_n, 0), unit: "N", term: "thrust" },
    { label: "Time to gain 1 m/s", value: fixed(v.mass_kg / v.max_thrust_n, 1), unit: "s", term: "deltaV" },
    { label: "Propellant for 1 m/s", value: fixed(v.mass_kg * (1 - Math.exp(-1 / (v.isp_s * 9.80665))), 2), unit: "kg", term: "propellant" },
    { label: "Specific impulse", value: fixed(v.isp_s, 0), unit: "s" },
    { label: "Largest torque", value: fixed(v.max_torque_nm, 0), unit: "N·m" },
    { label: "Inertia x", value: grouped(v.inertia_kgm2[0]), unit: "kg·m²" },
    { label: "Inertia y, z", value: grouped(v.inertia_kgm2[1]), unit: "kg·m²" },
    { label: "Port to centre of mass", value: fixed(v.port_offset_m, 2), unit: "m" },
    { label: "Drag factor", value: fixed(v.ballistic_m2_per_kg, 3), unit: "m²/kg" },
  ];
}
