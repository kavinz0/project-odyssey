"use client";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { sampleAt } from "@/lib/astro/sample";
import { OMEGA_EARTH } from "@/lib/astro/orbit";
import { useScene, type CameraMode } from "@/lib/scene-store";
import { partCentre } from "./crafts";
import { view } from "./view";

const DEG = Math.PI / 180;
const MIN = 6;
const MAX = 9e7;

interface Rig {
  az: number;
  el: number;
  /** Natural log of the distance, or of the zoom factor in fitted modes. */
  zoom: number;
  pan: [number, number, number];
}

/** Starting view of each mode: azimuth and elevation in the mode's frame, distance in metres or fit factor. */
const PRESET: Record<CameraMode, { az: number; el: number; dist: number; fov: number }> = {
  free: { az: 232, el: 14, dist: 46, fov: 38 },
  target: { az: 236, el: 13, dist: 44, fov: 38 },
  chaser: { az: 214, el: 12, dist: 17, fov: 38 },
  both: { az: 222, el: 11, dist: 1, fov: 38 },
  earth: { az: -28, el: 24, dist: 2.35e7, fov: 38 },
  relative: { az: 236, el: 26, dist: 1, fov: 34 },
  plane: { az: 270, el: 0, dist: 1, fov: 24 },
  top: { az: 270, el: 88, dist: 1, fov: 24 },
  docking: { az: 292, el: 9, dist: 1, fov: 34 },
  dockcam: { az: 0, el: 0, dist: 1, fov: 42 },
};

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const shortest = (d: number) => ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** Rows of the LVLH axes used as camera frame: a = along-track, b = orbit normal, up = radial. */
const LVLH_TO_FRAME = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)),
);
const NOSE = new THREE.Vector3(3.32, 0.0, 0.0);
/** Camera axes in the chaser body: looks along +x, picture up is -y, which is radially outward when docked behind. */
const NOSE_Q = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0), new THREE.Vector3(-1, 0, 0)),
);

/**
 * Updates the shared frame state and the camera before anything else runs.
 * The camera is spherical around a focus, in a frame that turns with the orbit (or inertial for the Earth view).
 * All positions are relative to the target in float64.
 */
