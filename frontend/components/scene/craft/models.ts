import * as THREE from "three";
import { dockingPort, Kit, solarWing, thrusterPod, type Part } from "./kit";

/**
 * Two invented spacecraft, drawn to the scale used by the engine: the origin is the centre of mass, the docking axis
 * is +x, and the port planes are 6.70 m (target) and 3.55 m (chaser) from the origin.
 */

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

const ring = (n: number, phase = 0) => Array.from({ length: n }, (_, i) => phase + (i / n) * Math.PI * 2);

/** "Meridian": a 42 t crew-tended platform. */
export function buildTarget(): Part[] {
  const k = new Kit();

  k.part = "pressure-module";
  k.lathe("white", [[-2.2, 0], [-2.2, 1.9], [-1.95, 2.12], [3.75, 2.12], [4.0, 2.06], [5.35, 1.16], [5.6, 1.1], [5.6, 0]], { uv: [6, 4] });
  for (const x of [-1.95, -0.3, 1.5, 3.75]) k.torus("steel", 2.13, 0.045, x, 72);
  k.tube("grey", 1.14, 1.02, 5.6, 6.1, { uv: [6, 0.6] });
  for (const a of ring(4, 0.4)) {
    // handrails along the hull
    k.within({ rot: [a, 0, 0] }, () => {
      k.rod("gold", [0.1, 2.27, 0], [3.3, 2.27, 0], 0.018);
      for (const x of [0.1, 1.2, 2.3, 3.3]) k.rod("metal", [x, 2.1, 0], [x, 2.27, 0], 0.015);
    });
  }
  for (const [x, a] of [[0.8, 1.15], [2.6, 1.15], [0.8, -2.2]] as const)
    k.within({ rot: [a, 0, 0] }, () => {
      k.add("metal", new THREE.TorusGeometry(0.29, 0.05, 10, 32).rotateX(Math.PI / 2), { at: [x, 2.13, 0] });
      k.add("glass", new THREE.CylinderGeometry(0.27, 0.27, 0.03, 32), { at: [x, 2.13, 0] });
    });
  for (const [x, a, l] of [[0.4, 2.4, 1.1], [2.5, -0.9, 0.8], [1.6, 3.6, 0.7], [3.0, 0.05, 0.6]] as const)
    k.within({ rot: [a, 0, 0] }, () => k.box("silver", [l, 0.24, 0.62], { at: [x, 2.2, 0], uv: [2, 1] }));

  k.part = "service-module";
  k.tube("gold", 1.62, 1.62, -5.0, -2.2, { uv: [7, 3] });
  k.torus("metal", 1.64, 0.05, -2.45, 64);
  k.torus("metal", 1.64, 0.05, -5.0, 64);
  k.lathe("steel", [[-5.55, 0], [-5.55, 1.05], [-5.0, 1.62]], { uv: [4, 1] });
  for (const a of ring(6, 0.3)) k.within({ rot: [a, 0, 0] }, () => k.box("grey", [1.3, 0.2, 0.75], { at: [-3.7, 1.7, 0], uv: [1, 0.5] }));
  k.lathe("nozzle", [[-6.15, 0.42], [-5.85, 0.3], [-5.55, 0.13]], { seg: 32 });

  k.part = "truss";
  for (const s of [-1, 1]) {
    for (const [px, py] of [[-0.45, -0.45], [0.45, -0.45], [0.45, 0.45], [-0.45, 0.45]])
      k.rod("metal", [px - 0.4, py, s * 1.7], [px - 0.4, py, s * 5.9], 0.045);
    for (let i = 0; i < 5; i++) {
      const z0 = s * (1.9 + i * 0.8);
      const z1 = s * (2.7 + i * 0.8);
      const f = i % 2 ? 1 : -1;
      for (const q of [-0.45, 0.45]) {
        k.rod("metal", [-0.4 - 0.45 * f, q, z0], [-0.4 + 0.45 * f, q, z1], 0.026, 6);
        k.rod("metal", [-0.4 + q, -0.45 * f, z0], [-0.4 + q, 0.45 * f, z1], 0.026, 6);
      }
      for (const [a, b] of [[[-0.85, -0.45], [0.05, -0.45]], [[0.05, -0.45], [0.05, 0.45]], [[0.05, 0.45], [-0.85, 0.45]], [[-0.85, 0.45], [-0.85, -0.45]]])
        k.rod("metal", [a[0], a[1], z1], [b[0], b[1], z1], 0.026, 6);
    }
    k.box("silver", [1.1, 1.1, 0.5], { at: [-0.4, 0, s * 6.1] });
  }

  k.part = "solar-array";
  // Wings extend along the orbit normal and face radially outward.
  for (const s of [-1, 1])
    for (const t of [-1, 1])
      k.within({ at: [-0.4, 0, s * 6.35], rot: [s * (Math.PI / 2), 0, 0] }, () =>
        k.within({ at: [t * 2.5, 0, 0], rot: [0, (s * Math.PI) / 2, 0] }, () => {
          k.rod("metal", [0, 0.1, 0], [0, 0.1, -t * s * 2.4], 0.06, 10);
          solarWing(k, { root: 0.6, panels: 5, panel: 2.3, width: 3.6 });
        }),
      );

  k.part = "radiator";
  for (const s of [-1, 1]) {
    k.rod("metal", [-3.4, s * 1.5, 0], [-3.4, s * 2.5, 0], 0.09, 12);
    for (let i = 0; i < 3; i++) {
      k.box("radiator", [2.5, 1.75, 0.06], { at: [-3.4, s * (3.35 + i * 1.82), 0], uv: [1, 2] });
      k.box("metal", [2.55, 0.05, 0.09], { at: [-3.4, s * (2.46 + i * 1.82), 0] });
    }
  }

  k.part = "antenna";
  k.rod("metal", [-1.2, -1.9, 0.9], [-1.9, -3.1, 1.5], 0.045);
  k.within({ at: [-1.95, -3.2, 1.55], rot: [0.5, 0, 0.6] }, () => {
    const dish: THREE.Vector2[] = Array.from({ length: 12 }, (_, i) => new THREE.Vector2((i / 11) * 0.85, -((i / 11) ** 2) * 0.24));
    k.add("cross", new THREE.LatheGeometry(dish, 40));
    k.add("grey", new THREE.LatheGeometry([...dish].reverse().map((p) => new THREE.Vector2(p.x, p.y + 0.012)), 40));
    k.rod("metal", [0, 0, 0], [0, -0.5, 0], 0.02);
    k.add("dark", new THREE.SphereGeometry(0.06, 16, 12), { at: [0, -0.5, 0] });
  });
  k.rod("metal", [2.9, 1.5, -1.5], [3.4, 2.5, -2.5], 0.015);
  k.rod("metal", [2.9, -1.5, -1.5], [3.4, -2.5, -2.5], 0.015);

  k.part = "sensors";
  for (const a of ring(3, 1.1))
    k.within({ rot: [a, 0, 0] }, () => {
      k.box("dark", [0.34, 0.24, 0.24], { at: [5.2, 1.5, 0] });
      k.add("glass", new THREE.CylinderGeometry(0.08, 0.08, 0.06, 20).rotateZ(Math.PI / 2), { at: [5.39, 1.5, 0] });
    });
  for (const [a, m] of [[0, "lamp"], [Math.PI, "lamp"], [Math.PI / 2, "red"], [-Math.PI / 2, "green"]] as const)
    k.within({ rot: [a, 0, 0] }, () => k.add(m, new THREE.SphereGeometry(0.045, 12, 8), { at: [6.02, 1.08, 0] }));

  k.part = "thrusters";
  for (const a of ring(4, Math.PI / 4))
    k.within({ rot: [a, 0, 0] }, () => thrusterPod(k, [-4.6, 1.78, 0], [[-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]));

  dockingPort(k, 6.7, Math.PI / 2, true);
  return k.build();
}

/** Exhaust ports of the chaser: position and exhaust direction in body axes. */
export const PODS: { at: [number, number, number]; out: [number, number, number][] }[] = ring(4, Math.PI / 4).map((a) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return {
    at: [0.35, 1.98 * c, 1.98 * s],
    out: [[1, 0, 0], [-1, 0, 0], [0, Math.sign(c), 0], [0, 0, Math.sign(s)]],
  };
});

