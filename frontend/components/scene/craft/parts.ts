/** Names and explanations of the parts that can be selected in the 3D view. */
export const PART_INFO: Record<string, { name: string; text: string }> = {
  "pressure-module": { name: "Pressurised module", text: "Main volume of the platform, covered by debris-shield panels." },
  "service-module": { name: "Service section", text: "Power, thermal control and attitude hardware." },
  "docking-interface": { name: "Docking interface", text: "Mating ring, guide petals and hooks. Its plane is where contact is judged." },
  "solar-array": { name: "Solar array", text: "Photovoltaic wings. Drawn for appearance; power is not simulated." },
  radiator: { name: "Radiator", text: "Rejects heat to space. Thermal behaviour is not simulated." },
  truss: { name: "Truss", text: "Carries the arrays and radiators." },
  antenna: { name: "Antenna", text: "Steerable dish. Communication is not simulated." },
  sensors: { name: "Relative sensors", text: "Stand for the navigation sensor. Its noise, dropouts and rate come from the scenario." },
  thrusters: { name: "Thrusters", text: "The model applies one bounded force. Plumes show its direction and size." },
  engine: { name: "Main engine", text: "Drawn for appearance. All simulated thrust comes from the bounded force model." },
  capsule: { name: "Forward module", text: "Carries the docking interface, windows and sensors." },
  trunk: { name: "Service module", text: "Tanks and electronics under multilayer insulation." },
};