export function CameraRig({ element }: { element: React.RefObject<HTMLElement | null> }) {
  const setThree = useThree((s) => s.set);
  const aimed = useRef(0);
  const rig = useRef<{ now: Rig; goal: Rig; mode: CameraMode; nonce: number; k: number; from: { focus: Float64Array; q: THREE.Quaternion; dist: number; fov: number; nose: number; pan: THREE.Vector3 } }>({
    now: { az: 222 * DEG, el: 11 * DEG, zoom: 0, pan: [0, 0, 0] },
    goal: { az: 222 * DEG, el: 11 * DEG, zoom: 0, pan: [0, 0, 0] },
    mode: "both",
    nonce: -1,
    k: 1,
    from: { focus: new Float64Array(3), q: new THREE.Quaternion(), dist: 100, fov: 38, nose: 0, pan: new THREE.Vector3() },
  });
  const cur = useRef({ focus: new Float64Array(3), q: new THREE.Quaternion(), dist: 100, fov: 38, nose: 0 });
  const tmp = useRef({
    q: new THREE.Quaternion(), v: new THREE.Vector3(), dir: new THREE.Vector3(), up: new THREE.Vector3(),
    m: new THREE.Matrix4(), nq: new THREE.Quaternion(), np: new THREE.Vector3(), zero: new THREE.Vector3(), focus: new Float64Array(3),
  });

  useEffect(() => {
    setThree({ camera: view.camera });
  }, [setThree]);

  useEffect(() => {
    const el = element.current;
    if (!el) return;
    const g = rig.current.goal;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const pan = (dx: number, dy: number) => {
      const s = (2 * Math.tan((view.camera.fov * DEG) / 2) * view.distance) / view.height;
      const right = tmp.current.v.set(1, 0, 0).applyQuaternion(view.camera.quaternion).multiplyScalar(-dx * s).clone();
      right.add(tmp.current.v.set(0, 1, 0).applyQuaternion(view.camera.quaternion).multiplyScalar(dy * s));
      right.applyQuaternion(tmp.current.q.copy(cur.current.q).invert());
      const lim = Math.max(2000, view.distance * 4);
      g.pan = [g.pan[0] + right.x, g.pan[1] + right.y, g.pan[2] + right.z].map((v) => Math.max(-lim, Math.min(lim, v))) as Rig["pan"];
    };
    const zoom = (d: number) => {
      const m = rig.current.mode;
      const fitted = m === "both" || m === "relative" || m === "plane" || m === "top" || m === "docking";
      g.zoom = fitted ? Math.max(-4.5, Math.min(12, g.zoom + d)) : Math.max(Math.log(m === "earth" ? 7e6 : MIN), Math.min(Math.log(MAX), g.zoom + d));
      view.invalidate();
    };
    const down = (e: PointerEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("[data-ui]")) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!el.hasPointerCapture(e.pointerId) && Math.hypot(dx, dy) > 3) el.setPointerCapture(e.pointerId);
      p.x = e.clientX;
      p.y = e.clientY;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) zoom(Math.log(pinch / d));
        pinch = d;
        pan(dx / 2, dy / 2);
      } else if (e.buttons & 6 || e.shiftKey) pan(dx, dy);
      else {
        g.az -= dx * 0.0055;
        g.el = Math.max(-88 * DEG, Math.min(88 * DEG, g.el + dy * 0.0055));
      }
      view.invalidate();
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = 0;
    };
    const wheel = (e: WheelEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("[data-ui]")) return;
      e.preventDefault();
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoom(Math.max(-0.35, Math.min(0.35, px * (e.ctrlKey ? 0.01 : 0.0016))));
    };
    const key = (e: KeyboardEvent) => {
      if (e.target !== el) return;
      const s = e.shiftKey ? 15 : 5;
      const act: Record<string, () => void> = {
        ArrowLeft: () => (g.az -= s * DEG),
        ArrowRight: () => (g.az += s * DEG),
        ArrowUp: () => (g.el = Math.min(88 * DEG, g.el + s * DEG)),
        ArrowDown: () => (g.el = Math.max(-88 * DEG, g.el - s * DEG)),
        "+": () => zoom(-0.2),
        "=": () => zoom(-0.2),
        "-": () => zoom(0.2),
        "0": () => useScene.getState().resetCamera(),
      };
      if (!act[e.key]) return;
      e.preventDefault();
      act[e.key]();
      view.invalidate();
    };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("keydown", key);
    el.addEventListener("contextmenu", menu);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("keydown", key);
      el.removeEventListener("contextmenu", menu);
    };
  }, [element]);

  useFrame((_, delta) => {
    const T = tmp.current;
    const R = rig.current;
    const C = cur.current;
    const { source, mode, resetNonce } = useScene.getState();
    const s = sampleAt(source.history, source.t, view.sample);
    view.origin.set(s.target);
    view.lvlh.set(s.qLvlh[0], s.qLvlh[1], s.qLvlh[2], s.qLvlh[3]);
    const meta = source.meta;
    if (meta) {
      view.sun.set(...meta.sun_eci).normalize();
      view.theta = meta.earth_angle0 + OMEGA_EARTH * source.t;
    }
    // Frames are drawn on demand, so the first delta after a rest covers the whole rest.
    const dt = delta > 0.5 ? 0.016 : delta;

    if (resetNonce !== R.nonce) {
      const first = R.nonce === -1;
      R.nonce = resetNonce;
      const sameMode = R.mode === mode;
      R.mode = mode;
      const p = PRESET[mode];
      R.from.focus.set(C.focus);
      R.from.q.copy(C.q);
      R.from.dist = C.dist;
      R.from.fov = C.fov;
      R.from.nose = C.nose;
      // A change of view is a jump for people who asked for less motion.
      R.k = first || calm.matches ? 1 : 0;
      R.goal.az = R.now.az + shortest(p.az * DEG - R.now.az);
      R.goal.el = p.el * DEG;
      R.goal.zoom = Math.log(p.dist);
      R.goal.pan = [0, 0, 0];
      if (first || !sameMode) R.now.pan = [0, 0, 0];
      if (first || !sameMode) R.now.zoom = R.goal.zoom;
      if (first) Object.assign(R.now, R.goal);
    }

    const aim = useScene.getState().aim;
    if (aim && aim.n !== aimed.current && s.valid) {
      aimed.current = aim.n;
      const c = partCentre(aim.craft, aim.part);
      if (c) {
        // The direction of the part from the vehicle's long axis, in the frame of the camera angles.
        const off = Math.hypot(c.y, c.z);
        const along = c.x;
        if (off < 0.5) c.set(Math.sign(along || 1) * 1.25, 0, 0);
        else c.set((Math.sign(along) * Math.min(Math.abs(along), off * 1.2)) / off, c.y / off, c.z / off);
        const q = aim.craft === "target" ? s.qTarget : s.qChaser;
        c.applyQuaternion(T.nq.set(q[0], q[1], q[2], q[3]));
        c.applyQuaternion(T.nq.copy(view.lvlh).multiply(LVLH_TO_FRAME).invert());
        // Never straight down an axis: from there a part has no shape.
        const az = off < 0.5 ? Math.atan2(c.y, c.x) + 52 * DEG : Math.atan2(c.y, c.x) + 14 * DEG;
        const el = Math.max(-42 * DEG, Math.min(48 * DEG, Math.asin(Math.max(-1, Math.min(1, c.z / c.length()))) + 10 * DEG));
        R.goal.az = R.now.az + shortest(az - R.now.az);
        R.goal.el = el;
        R.goal.pan = [0, 0, 0];
      }
    }

    // Damped approach to the values set by the user.
    const f = 1 - Math.exp(-dt * 13);
    const n = R.now;
    const g = R.goal;
    n.az += (g.az - n.az) * f;
    n.el += (g.el - n.el) * f;
    n.zoom += (g.zoom - n.zoom) * f;
    for (let i = 0; i < 3; i++) n.pan[i] += (g.pan[i] - n.pan[i]) * f;
    R.k = Math.min(1, R.k + dt / 0.95);
    const k = ease(R.k);

    // Where this mode wants to look.
    const F = T.focus;
    const sep = Math.hypot(s.rel[0], s.rel[1], s.rel[2]);
    const p = PRESET[mode];
    let dist = Math.exp(n.zoom);
    F.fill(0);
    if (mode === "earth") F.set([-s.target[0], -s.target[1], -s.target[2]]);
    else if (s.hasChaser) {
      if (mode === "chaser") F.set(s.rel);
      else if (mode === "both") {
        for (let i = 0; i < 3; i++) F[i] = s.rel[i] * 0.5;
        dist *= Math.max(27, sep * 1.25 + 14);
      } else if (mode === "docking") {
        // Between the two ports.
        const w = Math.min(1, 20 / Math.max(sep, 1));
        for (let i = 0; i < 3; i++) F[i] = s.rel[i] * (0.5 + 0.12 * w);
        dist *= Math.max(21, sep * 1.6 + 3);
      } else if (mode === "relative" || mode === "plane" || mode === "top") {
        const e = extent();
        T.v.set(e.c[0], e.c[1], e.c[2]).applyQuaternion(view.lvlh);
        F.set([T.v.x, T.v.y, T.v.z]);
        dist *= Math.max(30, e.r / Math.tan((p.fov * DEG) / 2) / Math.min(1, view.width / view.height)) * 1.12;
      }
    } else if (mode === "both" || mode === "docking" || mode === "relative" || mode === "plane" || mode === "top") dist *= 44;
    dist = Math.min(MAX, Math.max(MIN, dist));

    if (mode === "earth") T.q.identity();
    else T.q.copy(view.lvlh).multiply(LVLH_TO_FRAME);
    T.v.set(n.pan[0], n.pan[1], n.pan[2]).applyQuaternion(T.q);
    F[0] += T.v.x;
    F[1] += T.v.y;
    F[2] += T.v.z;

    // Blend from the previous mode. Distances blend in the logarithm because they span six orders of magnitude.
    const nose = mode === "dockcam" && s.hasChaser ? 1 : 0;
    if (k < 1) {
      C.dist = Math.exp(Math.log(R.from.dist) * (1 - k) + Math.log(dist) * k);
      // Move the focus early when zooming out and late when zooming in, so the subject stays on screen.
      const w = dist > R.from.dist * 50 ? k ** 0.5 : dist < R.from.dist / 50 ? k ** 0.35 : k;
      for (let i = 0; i < 3; i++) C.focus[i] = R.from.focus[i] * (1 - w) + F[i] * w;
      C.q.copy(R.from.q).slerp(T.q, k);
      C.fov = R.from.fov * (1 - k) + p.fov * k;
      C.nose = R.from.nose * (1 - k) + nose * k;
    } else {
      C.dist = dist;
      C.focus.set(F);
      C.q.copy(T.q);
      C.fov = p.fov;
      C.nose = nose;
    }

    T.dir.set(Math.cos(n.el) * Math.cos(n.az), Math.cos(n.el) * Math.sin(n.az), Math.sin(n.el)).applyQuaternion(C.q);
    T.up.set(0, 0, 1).applyQuaternion(C.q);
    T.m.lookAt(T.dir, T.zero, T.up);
    const cam = view.camera;
    cam.quaternion.setFromRotationMatrix(T.m);
    for (let i = 0; i < 3; i++) view.cam[i] = C.focus[i] + T.dir.getComponent(i) * C.dist;
    view.distance = C.dist;

    if (C.nose > 0) {
      T.q.set(s.qChaser[0], s.qChaser[1], s.qChaser[2], s.qChaser[3]);
      T.np.copy(NOSE).applyQuaternion(T.q);
      T.nq.copy(T.q).multiply(NOSE_Q);
      for (let i = 0; i < 3; i++) view.cam[i] = view.cam[i] * (1 - C.nose) + (s.rel[i] + T.np.getComponent(i)) * C.nose;
      cam.quaternion.slerp(T.nq, C.nose);
      if (C.nose === 1) view.distance = Math.max(1, sep - 8);
    }

    // Never inside the Earth.
    const e = [0, 1, 2].map((i) => view.origin[i] + view.cam[i]);
    const er = Math.hypot(e[0], e[1], e[2]);
    const floor = 6_378_137 + 120_000;
    if (s.valid && er < floor) for (let i = 0; i < 3; i++) view.cam[i] = (e[i] / er) * floor - view.origin[i];

    cam.position.set(view.cam[0], view.cam[1], view.cam[2]);
    cam.fov = C.fov;
    cam.aspect = view.width / view.height;
    cam.near = Math.max(0.04, Math.min(view.distance * 0.02, 2000));
    cam.far = Math.max(4e5, view.distance * 12);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const moving =
      R.k < 1 || Math.abs(g.az - n.az) + Math.abs(g.el - n.el) + Math.abs(g.zoom - n.zoom) > 2e-4 ||
      Math.hypot(g.pan[0] - n.pan[0], g.pan[1] - n.pan[1], g.pan[2] - n.pan[2]) > view.distance * 1e-5;
    if (moving) view.invalidate();
  }, -10);

  return null;
}

const ext = { version: -1, epoch: -1, src: null as unknown, c: [0, 0, 0], r: 100 };
/** Bounding sphere of the flown relative path and the planned hold point, LVLH. */
function extent() {
  const { source } = useScene.getState();
  const h = source.history;
  if (ext.src === h && ext.version === h.version) return ext;
  const lo = [0, 0, 0];
  const hi = [0, 0, 0];
  const cols = [h.col("x"), h.col("y"), h.col("z")];
  const step = Math.max(1, Math.floor(h.rows / 400));
  for (let i = 0; i < h.rows; i += step)
    for (let k = 0; k < 3; k++) {
      const v = cols[k][i];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
  ext.src = h;
  ext.version = h.version;
  ext.c = lo.map((v, k) => (v + hi[k]) / 2);
  ext.r = Math.max(15, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
  return ext;
}
