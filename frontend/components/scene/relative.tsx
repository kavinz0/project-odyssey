"use client";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { cwPosition } from "@/lib/astro/orbit";
import { PHASE } from "@/lib/columns";
import { useMission } from "@/lib/mission";
import { mission } from "@/lib/mission";
import { useScene } from "@/lib/scene-store";
import type { TransferPlan } from "@/lib/types";
import { ScreenLine, setPoints } from "./lines";
import { view } from "./view";

const COLORS = { r: "#c9803a", v: "#3e8fe0", h: "#b7689c" };
const HISTORY = 4000;
const PRED = 160;

const circle = (r: number, n: number, f: (c: number, s: number) => number[]) =>
  Array.from({ length: n + 1 }, (_, i) => f(r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)));

/** Everything drawn in the target's LVLH frame or its body frame, in metres. */
class RelativeScene {
  lvlh = new THREE.Group();
  body = new THREE.Group();
  lines: ScreenLine[] = [];
  history = this.line(this.lvlh, HISTORY, { color: "#248bff", width: 2 });
  tail = this.line(this.lvlh, 2, { color: "#248bff", width: 2 });
  prediction = this.line(this.lvlh, PRED + 1, { color: "#36d8f2", width: 1.5, opacity: 0.9, dash: [1, 2] });
  plan = this.line(this.lvlh, 260, { color: "#c3cedd", width: 1.25, opacity: 0.75, dash: [1, 2] });
  between = this.line(this.lvlh, 2, { color: "#aab8cb", width: 1, opacity: 0.55, dash: [1, 2] });
  axes = (["r", "v", "h"] as const).map((k) => this.line(this.lvlh, 5, { color: COLORS[k], width: 1.75 }));
  velocity = this.line(this.lvlh, 5, { color: "#7ab8ff", width: 2 });
  thrust = this.line(this.lvlh, 5, { color: "#f3f6fc", width: 2 });
  estimate = [0, 1, 2].map(() => this.line(this.lvlh, 2, { color: "#36d8f2", width: 1.5 }));
  sphere = [0, 1, 2].map(() => this.line(this.lvlh, 97, { color: "#ffb84a", width: 1, opacity: 0.35 }));
  holds = [0, 1].map(() => this.line(this.lvlh, 33, { color: "#c3cedd", width: 1.25, opacity: 0.8 }));
  corridor = [...Array(9)].map(() => this.line(this.body, 49, { color: "#ffb84a", width: 1, opacity: 0.4 }));
  cone: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  ellipsoid: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  rings = [0, 1, 2].map(() => this.line(this.lvlh, 49, { color: "#9a87ff", width: 1.25, opacity: 0.85 }));
  grid: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  gridStep = 0;
  private built = { history: null as unknown, version: -1, stride: 1, count: 0, plan: undefined as unknown, config: null as unknown };