/** "Tern": a 6.5 t transfer vehicle. */
export function buildChaser(): Part[] {
  const k = new Kit();

  k.part = "capsule";
  k.lathe("white", [[0.35, 0], [0.35, 1.72], [0.5, 1.8], [2.55, 1.02], [2.85, 0.94], [2.95, 0.9], [2.95, 0]], { uv: [5, 2] });
  k.torus("steel", 1.8, 0.04, 0.5, 72);
  k.torus("steel", 1.03, 0.03, 2.55, 56);
  for (const a of [0.55, -0.55, Math.PI - 0.55, Math.PI + 0.55])
    k.within({ rot: [a, 0, 0] }, () =>
      k.within({ at: [1.55, 1.42, 0], rot: [0, 0, -0.364] }, () => {
        k.box("steel", [0.52, 0.05, 0.36], { at: [0, 0, 0] });
        k.box("glass", [0.42, 0.06, 0.27], { at: [0, 0.004, 0] });
      }),
    );
  for (const a of ring(2, Math.PI / 2))
    k.within({ rot: [a, 0, 0] }, () => k.rod("gold", [0.9, 1.72, 0.25], [2.2, 1.22, 0.25], 0.016));

  k.part = "trunk";
  k.tube("silver", 1.78, 1.78, -0.05, 0.35, { uv: [8, 0.6] });
  k.tube("gold", 1.7, 1.7, -2.25, -0.05, { uv: [8, 2.4] });
  for (const x of [-2.2, -1.15, -0.05]) k.torus("metal", 1.72, 0.04, x, 64);
  for (const a of ring(8, 0.2)) k.within({ rot: [a, 0, 0] }, () => k.box("steel", [2.1, 0.05, 0.07], { at: [-1.15, 1.72, 0] }));
  k.lathe("dark", [[-2.42, 0], [-2.42, 1.2], [-2.25, 1.7]]);
  for (const a of ring(2, 0)) k.within({ rot: [a, 0, 0] }, () => k.box("grey", [0.9, 0.18, 0.8], { at: [-1.2, 1.78, 0], uv: [1, 0.6] }));

  k.part = "engine";
  k.lathe("nozzle", [[-3.35, 0.62], [-3.0, 0.5], [-2.72, 0.32], [-2.52, 0.16], [-2.42, 0.2]], { seg: 48 });
  k.torus("steel", 0.62, 0.02, -3.35);
  for (const a of ring(4)) k.within({ rot: [a, 0, 0] }, () => k.rod("metal", [-2.42, 0.85, 0], [-2.7, 0.35, 0], 0.028));
  for (const a of ring(4, Math.PI / 4))
    k.within({ rot: [a, 0, 0] }, () => k.add("silver", new THREE.SphereGeometry(0.34, 24, 16), { at: [-2.45, 0.98, 0], uv: [2, 1] }));

  k.part = "solar-array";
  // Wings on the orbit-normal axis, turned to face radially outward once docked attitude is held.
  for (const s of [-1, 1])
    k.within({ at: [-1.25, 0, s * 1.7], rot: [s * (Math.PI / 2), 0, 0] }, () =>
      k.within({ rot: [0, (-s * Math.PI) / 2, 0] }, () => solarWing(k, { root: 0.9, panels: 4, panel: 1.35, width: 1.9 })),
    );

  k.part = "thrusters";
  for (const p of PODS) thrusterPod(k, p.at, p.out, 0.22);

  k.part = "antenna";
  k.rod("metal", [-0.6, -1.7, 0.35], [-0.75, -2.35, 0.45], 0.03);
  k.within({ at: [-0.77, -2.42, 0.46], rot: [0, 0, Math.PI] }, () => {
    const dish = Array.from({ length: 10 }, (_, i) => new THREE.Vector2((i / 9) * 0.42, ((i / 9) ** 2) * 0.13));
    k.add("cross", new THREE.LatheGeometry(dish, 32));
    k.add("grey", new THREE.LatheGeometry([...dish].reverse().map((p) => new THREE.Vector2(p.x, p.y - 0.01)), 32));
    k.rod("metal", [0, 0, 0], [0, 0.26, 0], 0.012);
    k.add("dark", new THREE.SphereGeometry(0.035, 12, 8), { at: [0, 0.26, 0] });
  });
  k.rod("metal", [-1.9, 1.7, 0.5], [-2.6, 2.6, 0.8], 0.012);

  k.part = "sensors";
  k.box("dark", [0.3, 0.26, 0.42], { at: [2.62, -1.1, 0] });
  for (const z of [-0.1, 0.1]) k.add("glass", new THREE.CylinderGeometry(0.065, 0.065, 0.05, 20).rotateZ(Math.PI / 2), { at: [2.78, -1.1, z] });
  k.box("dark", [0.26, 0.2, 0.26], { at: [2.62, 1.08, 0] });
  k.add("glass", new THREE.CylinderGeometry(0.075, 0.075, 0.05, 20).rotateZ(Math.PI / 2), { at: [2.76, 1.08, 0] });
  for (const z of [-1, 1]) k.add("lamp", new THREE.SphereGeometry(0.05, 12, 8), { at: [2.66, 0, z * 1.05] });
  k.add("red", new THREE.SphereGeometry(0.04, 12, 8), { at: [0.35, 0, 1.86] });
  k.add("green", new THREE.SphereGeometry(0.04, 12, 8), { at: [0.35, 0, -1.86] });

  dockingPort(k, 3.55, Math.PI / 6, false);
  return k.build();
}
