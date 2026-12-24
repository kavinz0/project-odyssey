/** Table of contents of the documentation. The text itself is in components/learn. */
export interface Lesson {
  slug: string;
  title: string;
  summary: string;
  group: "Orbits" | "Relative motion" | "Navigation" | "Guidance and docking";
}

export const LESSONS: Lesson[] = [
  { slug: "two-body", title: "Two-body motion", summary: "Gravity, energy and why orbits close", group: "Orbits" },
  { slug: "elements", title: "Orbital elements", summary: "Six numbers that describe an orbit", group: "Orbits" },
  { slug: "frames", title: "Coordinate frames", summary: "ECI, ECEF, LVLH and body axes", group: "Orbits" },
  { slug: "integration", title: "Numerical integration", summary: "How states are stepped in time, and the error made", group: "Orbits" },
  { slug: "relative-motion", title: "Relative motion", summary: "What one spacecraft sees of another", group: "Relative motion" },
  { slug: "clohessy-wiltshire", title: "Clohessy-Wiltshire model", summary: "The linear equations, their assumptions and limits", group: "Relative motion" },
  { slug: "estimation", title: "State estimation", summary: "Measurements, noise and uncertainty", group: "Navigation" },
  { slug: "kalman", title: "Kalman filtering", summary: "Prediction, update and consistency checks", group: "Navigation" },
  { slug: "guidance", title: "Guidance laws", summary: "Five ways to turn an error into thrust", group: "Guidance and docking" },
  { slug: "docking", title: "Docking validation", summary: "What has to hold at contact", group: "Guidance and docking" },
];
