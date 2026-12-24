import type { Scenario } from "./types";

/** Fictional vehicles. Each is a set of scenario values; choosing one fills them in. */
export interface Vehicle<K extends "chaser" | "target"> {
  id: string;
  label: string;
  hint: string;
  values: Partial<Scenario[K]>;
}

export const CHASERS: Vehicle<"chaser">[] = [
  {
    id: "tern", label: "Tern transfer vehicle", hint: "6.5 t, 420 N",
    values: { mass_kg: 6500, inertia_kgm2: [9000, 13500, 13500], max_thrust_n: 420, isp_s: 300, max_torque_nm: 140, port_offset_m: 3.55, ballistic_m2_per_kg: 0.008 },
  },
  {
    id: "tern-cargo", label: "Tern, loaded cargo", hint: "11 t, 420 N, slower response",
    values: { mass_kg: 11000, inertia_kgm2: [16000, 26000, 26000], max_thrust_n: 420, isp_s: 300, max_torque_nm: 140, port_offset_m: 3.55, ballistic_m2_per_kg: 0.005 },
  },
  {
    id: "tern-light", label: "Tern, light", hint: "4.2 t, 300 N",
    values: { mass_kg: 4200, inertia_kgm2: [5800, 8700, 8700], max_thrust_n: 300, isp_s: 290, max_torque_nm: 100, port_offset_m: 3.55, ballistic_m2_per_kg: 0.012 },
  },
];

export const TARGETS: Vehicle<"target">[] = [
  {
    id: "meridian", label: "Meridian platform", hint: "42 t, attitude held",
    values: { mass_kg: 42000, port_offset_m: 6.7, residual_rate_dps: [0, 0, 0], attitude_offset_deg: [0, 0, 0] },
  },
  {
    id: "meridian-drift", label: "Meridian, slow drift", hint: "42 t, 0.002 deg/s residual rate",
    values: { mass_kg: 42000, port_offset_m: 6.7, residual_rate_dps: [0, 0, 0.002], attitude_offset_deg: [0, 0, 0] },
  },
  {
    id: "meridian-tilt", label: "Meridian, tilted 2 deg", hint: "42 t, constant pointing offset",
    values: { mass_kg: 42000, port_offset_m: 6.7, residual_rate_dps: [0, 0, 0], attitude_offset_deg: [0, 0, 2] },
  },
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const vehicleId = <K extends "chaser" | "target">(list: Vehicle<K>[], v: Scenario[K]) =>
  list.find((x) => Object.entries(x.values).every(([k, val]) => same(v[k as keyof Scenario[K]], val)))?.id ?? "custom";
