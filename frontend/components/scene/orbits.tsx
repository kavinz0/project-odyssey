"use client";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { orbitAround } from "@/lib/astro/orbit";
import { useScene } from "@/lib/scene-store";
import { ScreenLine } from "./lines";
import { behindEarth, view } from "./view";

const N = 320;
const P = new Float64Array(3);

class OrbitLine {
  line: ScreenLine;
  arrows: ScreenLine[];
  private pts = new Float64Array((N + 1) * 3);
  constructor(
    color: string,
    private readonly opacity: number,
  ) {
    this.line = new ScreenLine(N + 1, { color, opacity, width: 1.5, depthTest: false });
    this.arrows = [0, 1].map(() => new ScreenLine(3, { color, opacity: Math.min(1, opacity * 1.3), width: 1.5, depthTest: false }));
  }

  /** The osculating orbit through r, v, drawn relative to the camera so that it stays sharp at any distance. */
  update(r: Float64Array, v: Float64Array, offset: ArrayLike<number>, clear: number): void {
    const ok = orbitAround(r, v, N, this.pts);
    this.line.visible = ok;
    this.arrows.forEach((a) => (a.visible = ok));
    if (!ok) return;
    const c = view.cam;
    const p = this.pts;
    for (let i = 0; i <= N; i++) {
      const k = 3 * i;
      const away = Math.hypot(p[k], p[k + 1], p[k + 2]);
      for (let j = 0; j < 3; j++) P[j] = p[k + j] + offset[j];
      const a = behindEarth(P) ? 0.1 : Math.min(1, Math.max(0, (away - clear) / (clear * 6 + 1)));
      this.line.set(i, P[0] - c[0], P[1] - c[1], P[2] - c[2], a, 0);
    }
    // Close up the orbit is a line to its vanishing point with a sharp turn down to the horizon. That is correct but
    // reads as an error, so the line fades in between 60 m and 20 km of camera distance.
    const shown = Math.min(1, Math.max(0, Math.log10(view.distance / 60) / 2.5));
    this.line.opacity = this.opacity * shown;
    this.line.commit(N + 1);
    this.line.resize(view.width, view.height);
    this.arrows.forEach((a, n) => {
      const i = n ? Math.round(N * 0.83) : Math.round(N * 0.17);
      const at = (q: number, j: number) => p[3 * q + j] + offset[j] - c[j];
      const x = [at(i, 0), at(i, 1), at(i, 2)];
      const d = [at(i + 1, 0) - x[0], at(i + 1, 1) - x[1], at(i + 1, 2) - x[2]];
      const l = Math.hypot(d[0], d[1], d[2]);
      const far = Math.hypot(x[0], x[1], x[2]);
      const size = (far * 9 * 2 * Math.tan((view.camera.fov * Math.PI) / 360)) / view.height;
      const u = d.map((q) => q / l);
      const s = [u[1] * x[2] - u[2] * x[1], u[2] * x[0] - u[0] * x[2], u[0] * x[1] - u[1] * x[0]];
      const sl = Math.hypot(s[0], s[1], s[2]) || 1;
      for (let j = 0; j < 3; j++) P[j] = x[j] + c[j];
      const alpha = behindEarth(P) ? 0 : shown;
      const wing = (sg: number) => x.map((q, j) => q - u[j] * size + (sg * size * 0.55 * s[j]) / sl);
      const [w0, w1] = [wing(1), wing(-1)];
      a.set(0, w0[0], w0[1], w0[2], alpha);
      a.set(1, x[0], x[1], x[2], alpha);
      a.set(2, w1[0], w1[1], w1[2], alpha);
      a.commit(3);
      a.resize(view.width, view.height);
    });
  }

  dispose() {
    this.line.dispose();
    this.arrows.forEach((a) => a.dispose());
  }
}

const ZERO = [0, 0, 0];
const chaserR = new Float64Array(3);

export function Orbits() {
  const o = useMemo(() => {
    const target = new OrbitLine("#40c6b0", 0.85);
    const chaser = new OrbitLine("#248bff", 0.85);
    const group = new THREE.Group();
    group.add(target.line, ...target.arrows, chaser.line, ...chaser.arrows);
    return { target, chaser, group };
  }, []);
  useEffect(
    () => () => {
      o.target.dispose();
      o.chaser.dispose();
    },
    [o],
  );
  useFrame(() => {
    const s = view.sample;
    const { layers, mode } = useScene.getState();
    o.group.visible = s.valid && layers.orbits && mode !== "dockcam";
    if (!o.group.visible) return;
    // Keep the lines off the models when the camera is close.
    const clear = Math.min(60, view.distance * 0.35);
    o.target.update(s.target, s.targetV, ZERO, clear);
    if (s.hasChaser) {
      for (let i = 0; i < 3; i++) chaserR[i] = s.target[i] + s.rel[i];
      o.chaser.update(chaserR, s.chaserV, s.rel, clear);
    } else {
      o.chaser.line.visible = false;
      o.chaser.arrows.forEach((a) => (a.visible = false));
    }
  });
  return <primitive object={o.group} />;
}
