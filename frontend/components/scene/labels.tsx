"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { distance as fmtDistance } from "@/lib/format";
import { useScene } from "@/lib/scene-store";
import { useSettings } from "@/lib/settings";
import { behindEarth, view } from "./view";

type Update = () => void;
/** Filled by the label layer, called at the end of every drawn frame. */
export const overlay: { update: Update | null } = { update: null };

const V = new THREE.Vector3();
const M = new THREE.Matrix4();
const W = new Float64Array(3);

interface Screen {
  x: number;
  y: number;
  ok: boolean;
  /** Pixels per metre at that depth. */
  scale: number;
}
const project = (p: ArrayLike<number>): Screen => {
  V.set(p[0], p[1], p[2]).applyMatrix4(M.copy(view.camera.matrixWorldInverse));
  const depth = -V.z;
  V.applyMatrix4(view.camera.projectionMatrix);
  return {
    x: (V.x * 0.5 + 0.5) * view.width,
    y: (0.5 - V.y * 0.5) * view.height,
    ok: depth > 0 && Math.abs(V.x) < 1.05 && Math.abs(V.y) < 1.05,
    scale: view.height / (2 * depth * Math.tan((view.camera.fov * Math.PI) / 360)),
  };
};
const fromLvlh = (p: ArrayLike<number>) => {
  V.set(p[0], p[1], p[2]).applyQuaternion(view.lvlh);
  W[0] = V.x;
  W[1] = V.y;
  W[2] = V.z;
  return W;
};

const put = (el: HTMLElement | null, show: boolean, x = 0, y = 0) => {
  if (!el) return;
  el.style.visibility = show ? "visible" : "hidden";
  if (show) el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
};
const text = (el: HTMLElement | null, s: string) => {
  if (el && el.textContent !== s) el.textContent = s;
};

