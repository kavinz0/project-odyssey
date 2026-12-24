/** Where a category of the library is used: the lesson that explains it and the tool that applies it. */
export const TOPIC: Record<string, { lesson: string; lessonTitle: string; tool: string; toolTitle: string }> = {
  "Orbital mechanics": { lesson: "two-body", lessonTitle: "Two-body motion", tool: "/orbital", toolTitle: "Orbital Mechanics" },
  "Relative motion": { lesson: "clohessy-wiltshire", lessonTitle: "Clohessy-Wiltshire model", tool: "/rendezvous", toolTitle: "Rendezvous Analysis" },
  Rendezvous: { lesson: "relative-motion", lessonTitle: "Relative motion", tool: "/rendezvous", toolTitle: "Rendezvous Analysis" },
  Guidance: { lesson: "guidance", lessonTitle: "Guidance laws", tool: "/guidance", toolTitle: "Guidance Systems" },
  "State estimation": { lesson: "kalman", lessonTitle: "Kalman filtering", tool: "/navigation", toolTitle: "Navigation & Estimation" },
  "Spacecraft navigation": { lesson: "frames", lessonTitle: "Coordinate frames", tool: "/navigation", toolTitle: "Navigation & Estimation" },
  "Numerical methods": { lesson: "integration", lessonTitle: "Numerical integration", tool: "/orbital", toolTitle: "Orbital Mechanics" },
};
