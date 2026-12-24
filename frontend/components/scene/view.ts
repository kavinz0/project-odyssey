import * as THREE from "three";
import { Sample } from "@/lib/astro/sample";

/**
 * State shared by the scene components inside one frame. There is a single canvas, so a module object is enough.
 * The near scene has its origin at the target's centre of mass, inertial axes, metres. Everything large is kept in
 * float64 here and only becomes float32 after the origin has been subtracted.
 */
export const view = {
  sample: new Sample(),
  /** Camera position minus target position, ECI, metres. */
  cam: new Float64Array(3),
  /** Target position, ECI, metres. */
  origin: new Float64Array(3),
  camera: new THREE.PerspectiveCamera(38, 1, 0.1, 1e6),
  lvlh: new THREE.Quaternion(),
  sun: new THREE.Vector3(1, 0, 0),
  /** Earth rotation angle, rad. */
  theta: 0,
  /** Distance from the camera to its focus, metres. */
  distance: 60,
  width: 1,
  height: 1,
  /** Set by the host. Draws one frame when the loop is on demand. */
  invalidate: () => {},
  /** Renders now and returns the picture. */
  capture: null as null | ((type?: string) => string),
  fps: 0,
  /** Frames drawn since start-up. */
  frames: 0,
};

const EARTH_R = 6_378_137;

/** Is a point (relative to the target, ECI, metres) hidden behind the Earth as seen from the camera? */
export function behindEarth(p: ArrayLike<number>): boolean {
  const ox = view.origin[0] + view.cam[0];
  const oy = view.origin[1] + view.cam[1];
  const oz = view.origin[2] + view.cam[2];
  const dx = p[0] - view.cam[0];
  const dy = p[1] - view.cam[1];
  const dz = p[2] - view.cam[2];
  const dd = dx * dx + dy * dy + dz * dz;
  const b = (ox * dx + oy * dy + oz * dz) / dd;
  if (b >= 0 || b <= -1) return false;
  const c = ox * ox + oy * oy + oz * oz - b * b * dd;
  return c < EARTH_R * EARTH_R;
}
