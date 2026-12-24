import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { MatName } from "./materials";

export interface Part {
  part: string;
  material: MatName;
  geometry: THREE.BufferGeometry;
}

type V3 = [number, number, number];
interface Place {
  at?: V3;
  rot?: V3;
  scale?: V3;
  /** Texture repeats over the geometry. */
  uv?: [number, number];
}

/** Collects primitives and merges them per part and material, so a craft needs about 25 draw calls. */
export class Kit {
  private bins = new Map<string, { part: string; material: MatName; list: THREE.BufferGeometry[] }>();
  private stack = new THREE.Matrix4();
  part = "body";

  /** Run fn with an extra transform applied to everything it adds. */
  within(p: Place, fn: () => void): void {
    const keep = this.stack.clone();
    this.stack.multiply(matrix(p));
    fn();
    this.stack.copy(keep);
  }

  add(material: MatName, g: THREE.BufferGeometry, p: Place = {}): this {
    if (p.uv) {
      const uv = g.getAttribute("uv") as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * p.uv[0], uv.getY(i) * p.uv[1]);
    }
    g.applyMatrix4(matrix(p)).applyMatrix4(this.stack);
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    for (const k of Object.keys(flat.attributes)) if (!["position", "normal", "uv"].includes(k)) flat.deleteAttribute(k);
    const key = `${this.part}|${material}`;
    let bin = this.bins.get(key);
    if (!bin) this.bins.set(key, (bin = { part: this.part, material, list: [] }));
    bin.list.push(flat);
    return this;
  }

  box(m: MatName, size: V3, p: Place = {}) {
    return this.add(m, new THREE.BoxGeometry(...size), p);
  }

  /** Cylinder or cone frustum along +x from x0 to x1. */
  tube(m: MatName, r0: number, r1: number, x0: number, x1: number, o: { seg?: number; open?: boolean; uv?: [number, number] } = {}) {
    const g = new THREE.CylinderGeometry(r1, r0, x1 - x0, o.seg ?? 48, 1, o.open ?? false);
    return this.add(m, g.rotateZ(-Math.PI / 2).translate((x0 + x1) / 2, 0, 0), { uv: o.uv });
  }

  /** Surface of revolution about x. Profile points are [x, radius]. */
  lathe(m: MatName, profile: [number, number][], o: { seg?: number; uv?: [number, number] } = {}) {
    const g = new THREE.LatheGeometry(profile.map(([x, r]) => new THREE.Vector2(r, x)), o.seg ?? 56);
    return this.add(m, g.rotateZ(-Math.PI / 2), { uv: o.uv });
  }

  /** Flat ring facing +x. */
  ring(m: MatName, r0: number, r1: number, x: number, seg = 48) {
    return this.add(m, new THREE.RingGeometry(r0, r1, seg).rotateY(Math.PI / 2).translate(x, 0, 0));
  }

  torus(m: MatName, r: number, t: number, x: number, seg = 48) {
    return this.add(m, new THREE.TorusGeometry(r, t, 10, seg).rotateY(Math.PI / 2).translate(x, 0, 0));
  }

  /** Round bar between two points. */
  rod(m: MatName, a: V3, b: V3, r: number, seg = 8) {
    const [A, B] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), seg, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    g.applyQuaternion(q).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    return this.add(m, g);
  }

  build(): Part[] {
    return [...this.bins.values()].map(({ part, material, list }) => {
      const geometry = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      geometry.computeBoundingSphere();
      return { part, material, geometry };
    });
  }
}

function matrix(p: Place): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...(p.at ?? [0, 0, 0])),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
    new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
  );
}

const TAU = Math.PI * 2;

/**
 * Generic androgynous docking interface facing +x with its mating plane at x = plane. It borrows the general layout
 * of published interface standards (hard-capture ring, guide petals, hooks) and copies no real design.
 * `phase` turns the petals so that two mated interfaces interleave.
 */