/** Names, markers and the scale bar. Plain DOM over the canvas, moved after each frame without React. */
export function Labels() {
  const el = useRef<Record<string, HTMLElement | null>>({});
  const ref = (k: string) => (n: HTMLElement | null) => {
    el.current[k] = n;
  };

  useEffect(() => {
    const E = el.current;
    overlay.update = () => {
      const { layers, mode, source, selection } = useScene.getState();
      const s = view.sample;
      const on = layers.labels && s.valid && mode !== "dockcam";
      const unit = useSettings.getState().distanceUnit;

      const pair = source.targetName === "Target";
      text(E.tn, pair ? "Meridian" : source.targetName);
      text(E.tk, pair ? "target" : "");
      const T = project([0, 0, 0]);
      const C = s.hasChaser ? project(s.rel) : null;
      const tr = 9 * T.scale; // apparent radius of the model, px
      const tHidden = behindEarth([0, 0, 0]);
      const small = tr < 11;
      put(E.tm, s.valid && T.ok && small && !tHidden && mode !== "dockcam", T.x, T.y);
      const apart = C ? Math.hypot(C.x - T.x, C.y - T.y) : 1e9;
      const left = C ? C.x > T.x : false;
      const ty = T.y - Math.min(Math.max(12, tr * 0.62), 150);
      const tLeft = left || (!C && T.x > view.width - 80);
      put(E.t, on && T.ok && !tHidden, T.x + (small ? (tLeft ? -10 : 10) : 0), small ? T.y + 17 : ty);
      if (E.t) E.t.dataset.side = small ? (tLeft ? "left" : "right") : "top";
      if (C) {
        const cr = 4.6 * C.scale;
        const cs = cr < 11;
        const hid = behindEarth(s.rel);
        put(E.cm, C.ok && cs && !hid && mode !== "dockcam" && !(apart < 5 && mode === "earth"), C.x, C.y);
        // The label points away from the target unless that would run off the edge.
        const onRight = (left && C.x < view.width - 150) || C.x < 150;
        put(E.c, on && C.ok && !hid && !(small && apart < 14), C.x + (cs ? (onRight ? 10 : -10) : 0), cs ? C.y : C.y - Math.min(Math.max(12, cr * 0.75), 130));
        if (E.c) E.c.dataset.side = cs ? (onRight ? "right" : "left") : "top";
        const [v, u] = fmtDistance(source.history.at("range", s.index), unit);
        // The figure stands on the distance line when there is room for it, otherwise next to the name.
        const line = layers.distance && T.ok && C.ok && apart > 260 && !tHidden && !hid && view.distance < 3e5;
        put(E.d, on && line, (C.x + T.x) / 2, (C.y + T.y) / 2);
        text(E.d1, `${v} ${u}`);
        text(E.cr, line ? "" : `${v} ${u}`);
      } else {
        put(E.cm, false);
        put(E.c, false);
        put(E.d, false);
      }

      const meta = source.meta;
      const cfg = source.config;
      const docks = cfg?.objective === "dock" || cfg?.objective === "rendezvous";
      const mark = (k: string, p: ArrayLike<number> | undefined, show: boolean, label: string) => {
        if (!p || !show) return put(E[k], false);
        const q = project(fromLvlh(p));
        const gap = Math.min(Math.hypot(q.x - T.x, q.y - T.y), C ? Math.hypot(q.x - C.x, q.y - C.y) : 1e9);
        put(E[k], on && q.ok && gap > 46, q.x, q.y + 8);
        text(E[k], label);
      };
      const far = view.distance < 3e5 && layers.reference && s.hasChaser;
      mark("hold", meta?.hold_point, far && docks, `Hold, ${cfg?.guidance.hold_distance_m ?? 0} m`);
      mark("align", meta?.alignment_point, far && cfg?.objective === "dock", `Alignment, ${cfg?.guidance.alignment_distance_m ?? 0} m`);

      const px = 1 / T.scale;
      const tri = Math.min(((2 * Math.tan((view.camera.fov * Math.PI) / 360) * view.distance) / view.height) * 78, 400) * 1.13;
      (["R", "V", "H"] as const).forEach((k, i) => {
        const q = project(fromLvlh([i === 0 ? tri : 0, i === 1 ? tri : 0, i === 2 ? tri : 0]));
        const flat = Math.hypot(q.x - T.x, q.y - T.y) < 24;
        put(E[k], on && layers.axes && s.hasChaser && view.distance < 3e5 && q.ok && !flat, q.x, q.y);
      });

      // Scale bar at the depth of the focus.
      const mpp = (2 * Math.tan((view.camera.fov * Math.PI) / 360) * view.distance) / view.height;
      const raw = mpp * 110;
      const p10 = 10 ** Math.floor(Math.log10(raw));
      const step = p10 * (raw / p10 >= 5 ? 5 : raw / p10 >= 2 ? 2 : 1);
      if (E.bar) E.bar.style.width = `${(step / mpp).toFixed(1)}px`;
      text(E.barText, step >= 1000 ? `${step / 1000} km` : `${step} m`);
      put(E.scale, s.valid && mode !== "dockcam", 0, 0);
      void px;
      void selection;
    };
    view.invalidate();
    return () => {
      overlay.update = null;
    };
  }, []);

  const tag =
    "absolute top-0 left-0 will-change-transform [&>span]:absolute [&>span]:whitespace-nowrap [&[data-side=right]>span]:left-0 [&[data-side=right]>span]:-translate-y-1/2 [&[data-side=left]>span]:right-0 [&[data-side=left]>span]:-translate-y-1/2 [&[data-side=top]>span]:bottom-0 [&[data-side=top]>span]:-translate-x-1/2";
  const chip = "rounded-[2px] bg-bg/60 px-1.5 py-0.5 text-sm";
  const hidden = { visibility: "hidden" as const };
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden text-sm select-none" aria-hidden>
      <div ref={ref("tm")} style={hidden} className="absolute top-0 left-0">
        <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 border-[1.5px] border-target" />
      </div>
      <div ref={ref("cm")} style={hidden} className="absolute top-0 left-0">
        <span className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border-[1.5px] border-chaser" />
      </div>
      <div ref={ref("t")} style={hidden} className={tag} data-side="top">
        <span className={`${chip} text-ink`}>
          <span ref={ref("tn")} /> <span className="text-ink-3" ref={ref("tk")} />
        </span>
      </div>
      <div ref={ref("c")} style={hidden} className={tag} data-side="top">
        <span className={`${chip} text-ink`}>
          Tern <span className="text-ink-3">chaser</span> <span className="num ml-1 text-ink-2 empty:hidden" ref={ref("cr")} />
        </span>
      </div>
      <div ref={ref("d")} style={hidden} className="absolute top-0 left-0">
        <span className="num absolute -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-bg/75 px-1.5 py-0.5 text-sm whitespace-nowrap text-ink" ref={ref("d1")} />
      </div>
      {["hold", "align"].map((k) => (
        <div key={k} ref={ref(k)} style={hidden} className="absolute top-0 left-0 -ml-14 w-28 text-center text-xs text-ink-2 [text-shadow:0_0_3px_#050914,0_0_3px_#050914]" />
      ))}
      {[["R", "text-axis-r"], ["V", "text-axis-v"], ["H", "text-axis-h"]].map(([k, c]) => (
        <div key={k} ref={ref(k)} style={hidden} className="absolute top-0 left-0">
          <span className={`num absolute -translate-x-1/2 -translate-y-1/2 ${c}`}>{k}</span>
        </div>
      ))}
      <div className="absolute bottom-2 left-2 rounded-[2px] bg-bg/70 px-1.5 pt-0.5 pb-1.5" ref={ref("scale")}>
        <div ref={ref("barText")} className="num mb-0.5 text-xs text-ink-2" />
        <div ref={ref("bar")} className="h-1 border-x border-b border-ink-2" />
      </div>
    </div>
  );
}
