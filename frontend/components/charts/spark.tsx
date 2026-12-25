"use client";
import { useMemo } from "react";
import { cx } from "../ui/basic";

/** A small line without axes, for the course of a value at a glance. The full chart is one click away. */
export function Spark({ y, log = false, limit, color = "#248bff", className }: { y: Float64Array; log?: boolean; limit?: number; color?: string; className?: string }) {
  const { path, line } = useMemo(() => {
    const n = 160;
    const step = Math.max(1, y.length / n);
    const pts: [number, number][] = [];
    // Keep the largest value of every step, so that short peaks stay visible.
    for (let k = 0; k * step < y.length; k++) {
      let v = NaN;
      for (let i = Math.floor(k * step); i < Math.min(y.length, Math.floor((k + 1) * step)); i++) if (Number.isFinite(y[i]) && !(y[i] <= v)) v = y[i];
      pts.push([k, log ? Math.log10(Math.max(v, 1e-6)) : v]);
    }
    const vs = pts.map((p) => p[1]).filter(Number.isFinite);
    if (!vs.length) return { path: "", line: null };
    const lo = Math.min(...vs, log ? Infinity : 0);
    const hi = Math.max(...vs, limit ?? -Infinity);
    const Y = (v: number) => 38 - ((v - lo) / (hi - lo || 1)) * 36;
    const X = (k: number) => (k / Math.max(1, pts.length - 1)) * 200;
    let d = "";
    let pen = false;
    for (const [k, v] of pts) {
      if (!Number.isFinite(v)) pen = false;
      else {
        d += `${pen ? "L" : "M"}${X(k).toFixed(1)} ${Y(v).toFixed(1)}`;
        pen = true;
      }
    }
    return { path: d, line: limit === undefined ? null : Y(limit) };
  }, [y, log, limit]);
  if (!path) return null;
  return (
    <svg viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden className={cx("h-10 w-full overflow-visible", className)}>
      {line !== null && <line x1="0" x2="200" y1={line} y2={line} stroke="#ffb84a" strokeWidth="1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
      <path d={path} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