export function dockingPort(k: Kit, plane: number, phase: number, alignment: boolean): void {
  k.part = "docking-interface";
  k.tube("grey", 0.86, 0.78, plane - 0.62, plane - 0.2, { uv: [6, 0.5] });
  k.tube("metal", 0.78, 0.78, plane - 0.2, plane - 0.02);
  k.ring("metal", 0.46, 0.78, plane - 0.02);
  k.torus("dark", 0.71, 0.014, plane - 0.018, 64);
  k.torus("dark", 0.66, 0.012, plane - 0.018, 64);
  k.tube("dark", 0.46, 0.46, plane - 0.46, plane - 0.02, { open: true });
  k.add("dark", new THREE.CylinderGeometry(0.459, 0.459, 0.44, 40, 1, true).scale(-1, 1, 1).rotateZ(-Math.PI / 2).translate(plane - 0.24, 0, 0));
  // hatch at the bottom of the tunnel
  k.add("white", new THREE.CircleGeometry(0.46, 40).rotateY(Math.PI / 2).translate(plane - 0.44, 0, 0));
  k.torus("steel", 0.33, 0.02, plane - 0.43);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.13;
    k.box("steel", [0.05, 0.09, 0.055], { at: [plane - 0.035, Math.cos(a) * 0.72, Math.sin(a) * 0.72], rot: [a, 0, 0] });
  }
  for (let i = 0; i < 3; i++) {
    const a = phase + (i / 3) * TAU;
    const shape = new THREE.Shape([
      new THREE.Vector2(-0.24, 0), new THREE.Vector2(0.24, 0), new THREE.Vector2(0.13, 0.24), new THREE.Vector2(-0.13, 0.24),
    ]);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 1 });
    // Shape width runs along the tangent, height along +x leaning inwards.
    const m = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, -Math.sin(a), Math.cos(a)),
      new THREE.Vector3(Math.cos(0.32), -Math.cos(a) * Math.sin(0.32), -Math.sin(a) * Math.sin(0.32)),
      new THREE.Vector3(Math.sin(0.32), Math.cos(a) * Math.cos(0.32), Math.sin(a) * Math.cos(0.32)),
    );
    m.setPosition(plane - 0.03, Math.cos(a) * 0.55, Math.sin(a) * 0.55);
    k.add("metal", g.applyMatrix4(m));
  }
  if (alignment) {
    // Flat target on the hatch with a raised cross: they line up only when seen along the docking axis.
    k.add("target", new THREE.CircleGeometry(0.2, 40).rotateY(Math.PI / 2).rotateX(Math.PI / 2).translate(plane - 0.435, 0, 0));
    k.box("cross", [0.012, 0.15, 0.018], { at: [plane - 0.26, 0, 0] });
    k.box("cross", [0.012, 0.018, 0.15], { at: [plane - 0.26, 0, 0] });
    k.rod("steel", [plane - 0.43, 0, 0], [plane - 0.262, 0, 0], 0.006);
  }
}

/** Solar wing from the root outward along +y of the current transform, cells facing +x. */
export function solarWing(k: Kit, o: { root: number; panels: number; panel: number; width: number }): void {
  const { root, panels, panel, width } = o;
  k.rod("metal", [0, 0, 0], [0, root, 0], 0.07, 12);
  k.box("steel", [0.26, 0.22, 0.26], { at: [0, root * 0.55, 0] });
  for (let i = 0; i < panels; i++) {
    const y = root + panel * (i + 0.5) + i * 0.05;
    k.box("array", [0.035, panel, width], { at: [-0.004, y, 0] });
    const cells = new THREE.PlaneGeometry(width - 0.07, panel - 0.06);
    k.add("solar", cells.rotateY(Math.PI / 2), { at: [0.0155, y, 0], uv: [width / 1.6, panel / 1.6] });
    k.box("metal", [0.05, 0.035, width + 0.05], { at: [0, y - panel / 2, 0] });
    k.box("metal", [0.05, panel, 0.03], { at: [0, y, width / 2] });
    k.box("metal", [0.05, panel, 0.03], { at: [0, y, -width / 2] });
  }
  k.box("metal", [0.05, 0.035, width + 0.05], { at: [0, root + panels * (panel + 0.05) - 0.04, 0] });
}

/** Block of small nozzles. Each entry of dirs is the exhaust direction. */
export function thrusterPod(k: Kit, at: V3, dirs: V3[], size = 0.26): void {
  k.box("silver", [size * 1.5, size, size], { at });
  for (const d of dirs) {
    const g = new THREE.CylinderGeometry(0.03, 0.075, 0.16, 16, 1, true);
    const v = new THREE.Vector3(...d).normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), v));
    g.translate(at[0] + v.x * (size * 0.5 + 0.08), at[1] + v.y * (size * 0.5 + 0.08), at[2] + v.z * (size * 0.5 + 0.08));
    k.add("nozzle", g);
  }
}
