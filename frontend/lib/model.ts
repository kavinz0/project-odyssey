/** What the model contains and leaves out. The exact version with sources is docs/TECHNICAL_MODEL.md. */
export interface Area {
  id: string;
  name: string;
  /** One sentence for somebody new. */
  simple: string;
  included: string[];
  left: string[];
  /** What the gap does to a result. */
  effect: string;
  math?: string;
  lesson?: string;
  see?: { href: string; label: string };
}

export const AREAS: Area[] = [
  {
    id: "orbits", name: "Orbits",
    simple: "Both spacecraft fall around the Earth on their own path. The engine follows each one separately.",
    included: ["Gravity of the Earth as a point mass", "The bulge of the Earth (J2), if switched on", "Drag in a thin static atmosphere from 150 to 1000 km, if switched on"],
    left: ["Finer details of the gravity field", "Gravity of the Moon and the Sun", "Pressure of sunlight", "Gravity between the two spacecraft"],
    effect: "Over the hours of a rendezvous the differences between the two orbits stay realistic. The position over the ground after days would not be.",
    math: "\\ddot{\\mathbf r}=-\\dfrac{\\mu}{r^3}\\,\\mathbf r+\\mathbf a_{J_2}+\\mathbf a_D+\\mathbf a_T",
    lesson: "two-body", see: { href: "/analysis/orbital-mechanics", label: "Orbital mechanics" },
  },
  {
    id: "relative", name: "Planning with a simpler model",
    simple: "To plan and to predict, the spacecraft uses short equations that treat the orbit as a circle and the distance as small.",
    included: ["Clohessy-Wiltshire equations for planning, the filter, three of the five control laws and the predicted path", "A warning when the distance passes 1 % of the orbit radius or the eccentricity passes 0.01"],
    left: ["Second-order terms: at four times the distance the error is about sixteen times larger"],
    effect: "What really happens is never computed with the short equations. Far away or on a stretched orbit the plan gets worse, but the simulated flight stays right.",
    math: "\\ddot x=3n^2x+2n\\dot y,\\quad \\ddot y=-2n\\dot x,\\quad \\ddot z=-n^2z",
    lesson: "relative-motion", see: { href: "/analysis/relative-motion", label: "Relative motion" },
  },
  {
    id: "sensors", name: "Sensors",
    simple: "The spacecraft never sees the truth. It gets readings with errors.",
    included: ["Noise with a fixed part and a part that grows with distance", "Missed readings, gross errors and outages", "The same noise for every run with the same seed"],
    left: ["Real cameras, radar or satellite navigation", "Lighting, blinding and field of view", "Slow drifts and fixed offsets of a sensor"],
    effect: "Results show how noise of a certain size matters. They do not show how a certain product would perform.",
    math: "\\mathbf z=h(\\mathbf x)+\\mathbf v,\\quad \\mathbf v\\sim\\mathcal N(0,R)",
    lesson: "estimation", see: { href: "/analysis/navigation", label: "Navigation" },
  },
  {
    id: "thrust", name: "Thrust and propellant",
    simple: "Tern can push in any direction, but only so hard, and each push costs propellant.",
    included: ["A limit on the force", "Random errors in size and direction", "Mass that shrinks with the propellant used"],
    left: ["Single thrusters, valves and the smallest possible pulse", "Turning forces caused by thrust", "Gas that hits the other spacecraft", "An empty tank"],
    effect: "Very small corrections look smoother and cheaper than on a real spacecraft.",
    math: "\\dot m=-\\dfrac{F}{I_{sp}\\,g_0}",
    lesson: "guidance", see: { href: "/analysis/guidance", label: "Guidance" },
  },
  {
    id: "attitude", name: "Turning",
    simple: "Tern turns like a rigid body with limited torque. Meridian holds a set attitude.",
    included: ["Euler's equations for Tern", "Limits on torque and turning rate", "A slow, slightly uncertain motion of Meridian, if chosen"],
    left: ["Reaction wheels", "Moving fuel and bending solar arrays", "Any reaction of Meridian to contact"],
    effect: "Pointing is a little better than it would be with flexible hardware.",
    math: "I\\dot{\\boldsymbol\\omega}+\\boldsymbol\\omega\\times I\\boldsymbol\\omega=\\boldsymbol\\tau",
    lesson: "frames", see: { href: "/spacecraft", label: "Spacecraft" },
  },
  {
    id: "docking", name: "Docking",
    simple: "The engine measures how the two rings meet, and decides at the moment of contact.",
    included: ["Gap, offset, speed, tilt, roll and turning rate between the ports", "Eight conditions that must all be met at contact", "Phases that advance only when their conditions hold, never by time alone"],
    left: ["Latches, springs and bouncing off", "Forces on the structure", "Collisions of other parts of the hulls"],
    effect: "A pass means that the contact was gentle and straight enough. It says nothing about the mechanism that would hold the two together.",
    lesson: "docking", see: { href: "/analysis/docking", label: "Docking" },
  },
  {
    id: "numbers", name: "Numbers and repeatability",
    simple: "Time advances in small steps. The same scenario with the same seed gives the same flight, every time.",
    included: ["Three integration methods with a choice of step", "Separate random streams for sensors, thrust and attitude", "Checkpoints that continue a run bit for bit"],
    left: ["Identical last digits on every type of computer"],
    effect: "Differences between two runs come from what you changed, not from chance in the program.",
    lesson: "integration", see: { href: "/analysis/orbital-mechanics", label: "Accuracy study" },
  },
  {
    id: "picture", name: "The picture",
    simple: "Positions, attitudes, thrust and light come from the engine. The shapes of the spacecraft are drawn.",
    included: ["Position and attitude of both vehicles", "Direction and size of the thrust in the plumes", "The Sun, the shadow and the turning Earth"],
    left: ["Real vehicles: Tern and Meridian are fictional", "Clouds and weather of a real day", "Exact longitudes, because small motions of the Earth's axis are ignored"],
    effect: "Use the picture to understand the motion. Take values from the readings and charts.",
    see: { href: "/spacecraft", label: "Spacecraft" },
  },
];

export const CONSTANTS: [string, string, string, string][] = [
  ["Gravitational parameter of the Earth, μ", "3.986004418 × 10¹⁴", "m³/s²", "WGS 84"],
  ["Equatorial radius, R", "6,378,137", "m", "WGS 84"],
  ["Flattening", "1 / 298.257223563", "", "WGS 84"],
  ["Rotation rate of the Earth", "7.292115 × 10⁻⁵", "rad/s", "WGS 84"],
  ["J2", "1.08262668 × 10⁻³", "", "EGM96"],
  ["Standard gravity, g₀", "9.80665", "m/s²", "Definition"],
];
