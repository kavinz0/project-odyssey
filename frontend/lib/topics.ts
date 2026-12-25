/** Where a category of the library is used: the lesson that explains it and the tool that applies it. */
export const TOPIC: Record<string, { lesson: string; lessonTitle: string; tool: string; toolTitle: string }> = {
  "Orbital mechanics": { lesson: "two-body", lessonTitle: "Two-body motion", tool: "/analysis/orbital-mechanics", toolTitle: "Orbital mechanics" },
  "Relative motion": { lesson: "clohessy-wiltshire", lessonTitle: "Clohessy-Wiltshire model", tool: "/analysis/relative-motion", toolTitle: "Relative motion" },
  Rendezvous: { lesson: "relative-motion", lessonTitle: "Relative motion", tool: "/analysis/relative-motion", toolTitle: "Relative motion" },
  Guidance: { lesson: "guidance", lessonTitle: "Guidance laws", tool: "/analysis/guidance", toolTitle: "Guidance" },
  "State estimation": { lesson: "kalman", lessonTitle: "Kalman filtering", tool: "/analysis/navigation", toolTitle: "Navigation" },
  "Spacecraft navigation": { lesson: "frames", lessonTitle: "Coordinate frames", tool: "/analysis/navigation", toolTitle: "Navigation" },
  "Numerical methods": { lesson: "integration", lessonTitle: "Numerical integration", tool: "/analysis/orbital-mechanics", toolTitle: "Orbital mechanics" },
};
