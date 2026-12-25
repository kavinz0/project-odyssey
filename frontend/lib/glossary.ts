/**
 * Explanations of the technical values. Each one describes what this simulator computes, not a general textbook case.
 * `live` reads the value from the recorded state of the current run, so an explanation shows the same number as the panel.
 */
import { elements } from "./astro/orbit";
import { PHASE, phaseLabel } from "./columns";
import { ALGORITHM, distance, fixed, grouped, met, sig } from "./format";
import { estimationError, trackingError, velocityEstimationError, type History } from "./history";
import type { EngineStatus, Scenario } from "./types";

export interface Live {
  h: History;
  i: number;
  t: number;
  config: Scenario;
  status: EngineStatus | null;
}

export interface Term {
  name: string;
  /** One sentence without jargon. */
  simple: string;
  why: string;
  /** How the model defines it. */
  technical: string;
  unit: string;
  math?: string;
  /** Slug in the documentation. */
  lesson?: string;
  live?: (x: Live) => [value: string, unit: string] | null;
}

const num = (v: number, d: number, unit: string): [string, string] | null => (Number.isFinite(v) ? [Math.abs(v) >= 1000 ? grouped(v, d) : fixed(v, d), unit] : null);
const sg = (v: number, unit: string): [string, string] | null => (Number.isFinite(v) ? [sig(v), unit] : null);
const dist = (v: number): [string, string] | null => (Number.isFinite(v) ? distance(v) : null);
const DEG = 180 / Math.PI;
const orbit = (x: Live) => {
  const r = [x.h.at("trx", x.i), x.h.at("try", x.i), x.h.at("trz", x.i)];
  const v = [x.h.at("tvx", x.i), x.h.at("tvy", x.i), x.h.at("tvz", x.i)];
  return Number.isFinite(r[0]) ? elements(r, v) : null;
};
const share = (v: number): [string, string] | null => (Number.isFinite(v) ? [fixed(v * 100, 0), "% of the limit"] : null);

const define = <K extends string>(t: Record<K, Term>) => t;