  constructor() {
    this.cone = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: "#ffb84a", transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.body.add(this.cone);
    this.ellipsoid = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 20),
      new THREE.MeshBasicMaterial({ color: "#9a87ff", transparent: true, opacity: 0.16, depthWrite: false }),
    );
    this.ellipsoid.matrixAutoUpdate = false;
    this.ellipsoid.frustumCulled = false;
    this.lvlh.add(this.ellipsoid);
    const g: number[] = [];
    const n = 20;
    for (let i = -n; i <= n; i++) g.push(-n, i, 0, n, i, 0, i, -n, 0, i, n, 0);
    this.grid = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(g, 3)),
      new THREE.LineBasicMaterial({ color: "#8093ac", transparent: true, opacity: 0.13, depthWrite: false }),
    );
    this.grid.frustumCulled = false;
    this.lvlh.add(this.grid);
  }

  private line(parent: THREE.Group, n: number, o: ConstructorParameters<typeof ScreenLine>[1]) {
    const l = new ScreenLine(n, o);
    parent.add(l);
    this.lines.push(l);
    return l;
  }

  private arrow(l: ScreenLine, from: ArrayLike<number>, dir: number[], len: number, head: number) {
    const m = Math.hypot(...dir) || 1;
    const u = dir.map((c) => c / m);
    // Any vector perpendicular to u carries the head.
    const a = Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const s = [u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]];
    const sl = Math.hypot(...s);
    const tip = u.map((c, i) => from[i] + c * len);
    const wing = (k: number) => tip.map((c, i) => c - u[i] * head + (k * head * 0.4 * s[i]) / sl);
    setPoints(l, [from, tip, wing(1), tip, wing(-1)]);
  }

  private static(cfg: NonNullable<ReturnType<typeof useScene.getState>["source"]["config"]>, hold: number[], align: number[]) {
    const r = cfg.guidance.keep_out_radius_m;
    setPoints(this.sphere[0], circle(r, 96, (c, s) => [c, s, 0]));
    setPoints(this.sphere[1], circle(r, 96, (c, s) => [c, 0, s]));
    setPoints(this.sphere[2], circle(r, 96, (c, s) => [0, c, s]));
    // Rings across the approach axis at the two hold points.
    const u = Math.abs(hold[0]) > Math.abs(hold[1]) ? 0 : 1;
    [hold, align].forEach((p, i) => {
      const rad = i ? 1.1 : 4;
      setPoints(this.holds[i], circle(rad, 32, (c, s) => (u ? [p[0] + c, p[1], p[2] + s] : [p[0], p[1] + c, p[2] + s])));
    });
    // Corridor in target body axes: radius grows linearly with the distance from the port plane.
    const x0 = cfg.target.port_offset_m;
    const L = cfg.guidance.hold_distance_m;
    const k = Math.tan((cfg.constraints.corridor_half_angle_deg * Math.PI) / 180);
    const rad = (d: number) => cfg.constraints.corridor_radius_m + k * d;
    const stations = [0, 5, cfg.guidance.alignment_distance_m, L / 2, L];
    stations.forEach((d, i) => setPoints(this.corridor[i], circle(rad(d), 48, (c, s) => [x0 + d, c, s])));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4 + 0.125) * 2 * Math.PI;
      const at = (d: number) => [x0 + d, rad(d) * Math.cos(a), rad(d) * Math.sin(a)];
      setPoints(this.corridor[5 + i], [at(0), at(5), at(20), at(L / 3), at(L)]);
    }
    this.cone.geometry.dispose();
    this.cone.geometry = new THREE.CylinderGeometry(rad(L), rad(0), L, 48, 1, true).rotateZ(-Math.PI / 2).translate(x0 + L / 2, 0, 0);
  }

  /** Planned path: the transfer arc chosen by the planner, then the approach axis down to contact. */
  private planned(plan: TransferPlan | null, cfg: NonNullable<ReturnType<typeof useScene.getState>["source"]["config"]>, n: number, hold: number[], axis: number[], start: number[]) {
    const pts: number[][] = [];
    if (cfg.objective === "dock" || cfg.objective === "rendezvous") {
      if (plan) for (let i = 0; i <= 200; i++) pts.push([...cwPosition(n, plan.departure, (plan.transfer_time * i) / 200, [0, 0, 0])]);
      else if (cfg.guidance.rendezvous_mode === "straight_line") pts.push(start, hold);
      if (cfg.objective === "dock" && pts.length) {
        const d = cfg.target.port_offset_m + cfg.chaser.port_offset_m;
        pts.push(axis.map((c) => c * d));
      }
    }
    setPoints(this.plan, pts);
  }

  update() {
    const { source: pb, layers, mode } = useScene.getState();
    const s = view.sample;
    const h = pb.history;
    const cfg = pb.config;
    const meta = pb.meta;
    const { hold_point: hold, alignment_point: align, approach_axis: axis } = meta ?? {};
    const on = s.valid && s.hasChaser && view.distance < 3e5;
    this.lvlh.visible = this.body.visible = on && !!cfg && !!hold && !!align && !!axis;
    if (!on || !cfg || !meta || !hold || !align || !axis) return;
    this.lvlh.quaternion.copy(view.lvlh);
    this.body.quaternion.set(s.qTarget[0], s.qTarget[1], s.qTarget[2], s.qTarget[3]);
    const cam = mode === "dockcam";
    const guided = cfg.objective !== "free_drift";
    const docks = cfg.objective === "dock";
    const px = (2 * Math.tan((view.camera.fov * Math.PI) / 360) * view.distance) / view.height; // metres per pixel
    const B = this.built;

    if (B.config !== cfg) {
      B.config = cfg;
      B.plan = undefined;
      this.static(cfg, hold, align);
    }
    const plan = pb === mission ? (useMission.getState().status?.plan ?? null) : null;
    if (B.plan !== plan) {
      B.plan = plan;
      this.planned(plan, cfg, meta.mean_motion, hold, axis, [h.at("x", 0), h.at("y", 0), h.at("z", 0)]);
    }

    // Flown path. The buffer is rebuilt when data arrives; between that only the drawn length changes.
    if (B.history !== h || B.version !== h.version) {
      B.history = h;
      B.version = h.version;
      B.stride = Math.max(1, Math.ceil(h.rows / (HISTORY - 2)));
      const [x, y, z] = [h.col("x"), h.col("y"), h.col("z")];
      let n = 0;
      for (let i = 0; i < h.rows; i += B.stride) this.history.set(n++, x[i], y[i], z[i]);
      this.history.commit(n);
      B.count = n;
    }
    this.history.visible = this.tail.visible = layers.history && !cam;
    const drawn = Math.min(B.count, Math.floor(s.index / B.stride) + 1);
    this.history.geometry.instanceCount = Math.max(0, drawn - 1);
    const q = (drawn - 1) * 5;
    setPoints(this.tail, [this.history.data.subarray(q, q + 3), s.lvlh]);

    // Free drift from the current estimate, or from the true state when nothing is estimated.
    const phase = h.at("phase", s.index);
    const live = phase !== PHASE.completed && phase !== PHASE.failed;
    this.prediction.visible = layers.predicted && live && !cam;
    if (this.prediction.visible) {
      const useEst = guided && Number.isFinite(s.est[0]);
      const p = useEst ? s.est : s.lvlh;
      const v = useEst ? s.estV : s.lvlhV;
      const st = [p[0], p[1], p[2], v[0], v[1], v[2]];
      const range = Math.hypot(p[0], p[1], p[2]);
      const speed = Math.hypot(v[0], v[1], v[2]);
      const T = guided ? Math.min(meta.period / 2, Math.max(60, (1.2 * range) / Math.max(speed, 0.02))) : meta.period;
      const o = [0, 0, 0];
      let last = [p[0], p[1], p[2]];
      let len = 0;
      for (let i = 0; i <= PRED; i++) {
        cwPosition(meta.mean_motion, st, (T * i) / PRED, o);
        len += Math.hypot(o[0] - last[0], o[1] - last[1], o[2] - last[2]);
        this.prediction.set(i, o[0], o[1], o[2], 1 - 0.65 * (i / PRED), len);
        last = [o[0], o[1], o[2]];
      }
      this.prediction.commit(PRED + 1);
      this.prediction.setDash(px * 5, px * 9);
    }
    this.plan.visible = layers.reference && guided && !cam;
    this.plan.setDash(px * 9, px * 14);

    this.between.visible = layers.distance && !cam;
    if (this.between.visible) {
      setPoints(this.between, [[0, 0, 0], s.lvlh]);
      this.between.setDash(px * 3, px * 8);
    }

    const tri = Math.min(px * 78, 400);
    this.axes.forEach((l, i) => {
      l.visible = layers.axes && !cam;
      if (l.visible) this.arrow(l, [0, 0, 0], [0, 0, 0].map((_, k) => (k === i ? 1 : 0)), tri, px * 9);
    });

    const V = Math.hypot(s.lvlhV[0], s.lvlhV[1], s.lvlhV[2]);
    const A = Math.hypot(s.acc[0], s.acc[1], s.acc[2]);
    this.velocity.visible = layers.vectors && V > 1e-4 && !cam;
    if (this.velocity.visible) this.arrow(this.velocity, s.lvlh, [...s.lvlhV], px * (24 + 70 * Math.min(1, Math.sqrt(V))), px * 9);
    const max = cfg.chaser.max_thrust_n / cfg.chaser.mass_kg;
    this.thrust.visible = layers.vectors && A > max * 0.004 && !cam;
    if (this.thrust.visible) this.arrow(this.thrust, s.lvlh, [...s.acc], px * (12 + 70 * Math.min(1, A / max)), px * 9);

    // Estimate and its 3-sigma ellipsoid.
    const est = layers.uncertainty && guided && Number.isFinite(s.est[0]) && !cam;
    this.estimate.forEach((l, k) => {
      l.visible = est;
      if (!est) return;
      const d = px * 5;
      setPoints(l, [-1, 1].map((sg) => [0, 1, 2].map((i) => s.est[i] + (i === k ? sg * d : 0))));
    });
    this.ellipsoid.visible = est;
    this.rings.forEach((r) => (r.visible = est));
    if (est) {
      const i = s.index;
      const [sx, sy, sz] = [h.at("sx", i), h.at("sy", i), h.at("sz", i)];
      const [xy, xz, yz] = [h.at("pxy", i), h.at("pxz", i), h.at("pyz", i)];
      // Lower Cholesky factor maps the unit sphere onto the 1-sigma ellipsoid.
      const a = Math.max(sx, 1e-6);
      const b = xy / a;
      const c = xz / a;
      const d = Math.sqrt(Math.max(1e-12, sy * sy - b * b));
      const e = (yz - b * c) / d;
      const f = Math.sqrt(Math.max(1e-12, sz * sz - c * c - e * e));
      const m = this.ellipsoid.matrix;
      m.set(3 * a, 0, 0, s.est[0], 3 * b, 3 * d, 0, s.est[1], 3 * c, 3 * e, 3 * f, s.est[2], 0, 0, 0, 1);
      this.ellipsoid.matrixWorldNeedsUpdate = true;
      const t = new THREE.Vector3();
      const map = (x: number, y: number, z: number) => t.set(x, y, z).applyMatrix4(m).toArray();
      setPoints(this.rings[0], circle(1, 48, (u, w) => map(u, w, 0)));
      setPoints(this.rings[1], circle(1, 48, (u, w) => map(u, 0, w)));
      setPoints(this.rings[2], circle(1, 48, (u, w) => map(0, u, w)));
    }

    const usage = h.at("c_corridor", s.index);
    const tone = usage > 1 ? "#e5545b" : "#ffb84a";
    this.corridor.forEach((l) => {
      l.visible = layers.corridor && docks;
      l.setColor(tone);
      l.opacity = usage > 1 ? 0.9 : 0.4;
    });
    this.cone.visible = layers.corridor && docks && !cam;
    this.cone.material.color.set(tone);
    this.sphere.forEach((l) => (l.visible = layers.keepOut && guided && !cam && cfg.guidance.keep_out_radius_m > 0));
    this.holds.forEach((l) => (l.visible = layers.reference && docks && !cam));

    this.grid.visible = (layers.grid || mode === "plane") && !cam;
    if (this.grid.visible) {
      const raw = (px * view.height) / 9;
      const p10 = 10 ** Math.floor(Math.log10(raw));
      this.gridStep = p10 * (raw / p10 >= 5 ? 5 : raw / p10 >= 2 ? 2 : 1);
      this.grid.scale.setScalar(this.gridStep);
      // The grid follows the view in whole steps, so its lines stay at round coordinates.
      const f = new THREE.Vector3(view.cam[0], view.cam[1], view.cam[2])
        .add(new THREE.Vector3(0, 0, -view.distance).applyQuaternion(view.camera.quaternion))
        .applyQuaternion(view.lvlh.clone().invert());
      this.grid.position.set(Math.round(f.x / this.gridStep) * this.gridStep, Math.round(f.y / this.gridStep) * this.gridStep, 0);
    }
    for (const l of this.lines) l.resize(view.width, view.height);
  }

  dispose() {
    this.lines.forEach((l) => l.dispose());
    [this.cone, this.ellipsoid, this.grid].forEach((m) => {
      m.geometry.dispose();
      m.material.dispose();
    });
  }
}

export function Relative() {
  const o = useMemo(() => new RelativeScene(), []);
  useEffect(() => () => o.dispose(), [o]);
  useFrame(() => o.update());
  return (
    <>
      <primitive object={o.lvlh} />
      <primitive object={o.body} />
    </>
  );
}
