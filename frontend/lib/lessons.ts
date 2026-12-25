/** Table of contents of the documentation. The text itself is in components/learn. */
export interface Lesson {
  slug: string;
  title: string;
  summary: string;
  group: "Orbits" | "Relative motion" | "Navigation" | "Guidance and docking";
  /** Page of the simulator that applies it. */
  tool: { href: string; label: string };
  /** Keys in the research library. */
  refs: string[];
}

export const LESSONS: Lesson[] = [
  { slug: "two-body", title: "Two-body motion", summary: "Gravity, energy and why orbits close", group: "Orbits", tool: { href: "/analysis/orbital-mechanics", label: "Orbital mechanics" }, refs: ["montenbruck2000"] },
  { slug: "elements", title: "Orbital elements", summary: "Six numbers that describe an orbit", group: "Orbits", tool: { href: "/analysis/orbital-mechanics", label: "Orbital mechanics" }, refs: ["montenbruck2000"] },
  { slug: "frames", title: "Coordinate frames", summary: "ECI, ECEF, LVLH and body axes", group: "Orbits", tool: { href: "/analysis/orbital-mechanics", label: "Orbital mechanics" }, refs: ["montenbruck2000", "markley2014"] },
  { slug: "integration", title: "Numerical integration", summary: "How states are stepped in time, and the error made", group: "Orbits", tool: { href: "/analysis/orbital-mechanics", label: "Orbital mechanics" }, refs: ["hairer1993", "dormand1980", "verlet1967"] },
  { slug: "relative-motion", title: "Relative motion", summary: "What one spacecraft sees of another", group: "Relative motion", tool: { href: "/analysis/relative-motion", label: "Relative motion" }, refs: ["fehse2003", "schaub2001", "yamanaka2002"] },
  { slug: "clohessy-wiltshire", title: "Clohessy-Wiltshire model", summary: "The linear equations, their assumptions and limits", group: "Relative motion", tool: { href: "/analysis/relative-motion", label: "Relative motion" }, refs: ["cw1960", "hill1878", "yamanaka2002"] },
  { slug: "estimation", title: "State estimation", summary: "Measurements, noise and uncertainty", group: "Navigation", tool: { href: "/analysis/navigation", label: "Navigation" }, refs: ["barshalom2002", "woffinden2007"] },
  { slug: "kalman", title: "Kalman filtering", summary: "Prediction, update and consistency checks", group: "Navigation", tool: { href: "/analysis/navigation", label: "Navigation" }, refs: ["kalman1960", "barshalom2002"] },
  { slug: "guidance", title: "Guidance laws", summary: "Five ways to turn an error into thrust", group: "Guidance and docking", tool: { href: "/analysis/guidance", label: "Guidance" }, refs: ["fehse2003", "breger2008", "dicairano2012", "osqp2020"] },
  { slug: "docking", title: "Docking validation", summary: "What has to hold at contact", group: "Guidance and docking", tool: { href: "/analysis/docking", label: "Docking" }, refs: ["fehse2003", "goodman2006"] },
];