export const TERMS = define({
  // What happens between the two spacecraft
  distance: {
    name: "Distance to target",
    simple: "How far Tern is from Meridian right now, measured in a straight line.",
    why: "Every phase of a rendezvous starts at a certain distance. A distance that shrinks too early or too fast is the first sign of trouble.",
    technical: "Length of the relative position vector between the two centres of mass. The distance between the docking ports is a separate value, about 10 m smaller when docked.",
    unit: "metres (m), or kilometres (km) above 10 km",
    math: "d=\\sqrt{x^2+y^2+z^2}",
    lesson: "relative-motion",
    live: (x) => dist(x.h.at("range", x.i)),
  },
  closing: {
    name: "Closing speed",
    simple: "How quickly the distance to the target gets smaller. A negative value means that it grows.",
    why: "It decides how hard the contact is, and how much time is left to react. Slow is safe, but too slow and the ports do not latch.",
    technical: "Far away it is the rate of change of the distance with the sign turned. In the docking corridor it is the speed of the chaser's port along the axis of the target's port.",
    unit: "metres per second (m/s)",
    math: "v_c=-\\dfrac{\\mathbf r\\cdot\\mathbf v}{|\\mathbf r|}",
    lesson: "docking",
    live: (x) => {
      const docking = x.h.at("phase", x.i) >= PHASE.approach && x.config.objective === "dock";
      return num(docking ? x.h.at("closing", x.i) : -x.h.at("rrate", x.i), 3, "m/s");
    },
  },
  rangeRate: {
    name: "Range rate",
    simple: "How quickly the distance changes. Negative means the spacecraft come closer.",
    why: "Together with the distance it tells whether the approach is under control.",
    technical: "Time derivative of the distance between the centres of mass, from the true relative position and velocity.",
    unit: "metres per second (m/s)",
    math: "\\dot d=\\dfrac{\\mathbf r\\cdot\\mathbf v}{|\\mathbf r|}",
    lesson: "relative-motion",
    live: (x) => num(x.h.at("rrate", x.i), 3, "m/s"),
  },
  relativeVelocity: {
    name: "Relative velocity",
    simple: "How fast Tern moves as seen from Meridian. Both race around the Earth at 7.7 km/s, so only the small difference matters.",
    why: "Docking means bringing this difference to almost zero at the right place.",
    technical: "Velocity of the chaser relative to the target, expressed in the rotating LVLH frame.",
    unit: "metres per second (m/s)",
    lesson: "relative-motion",
    live: (x) => num(Math.hypot(x.h.at("vx", x.i), x.h.at("vy", x.i), x.h.at("vz", x.i)), 3, "m/s"),
  },
  relativePosition: {
    name: "Relative position",
    simple: "Where Tern is as seen from Meridian: ahead or behind, above or below, left or right.",
    why: "In orbit the direction matters as much as the distance. From below Tern catches up, from above it falls back.",
    technical: "Position of the chaser in the LVLH frame of the target. Its three axes are radial (up), along-track (direction of flight) and cross-track (sideways).",
    unit: "metres (m)",
    lesson: "frames",
  },
  radial: {
    name: "Radial position",
    simple: "How far Tern is above (+) or below (−) Meridian.",
    why: "A lower orbit is faster. Being below makes Tern catch up without using its engines.",
    technical: "x component in the LVLH frame, pointing from the centre of the Earth outward through the target. Also called R-bar.",
    unit: "metres (m)",
    lesson: "frames",
    live: (x) => num(x.h.at("x", x.i), 1, "m"),
  },
  alongTrack: {
    name: "Along-track position",
    simple: "How far Tern is ahead of (+) or behind (−) Meridian along the orbit.",
    why: "This is the gap that a chase has to close.",
    technical: "y component in the LVLH frame, in the direction of flight. Also called V-bar, after the velocity vector.",
    unit: "metres (m)",
    lesson: "frames",
    live: (x) => num(x.h.at("y", x.i), 1, "m"),
  },
  crossTrack: {
    name: "Cross-track position",
    simple: "How far Tern is to the side of Meridian's orbital plane.",
    why: "A sideways error does not go away by waiting. It swings from side to side once per orbit until thrust removes it.",
    technical: "z component in the LVLH frame, along the normal of the orbit. Out-of-plane motion is decoupled from the rest in the Clohessy-Wiltshire equations. Also called H-bar.",
    unit: "metres (m)",
    math: "\\ddot z+n^2z=0",
    lesson: "clohessy-wiltshire",
    live: (x) => num(x.h.at("z", x.i), 1, "m"),
  },
  phase: {
    name: "Mission phase",
    simple: "The part of the flight the autopilot is working on now.",
    why: "Each phase has its own speed and its own limits. The next one starts only when the conditions are met, never because time has passed.",
    technical: "State of the guidance logic: Initializing, Rendezvous, Approach, Alignment, Validation, then Completed, Failed or Aborted.",
    unit: "no unit",
    lesson: "docking",
    live: (x) => [phaseLabel(x.h.at("phase", x.i), x.config.objective === "free_drift"), ""],
  },
  timeToGo: {
    name: "Time to go",
    simple: "How long until Tern arrives, if nothing changes.",
    why: "It tells you how much time is left to check that everything is ready.",
    technical: "During the transfer, the planned arrival minus the present time. In the corridor, the port-to-port distance divided by the closing speed.",
    unit: "hours, minutes, seconds",
  },

  // Fuel and thrust
  deltaV: {
    name: "Δv, change of velocity",
    simple: "How much the engines have changed the speed so far. It is the fuel price of a manoeuvre.",
    why: "Fuel is limited and heavy. Two flights that arrive at the same place can differ several times in Δv.",
    technical: "Integral of the magnitude of the thrust acceleration that was really applied, including the corrections for noise.",
    unit: "metres per second (m/s)",
    math: "\\Delta v=\\int|\\mathbf a|\\,dt",
    lesson: "guidance",
    live: (x) => num(x.h.at("dv", x.i), 3, "m/s"),
  },
  thrust: {
    name: "Thrust",
    simple: "The force with which Tern pushes itself.",
    why: "The engines have a largest force. A command above it is cut off, and the spacecraft lags behind its plan.",
    technical: "Applied acceleration times the current mass. The model applies one bounded force with a small error in size and direction; single thrusters are not simulated.",
    unit: "newtons (N)",
    math: "F=m\\,|\\mathbf a|\\le F_{max}",
    lesson: "guidance",
    live: (x) => num(Math.hypot(x.h.at("ax", x.i), x.h.at("ay", x.i), x.h.at("az", x.i)) * x.h.at("mass", x.i), 1, "N"),
  },
  propellant: {
    name: "Propellant used",
    simple: "The mass of fuel that has been burned.",
    why: "The spacecraft gets lighter as it burns fuel, so the same thrust speeds it up a little more.",
    technical: "Start mass minus current mass, from the rocket equation with the specific impulse of the scenario.",
    unit: "kilograms (kg)",
    math: "m=m_0\\,e^{-\\Delta v/(I_{sp}g_0)}",
    lesson: "guidance",
    live: (x) => num(x.config.chaser.mass_kg - x.h.at("mass", x.i), 2, "kg"),
  },

  // Orbit
  altitude: {
    name: "Altitude",
    simple: "Height above the surface of the Earth.",
    why: "It sets the length of an orbit: the higher, the slower and longer.",
    technical: "Distance from the centre of the Earth minus the equatorial radius of 6378.137 km. The flattening of the Earth is not subtracted.",
    unit: "kilometres (km)",
    math: "h=r-R_E",
    lesson: "two-body",
    live: (x) => num(x.h.at("talt", x.i) / 1000, 1, "km"),
  },
  orbitalSpeed: {
    name: "Orbital speed",
    simple: "How fast Meridian moves around the Earth.",
    why: "At this speed a spacecraft falls around the Earth instead of down to it. Higher orbits need less speed.",
    technical: "Length of the inertial velocity vector. On a circular orbit it depends only on the radius.",
    unit: "metres per second (m/s)",
    math: "v=\\sqrt{\\mu/r}",
    lesson: "two-body",
    live: (x) => num(Math.hypot(x.h.at("tvx", x.i), x.h.at("tvy", x.i), x.h.at("tvz", x.i)), 0, "m/s"),
  },
  period: {
    name: "Orbital period",
    simple: "The time for one trip around the Earth.",
    why: "It is the clock of every rendezvous: drift, transfers and lighting all repeat with it.",
    technical: "From Kepler's third law with the semi-major axis of the osculating orbit.",
    unit: "minutes (min)",
    math: "T=2\\pi\\sqrt{a^3/\\mu}",
    lesson: "two-body",
    live: (x) => num((orbit(x)?.period ?? NaN) / 60, 2, "min"),
  },
  orbitProgress: {
    name: "Angle flown",
    simple: "How much of the circle around the Earth has been completed.",
    why: "A full orbit is 360°. The time it takes is the orbital period, measured instead of calculated.",
    technical: "Sum of the angles between successive position vectors of the target in the inertial frame.",
    unit: "degrees (°)",
    lesson: "two-body",
  },
  semiMajorAxis: {
    name: "Semi-major axis",
    simple: "The size of the orbit: half of its longest diameter.",
    why: "It alone fixes the energy and the period of the orbit.",
    technical: "Osculating value, computed from the present position and velocity as if only a point-mass Earth acted from now on.",
    unit: "kilometres (km)",
    math: "a=-\\dfrac{\\mu}{2\\varepsilon}",
    lesson: "elements",
    live: (x) => num((orbit(x)?.a ?? NaN) / 1000, 3, "km"),
  },
  eccentricity: {
    name: "Eccentricity",
    simple: "How far the orbit is from a circle. 0 is a circle, close to 1 is a long ellipse.",
    why: "The simple equations of relative motion assume a circle. The larger this value, the larger their error.",
    technical: "Length of the eccentricity vector of the osculating orbit.",
    unit: "no unit",
    lesson: "elements",
    live: (x) => num(orbit(x)?.e ?? NaN, 6, ""),
  },
  inclination: {
    name: "Inclination",
    simple: "How much the orbit is tilted against the equator.",
    why: "It decides which places the spacecraft flies over. Changing it costs a lot of fuel, so both craft must share it.",
    technical: "Angle between the angular momentum of the orbit and the rotation axis of the Earth.",
    unit: "degrees (°)",
    lesson: "elements",
    live: (x) => num((orbit(x)?.i ?? NaN) * DEG, 3, "deg"),
  },
  node: {
    name: "Ascending node",
    simple: "The direction in which the orbit crosses the equator going north.",
    why: "With the inclination it fixes the plane of the orbit in space.",
    technical: "Right ascension of the ascending node, measured from the x axis of the inertial frame.",
    unit: "degrees (°)",
    lesson: "elements",
    live: (x) => num((orbit(x)?.raan ?? NaN) * DEG, 3, "deg"),
  },
  perigee: {
    name: "Argument of perigee",
    simple: "Where on the orbit its lowest point lies.",
    why: "The spacecraft is fastest there.",
    technical: "Angle from the ascending node to the perigee, in the direction of motion. It is not defined on a circle.",
    unit: "degrees (°)",
    lesson: "elements",
    live: (x) => num((orbit(x)?.argp ?? NaN) * DEG, 3, "deg"),
  },
  apsides: {
    name: "Perigee and apogee",
    simple: "The lowest and the highest point of an orbit, measured from the surface.",
    why: "They show at a glance how far an orbit is from a circle, and whether its low point comes close to the atmosphere.",
    technical: "Smallest and largest distance from the centre of the Earth, minus the equatorial radius of 6378.137 km.",
    unit: "kilometres (km)",
    math: "h_p=a(1-e)-R_E,\\quad h_a=a(1+e)-R_E",
    lesson: "elements",
  },
  energy: {
    name: "Specific orbital energy",
    simple: "Energy of motion and height added together, for each kilogram of the spacecraft.",
    why: "Without engines it has to stay the same. If it drifts in the simulation, the numerical method is losing accuracy.",
    technical: "Kinetic energy minus potential energy of the two-body problem, per unit mass. Negative for every closed orbit. With J2 switched on it oscillates slightly.",
    unit: "megajoules per kilogram (MJ/kg)",
    math: "\\varepsilon=\\frac{v^2}{2}-\\frac{\\mu}{r}=-\\frac{\\mu}{2a}",
    lesson: "integration",
  },
  momentum: {
    name: "Specific angular momentum",
    simple: "A measure of how much the spacecraft turns around the Earth.",
    why: "It fixes the plane of the orbit. A spacecraft that is close to the Earth has to move faster to keep it.",
    technical: "Length of the cross product of position and velocity, per unit mass. Constant in the two-body problem.",
    unit: "square kilometres per second (km²/s)",
    math: "\\mathbf h=\\mathbf r\\times\\mathbf v",
    lesson: "two-body",
  },
  trueAnomaly: {
    name: "True anomaly",
    simple: "Where the spacecraft is on its orbit now, counted from the lowest point.",
    why: "It is the only one of the six elements that changes all the time.",
    technical: "Angle between the eccentricity vector and the position vector. On a circle it is counted from the node.",
    unit: "degrees (°)",
    lesson: "elements",
    live: (x) => num((orbit(x)?.nu ?? NaN) * DEG, 3, "deg"),
  },
  lvlh: {
    name: "LVLH frame",
    simple: "A set of axes that travels with Meridian: up, forward and sideways.",
    why: "In these axes two spacecraft that both move at 7.7 km/s look almost still, and small motions become visible.",
    technical: "Local vertical, local horizontal. x radially outward, y along the direction of flight, z along the orbit normal, with its origin at the centre of mass of the target. The frame rotates once per orbit.",
    unit: "axes, no unit",
    lesson: "frames",
  },
  eci: {
    name: "ECI frame",
    simple: "Axes fixed to the stars with the centre of the Earth as origin.",
    why: "The laws of motion take their simplest form here, so the engine computes both orbits in this frame.",
    technical: "Earth-centred inertial. z along the rotation axis, x towards the vernal equinox. Precession and nutation are left out.",
    unit: "axes, no unit",
    lesson: "frames",
  },
  bodyFrame: {
    name: "Body axes",
    simple: "Axes painted on the spacecraft. They turn when it turns.",
    why: "Thrusters, sensors and the docking port are bolted to the hull, so their directions are only fixed in these axes.",
    technical: "Fixed to each vehicle with the origin in its centre of mass, x through the docking port. A unit quaternion, scalar last, turns body components into ECI components.",
    unit: "axes, no unit",
    math: "\\mathbf r_{ECI}=\\mathbf q\\otimes\\mathbf r_B\\otimes\\mathbf q^{*}",
    lesson: "frames",
  },
  vbar: {
    name: "V-bar approach",
    simple: "Coming in along the direction of flight, from behind or from the front.",
    why: "On this line a spacecraft at rest stays at rest, so it can stop and wait at a hold point without fuel.",
    technical: "Approach along the +y or −y axis of the LVLH frame. Points on it are equilibria of the Clohessy-Wiltshire equations.",
    unit: "axis, no unit",
    lesson: "clohessy-wiltshire",
  },
  rbar: {
    name: "R-bar approach",
    simple: "Coming up from below, or down from above.",
    why: "Orbital mechanics brakes the approach by itself. If the engines fail, Tern drifts away instead of closer.",
    technical: "Approach along the x axis of the LVLH frame. Holding a point there needs continuous thrust.",
    unit: "axis, no unit",
    lesson: "clohessy-wiltshire",
  },
  freeDrift: {
    name: "Free drift",
    simple: "Where Tern would go if all engines stopped now.",
    why: "A safe plan drifts past the target when something fails, not into it.",
    technical: "Closed solution of the Clohessy-Wiltshire equations, starting from the estimated state. It is drawn as a dashed line in the 3D view.",
    unit: "path, no unit",
    lesson: "clohessy-wiltshire",
  },

  // Navigation
  nav3s: {
    name: "Navigation uncertainty, 3σ",
    simple: "How sure the spacecraft is about its position. The real position is almost always closer to the estimate than this.",
    why: "It is not safe to fly towards something when you do not know well enough where it is. Docking needs less than 0.4 m.",
    technical: "Three standard deviations of the least certain position axis, from the covariance of the filter. For a normal distribution one axis stays inside 3σ in 99.7 % of cases.",
    unit: "metres (m)",
    math: "3\\sigma=3\\sqrt{\\max_i P_{ii}}",
    lesson: "estimation",
    live: (x) => sg(x.h.at("nav3s", x.i), "m"),
  },
  estimationError: {
    name: "Navigation error",
    simple: "The gap between where the spacecraft thinks it is and where it really is.",
    why: "Only a simulation can show it, because only here the truth is known. A real crew sees just the uncertainty.",
    technical: "Length of the difference between the estimated and the true relative position.",
    unit: "metres (m)",
    math: "e=|\\hat{\\mathbf r}-\\mathbf r|",
    lesson: "estimation",
    live: (x) => sg(estimationError(x.h)[x.i], "m"),
  },
  velocityEstimationError: {
    name: "Velocity error of the estimate",
    simple: "The gap between the speed the spacecraft believes in and its real speed.",
    why: "A wrong speed becomes a wrong position a few minutes later.",
    technical: "Length of the difference between the estimated and the true relative velocity.",
    unit: "metres per second (m/s)",
    lesson: "estimation",
    live: (x) => sg(velocityEstimationError(x.h)[x.i], "m/s"),
  },
  filter: {
    name: "Navigation filter",
    simple: "A calculation that mixes a prediction with new sensor readings, and trusts each by how good it is.",
    why: "Single readings jump around. The filter gives a calm and much better estimate from the same sensor.",
    technical: "Kalman filter on relative position and velocity, predicted with the Clohessy-Wiltshire equations and the commanded thrust. With a range and bearing sensor it is an extended Kalman filter.",
    unit: "method, no unit",
    math: "\\hat{\\mathbf x}^+=\\hat{\\mathbf x}^-+K(\\mathbf z-H\\hat{\\mathbf x}^-)",
    lesson: "kalman",
    live: (x) => [x.config.navigation.estimator === "raw" ? "Raw readings" : x.config.navigation.sensor === "range_bearing" ? "Extended Kalman filter" : "Kalman filter", ""],
  },
  nees: {
    name: "NEES",
    simple: "A test of honesty: does the real error fit the uncertainty that the filter claims?",
    why: "A filter that is too sure of itself is dangerous. Values far above 6 for a long time are a warning.",
    technical: "Normalised estimation error squared over six states. Its mean is 6 for a consistent filter. In one run it is usually a little lower, because the assumed thrust noise is cautious.",
    unit: "no unit, expected mean 6",
    math: "\\epsilon=\\mathbf e^\\top P^{-1}\\mathbf e",
    lesson: "kalman",
    live: (x) => num(x.h.at("nees", x.i), 2, ""),
  },
  nis: {
    name: "NIS",
    simple: "How surprising the last sensor reading was to the filter.",
    why: "Unlike NEES it needs no truth, so a real spacecraft can use it. Very surprising readings are thrown away.",
    technical: "Normalised innovation squared. Expected value 6 for the relative-state sensor and 3 for range and bearing. Above the chi-square gate the reading is rejected.",
    unit: "no unit",
    math: "\\nu^\\top S^{-1}\\nu",
    lesson: "kalman",
    live: (x) => num(x.h.at("nis", x.i), 2, ""),
  },
  measurement: {
    name: "Sensor reading",
    simple: "What the sensor said last, and whether the filter believed it.",
    why: "Sensors miss readings and sometimes give wild ones. Good navigation survives both.",
    technical: "Simulated truth plus random noise that grows with distance. Dropouts and outliers have the probabilities of the scenario.",
    unit: "no unit",
    lesson: "estimation",
  },

  // Guidance
  trackingError: {
    name: "Tracking error",
    simple: "How far Tern is from the path it is supposed to follow.",
    why: "It shows how well the control law does its work.",
    technical: "Distance between the true position and the reference path at the same moment.",
    unit: "metres (m)",
    math: "e_t=|\\mathbf r-\\mathbf r_{ref}|",
    lesson: "guidance",
    live: (x) => sg(trackingError(x.h)[x.i], "m"),
  },
  controlLaw: {
    name: "Control law",
    simple: "The rule that turns an error into a push of the engines.",
    why: "All rules follow the same path. They differ in how exactly they follow it and how much fuel they use.",
    technical: "One of five: proportional, PID, LQR, Clohessy-Wiltshire targeting or MPC. Each gets the estimated state and the reference, and returns a bounded acceleration.",
    unit: "method, no unit",
    lesson: "guidance",
    live: (x) => [ALGORITHM[x.status?.algorithm ?? x.config.guidance.algorithm], ""],
  },
  holdPoint: {
    name: "Hold point",
    simple: "A place near Meridian where Tern stops and checks everything before going on.",
    why: "It splits a risky approach into steps. Tern moves on only when position and speed are right.",
    technical: "Point on the approach axis at the hold distance. It counts as reached when Tern stays within 3 % of that distance (at least 3 m) and 0.10 m/s for 20 s.",
    unit: "metres from the target (m)",
    lesson: "guidance",
    live: (x) => num(x.config.guidance.hold_distance_m, 0, "m"),
  },
  transferTime: {
    name: "Transfer time",
    simple: "How long the flight to the hold point takes.",
    why: "A hurried transfer fights against orbital motion and burns fuel. A patient one lets the orbit do the work, up to a point.",
    technical: "Time between the two burns of the transfer. The Clohessy-Wiltshire equations give the start velocity that arrives at the hold point after exactly this time.",
    unit: "minutes (min)",
    lesson: "guidance",
    live: (x) => (x.status?.plan ? num(x.status.plan.transfer_time / 60, 1, "min") : null),
  },
  approachSpeed: {
    name: "Approach speed",
    simple: "The highest speed allowed on the way through the corridor.",
    why: "Fast saves time, slow saves nerves: the closer Tern gets, the less room is left to correct a mistake.",
    technical: "Upper bound of the speed profile. The reference also brakes with a constant deceleration and never uses more than 75 % of the closing speed limit.",
    unit: "metres per second (m/s)",
    math: "v(s)=\\min\\!\\left(v_{max},\\sqrt{v_{end}^2+2as}\\right)",
    lesson: "guidance",
    live: (x) => num(x.config.guidance.max_approach_speed_mps, 2, "m/s"),
  },
  contactSpeed: {
    name: "Contact speed",
    simple: "The speed at the moment the two ports touch.",
    why: "Too fast and the docking ring takes a hard hit. Too slow and the latches do not catch.",
    technical: "End value of the speed profile. The engine accepts a contact between 0.02 and 0.12 m/s, and the closing speed limit at zero distance is 0.10 m/s.",
    unit: "metres per second (m/s)",
    lesson: "docking",
    live: (x) => num(x.config.guidance.contact_speed_mps, 3, "m/s"),
  },

  // Docking
  gap: {
    name: "Port-to-port distance",
    simple: "The space left between the two docking ports.",
    why: "Near the end this is the distance that counts, not the one between the centres.",
    technical: "Component along the axis of the target's port of the vector from port to port.",
    unit: "metres (m)",
    lesson: "docking",
    live: (x) => dist(x.h.at("gap", x.i)),
  },
  lateralOffset: {
    name: "Lateral offset",
    simple: "How far Tern's port is beside the centre line of Meridian's port.",
    why: "The rings only fit together when they meet almost in the middle. The limit is 12 cm.",
    technical: "Distance of the chaser's port from the axis of the target's port, rotation of both craft included.",
    unit: "metres (m)",
    lesson: "docking",
    live: (x) => num(x.h.at("lateral", x.i), 3, "m"),
  },
  lateralSpeed: {
    name: "Lateral speed",
    simple: "How fast Tern slides sideways past the port.",
    why: "Sideways motion at contact scrapes the ring and bends the latches.",
    technical: "Component of the relative port velocity that is perpendicular to the docking axis.",
    unit: "metres per second (m/s)",
    lesson: "docking",
    live: (x) => num(x.h.at("latspeed", x.i), 4, "m/s"),
  },
  orientation: {
    name: "Orientation error",
    simple: "How crooked Tern points at the port.",
    why: "The ring has to land flat. More than 3° and one side touches first.",
    technical: "Angle between the axes of the two docking ports.",
    unit: "degrees (°)",
    lesson: "docking",
    live: (x) => num(x.h.at("orient", x.i), 2, "deg"),
  },
  roll: {
    name: "Roll error",
    simple: "How far Tern is twisted around the docking axis.",
    why: "The guide petals of both rings have to interlock, so the twist must match.",
    technical: "Rotation of the chaser's port about the docking axis relative to the target's port.",
    unit: "degrees (°)",
    lesson: "docking",
    live: (x) => num(x.h.at("roll", x.i), 2, "deg"),
  },
  angularRate: {
    name: "Angular rate",
    simple: "How fast the two craft turn against each other.",
    why: "A spacecraft that still turns at contact would lever the ports apart.",
    technical: "Length of the relative body rate.",
    unit: "degrees per second (°/s)",
    lesson: "docking",
    live: (x) => num(x.h.at("angrate", x.i), 3, "deg/s"),
  },

  // Limits
  corridor: {
    name: "Approach corridor",
    simple: "An invisible funnel in front of the port. Tern has to stay inside it.",
    why: "Inside the funnel there is room to correct an error. Outside it, Tern could hit a solar array.",
    technical: "Cone around the docking axis with a half-angle of 8° by default, plus a radius of 0.5 m at the port. The share shown is the lateral offset divided by the radius at this distance.",
    unit: "share of the limit (%)",
    math: "\\rho\\le\\rho_0+s\\tan\\alpha",
    lesson: "docking",
    live: (x) => share(x.h.at("c_corridor", x.i)),
  },
  speedLimit: {
    name: "Closing speed limit",
    simple: "A speed limit that gets lower the closer Tern is.",
    why: "Tern must always be able to stop before it reaches Meridian.",
    technical: "0.10 m/s plus 0.01 m/s for every metre of port-to-port distance, by default. It applies in the corridor.",
    unit: "share of the limit (%)",
    math: "v_{lim}=v_0+k\\,s",
    lesson: "docking",
    live: (x) => share(x.h.at("c_closing_speed", x.i)),
  },
  keepOut: {
    name: "Keep-out sphere",
    simple: "A ball of space around Meridian that Tern must not enter during the transfer.",
    why: "It keeps a failed manoeuvre from ending in a collision.",
    technical: "Sphere around the target. It applies during the rendezvous phase only; afterwards the corridor takes over.",
    unit: "share of the limit (%)",
    lesson: "guidance",
    live: (x) => share(x.h.at("c_keep_out", x.i)),
  },
  orientationLimit: {
    name: "Orientation limit",
    simple: "How crooked Tern may fly inside the corridor.",
    why: "The sensors and the port have to face Meridian all the way in.",
    technical: "Orientation error divided by the largest value the scenario allows, 10° by default. At contact the stricter 3° applies.",
    unit: "share of the limit (%)",
    lesson: "docking",
    live: (x) => share(x.h.at("c_orientation", x.i)),
  },
  navigationLimit: {
    name: "Navigation limit",
    simple: "How unsure the spacecraft may be about its position and still fly on.",
    why: "Without good navigation the other limits mean nothing.",
    technical: "Navigation 3σ divided by the largest value the scenario allows, 25 m by default.",
    unit: "share of the limit (%)",
    lesson: "estimation",
    live: (x) => share(x.h.at("c_navigation", x.i)),
  },
  rangeBound: {
    name: "Position bound",
    simple: "The farthest distance at which the simulation is still meant to be used.",
    why: "It catches runs that drift away for good.",
    technical: "Distance divided by the largest range of the scenario, 60 km by default.",
    unit: "share of the limit (%)",
    live: (x) => share(x.h.at("c_range_bound", x.i)),
  },
  linearModel: {
    name: "Linear model range",
    simple: "Shows whether the simple equations of relative motion are still good enough.",
    why: "Guidance and the filter plan with these simple equations. Far away they become wrong.",
    technical: "Compares the distance with the range in which the Clohessy-Wiltshire model is accurate for this orbit. The motion itself is always integrated with the full equations.",
    unit: "share of the limit (%)",
    lesson: "clohessy-wiltshire",
    live: (x) => share(x.h.at("c_model_validity", x.i)),
  },

  // Experiments
  seed: {
    name: "Seed",
    simple: "The number that starts the random noise. The same seed gives exactly the same flight again.",
    why: "It makes an experiment repeatable, and different seeds show how much of a result is luck.",
    technical: "Start value of three independent random streams for sensors, thrust errors and attitude knowledge.",
    unit: "whole number",
    lesson: "estimation",
    live: (x) => [String(x.config.seed), ""],
  },
  noise: {
    name: "Sensor noise",
    simple: "The random error of each sensor reading.",
    why: "More noise means a worse position, more corrections and more fuel.",
    technical: "Standard deviation of the normal distribution that is added to the true value. The factor multiplies all sensor noise of the scenario.",
    unit: "multiple of the nominal noise",
    lesson: "estimation",
    live: (x) => [`${x.status?.noise_scale ?? 1}×`, ""],
  },
  standardDeviation: {
    name: "Standard deviation",
    simple: "How much results scatter when only the luck changes.",
    why: "A difference between two methods means little if it is smaller than the scatter.",
    technical: "Sample standard deviation over the seeds of one case.",
    unit: "same unit as the value",
    lesson: "estimation",
  },
  settlingTime: {
    name: "Settling time",
    simple: "How long until Tern follows its path closely and stays there.",
    why: "A law that settles quickly is ready earlier for the next step.",
    technical: "Last moment at which the tracking error is above 1 m, counted from the start of guidance.",
    unit: "seconds (s)",
    lesson: "guidance",
  },
  missionTime: {
    name: "Mission time",
    simple: "Time since the start of the flight, in the simulated world.",
    why: "The clock runs faster than yours: at 100× a flight of an hour takes 36 seconds.",
    technical: "Time of the recorded state on screen. The playback speed changes only how fast recorded states are shown, never the physics.",
    unit: "hours, minutes, seconds",
    live: (x) => [met(x.t), ""],
  },
});

export type TermKey = keyof typeof TERMS;

/** Explanation that belongs to a limit column. */
export const LIMIT_TERM: Record<string, TermKey> = {
  c_corridor: "corridor", c_closing_speed: "speedLimit", c_orientation: "orientationLimit", c_keep_out: "keepOut",
  c_navigation: "navigationLimit", c_range_bound: "rangeBound", c_model_validity: "linearModel",
};

export const liveValue = (k: TermKey, x: Live | null) => (x && x.i >= 0 ? ((TERMS[k] as Term).live?.(x) ?? null) : null);
export const altitudeKm = (h: History, i: number) => grouped(h.at("talt", i) / 1000, 1);
