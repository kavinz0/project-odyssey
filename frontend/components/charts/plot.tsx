"use client";
import { Download, EllipsisVertical, Image as ImageIcon, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { download, met, sig, slug } from "@/lib/format";
import { useLatest } from "@/lib/hooks";
import type { Playback } from "@/lib/playback";
import { cx, Menu } from "../ui/basic";

type Nums = ArrayLike<number | null>;

export interface PlotLine {
  key: string;
  label: string;
  color: string;
  x: Nums;
  y: Nums;
  /** Simulation time of each point; lets a click move the playhead. */
  t?: ArrayLike<number>;
  /** Draw only the points before this index. */
  end?: number;
  dash?: boolean;
  width?: number;
  alpha?: number;
  arrows?: boolean;
  dots?: boolean;
}
export interface PlotMark {
  x: number;
  y: number;
  color: string;
  label?: string;
  shape?: "dot" | "ring" | "square" | "cross";
  /** Label under the mark instead of above it. */
  below?: boolean;
  size?: number;
}
export interface PlotEllipse {
  x: number;
  y: number;
  a: number;
  b: number;
  angle: number;
  color: string;
  fill?: string;
}
export interface PlotShape {
  points: [number, number][];
  color: string;
  dash?: boolean;
  fill?: string;
  closed?: boolean;
}
export interface PlotFrame {
  lines: PlotLine[];
  marks?: PlotMark[];
  ellipses?: PlotEllipse[];
  shapes?: PlotShape[];
}
type Box = [number, number, number, number]; // x0, x1, y0, y1

export interface PlotProps {
  title: string;
  unit?: string;
  x: string;
  y: string;
  /** Called for every picture, so it can depend on the playhead. */
  frame: () => PlotFrame;
  /** Redraw while this plays. */
  playback?: Playback;
  /** Same scale on both axes. */
  equal?: boolean;
  logY?: boolean;
  /** Horizontal axis shows mission time. */
  timeX?: boolean;
  zeroY?: boolean;
  minSpanY?: number;
  limits?: { value: number; label: string }[];
  /** Picture behind the data, for maps. Its corners are given in plot units. */
  image?: { src: string; box: Box; alpha: number };
  /** Fixed area instead of the extent of the data. */
  fit?: Box | (() => Box | null);
  legend?: { label: string; color: string; dash?: boolean; mark?: boolean }[];
  /** Key of the line that the pointer reads. Default: nearest of all lines. */
  read?: string;
  /** Changes whenever the data changes, to fit the view again. */
  version?: unknown;
  wheel?: boolean;
  className?: string;
  empty?: string | null;
}

const INK = "#8093ac";
const GRID = "#18263a";
const M = { l: 54, r: 12, t: 10, b: 24 };
const TIME = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 43200, 86400];

const nice = (span: number, px: number, gap: number) => {
  const raw = (span * gap) / px;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
};
const label = (v: number, step: number) => {
  if (Math.abs(v) < step * 1e-6) return "0";
  const a = Math.abs(v);
  if (a >= 1e6 || step < 1e-4) return sig(v, 2);
  const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).replace("-", "\u2212");
};

/** General x-y plot on a canvas: trajectories with equal axes, comparisons, traces from different runs. */
export function Plot(props: PlotProps) {
  const { title, unit, playback, legend, wheel = true, className, version, empty } = props;
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const area = useRef<Box | null>(null);
  const picture = useRef<HTMLImageElement | null>(null);
  const pointer = useRef<[number, number] | null>(null);
  const own = useRef(false);
  /** Time under the pointer, for a click. */
  const hit = useRef<number | null>(null);
  const [moved, setMoved] = useState(false);
  const propsRef = useLatest(props);

  const fitted = useCallback((): Box => {
    const q = propsRef.current;
    const { lines, marks = [] } = q.frame();
    const given = typeof q.fit === "function" ? q.fit() : q.fit;
    let [x0, x1, y0, y1] = given ?? [Infinity, -Infinity, Infinity, -Infinity];
    if (!given) {
      const add = (x: number | null, y: number | null) => {
        if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y) || (q.logY && y <= 0)) return;
        const v = q.logY ? Math.log10(y) : y;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (v < y0) y0 = v;
        if (v > y1) y1 = v;
      };
      for (const l of lines) for (let i = 0; i < l.x.length; i++) add(l.x[i], l.y[i]);
      for (const m of marks) add(m.x, m.y);
      if (!(x1 >= x0)) return [0, 1, q.logY ? -1 : 0, 1];
      for (const l of q.limits ?? []) {
        const v = q.logY ? Math.log10(l.value) : l.value;
        if (v > y1 && v < y1 + 3 * (y1 - y0 || 1)) y1 = v;
      }
      if (q.zeroY && !q.logY) y0 = Math.min(0, y0);
      if (q.logY) [y0, y1] = [Math.floor(y0 + 1e-9), Math.max(Math.ceil(y1 - 1e-9), Math.floor(y0) + 1)];
      else {
        const span = Math.max(y1 - y0, q.minSpanY ?? 0, 1e-9);
        const mid = (y0 + y1) / 2;
        const pad = span * 0.07;
        [y0, y1] = q.zeroY && y0 === 0 ? [0, Math.max(y1, q.minSpanY ?? 0) + pad] : [mid - span / 2 - pad, mid + span / 2 + pad];
      }
      const w = Math.max(x1 - x0, 1e-9);
      if (!q.timeX) [x0, x1] = [x0 - w * 0.05, x1 + w * 0.05];
      else if (x1 === x0) x1 = x0 + 1;
    }
    if (q.equal && box.current) {
      const W = Math.max(40, box.current.clientWidth - M.l - M.r);
      const H = Math.max(40, box.current.clientHeight - M.t - M.b);
      const k = Math.max((x1 - x0) / W, (y1 - y0) / H);
      const [cx0, cy0] = [(x0 + x1) / 2, (y0 + y1) / 2];
      return [cx0 - (k * W) / 2, cx0 + (k * W) / 2, cy0 - (k * H) / 2, cy0 + (k * H) / 2];
    }
    return [x0, x1, y0, y1];
  }, [propsRef]);

  const draw = useCallback(() => {
    const el = canvas.current;
    const c = el?.getContext("2d");
    if (!el || !c || !box.current) return;
    const q = propsRef.current;
    const r = Math.min(2, devicePixelRatio || 1);
    const W = box.current.clientWidth;
    const H = box.current.clientHeight;
    if (W < 10 || H < 10) return;
    if (el.width !== Math.round(W * r) || el.height !== Math.round(H * r)) {
      el.width = Math.round(W * r);
      el.height = Math.round(H * r);
      if (!own.current) area.current = null;
    }
    if (!area.current) area.current = fitted();
    const [x0, x1, y0, y1] = area.current;
    const pw = W - M.l - M.r;
    const ph = H - M.t - M.b;
    const X = (v: number) => M.l + ((v - x0) / (x1 - x0)) * pw;
    const Y = (v: number) => M.t + ph - (((q.logY ? Math.log10(v) : v) - y0) / (y1 - y0)) * ph;
    const css = getComputedStyle(document.body);
    const mono = `11px ${css.getPropertyValue("--font-geist-mono") || "monospace"}`;
    const sans = `11px ${css.fontFamily}`;
    c.setTransform(r, 0, 0, r, 0, 0);
    c.clearRect(0, 0, W, H);

    const img = picture.current;
    if (q.image && img?.complete && img.naturalWidth) {
      const [a, b, d, e] = q.image.box;
      c.save();
      c.beginPath();
      c.rect(M.l, M.t, pw, ph);
      c.clip();
      c.globalAlpha = q.image.alpha;
      c.drawImage(img, X(a), Y(e), X(b) - X(a), Y(d) - Y(e));
      c.restore();
    }

    // Grid and numbers.
    c.lineWidth = 1;
    c.strokeStyle = GRID;
    c.fillStyle = INK;
    c.font = mono;
    c.textBaseline = "middle";
    const sx = q.timeX ? (TIME.find((s) => (s / (x1 - x0)) * pw >= 58) ?? 86400) : nice(x1 - x0, pw, 72);
    c.textAlign = "center";
    c.beginPath();
    for (let v = Math.ceil(x0 / sx - 1e-9) * sx; v <= x1 + sx * 1e-6; v += sx) {
      const x = Math.round(X(v)) + 0.5;
      c.moveTo(x, M.t);
      c.lineTo(x, M.t + ph);
      const s = q.timeX ? (x1 >= 3600 ? met(v).slice(0, sx % 60 ? undefined : -3) : `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, "0")}`) : label(v, sx);
      c.fillText(s, Math.min(x, W - 4 - c.measureText(s).width / 2), M.t + ph + 13);
    }
    c.textAlign = "right";
    if (q.logY) {
      const every = Math.max(1, Math.ceil(((y1 - y0) * 18) / ph));
      for (let e = Math.ceil(y0 - 1e-9); e <= y1 + 1e-9; e++) {
        const y = Math.round(Y(10 ** e)) + 0.5;
        c.moveTo(M.l, y);
        c.lineTo(M.l + pw, y);
        if (e % every === 0) c.fillText(e >= -3 && e <= 5 ? String(+(10 ** e).toPrecision(1)) : `10${[...String(e)].map((d) => (d === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[+d])).join("")}`, M.l - 6, y);
      }
    } else {
      const sy = nice(y1 - y0, ph, 30);
      for (let v = Math.ceil(y0 / sy - 1e-9) * sy; v <= y1 + sy * 1e-6; v += sy) {
        const y = Math.round(Y(v)) + 0.5;
        c.moveTo(M.l, y);
        c.lineTo(M.l + pw, y);
        c.fillText(label(v, sy), M.l - 6, y);
      }
    }
    c.stroke();
    if (q.equal || (y0 < 0 && y1 > 0 && !q.logY)) {
      c.strokeStyle = "#2f4460";
      c.beginPath();
      if (y0 < 0 && y1 > 0 && !q.logY) {
        c.moveTo(M.l, Math.round(Y(0)) + 0.5);
        c.lineTo(M.l + pw, Math.round(Y(0)) + 0.5);
      }
      if (q.equal && x0 < 0 && x1 > 0) {
        c.moveTo(Math.round(X(0)) + 0.5, M.t);
        c.lineTo(Math.round(X(0)) + 0.5, M.t + ph);
      }
      c.stroke();
    }

    c.save();
    c.beginPath();
    c.rect(M.l, M.t, pw, ph);
    c.clip();
    const f = q.frame();
    for (const s of f.shapes ?? []) {
      c.beginPath();
      s.points.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))));
      if (s.closed) c.closePath();
      if (s.fill) {
        c.fillStyle = s.fill;
        c.fill();
      }
      c.strokeStyle = s.color;
      c.lineWidth = 1.25;
      c.setLineDash(s.dash ? [6, 4] : []);
      c.stroke();
    }
    c.lineJoin = "round";
    for (const l of f.lines) {
      const n = Math.min(l.end ?? l.x.length, l.x.length);
      c.globalAlpha = l.alpha ?? 1;
      c.strokeStyle = c.fillStyle = l.color;
      if (l.dots) {
        for (let i = 0; i < n; i++) {
          const [a, b] = [l.x[i], l.y[i]];
          if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
          c.fillRect(X(a) - 1.25, Y(b) - 1.25, 2.5, 2.5);
        }
        c.globalAlpha = 1;
        continue;
      }
      c.lineWidth = l.width ?? 1.75;
      c.setLineDash(l.dash ? [6, 4] : []);
      c.beginPath();
      let up = true;
      let px = 0;
      let py = 0;
      for (let i = 0; i < n; i++) {
        const [a, b] = [l.x[i], l.y[i]];
        if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b) || (q.logY && b <= 0)) {
          up = true;
          continue;
        }
        const [u, v] = [X(a), Y(b)];
        if (up) c.moveTo(u, v);
        else if (Math.abs(u - px) + Math.abs(v - py) < 0.7 && i < n - 1) continue;
        else c.lineTo(u, v);
        [px, py, up] = [u, v, false];
      }
      c.stroke();
      c.setLineDash([]);
      if (l.arrows)
        for (const k of [0.2, 0.5, 0.8]) {
          const i = Math.floor(n * k);
          const j = Math.min(n - 1, i + Math.max(1, Math.floor(n * 0.01)));
          if (j <= i || l.x[i] === null) continue;
          const [ax, ay, bx, by] = [X(l.x[i]!), Y(l.y[i]!), X(l.x[j]!), Y(l.y[j]!)];
          const th = Math.atan2(by - ay, bx - ax);
          if (Math.hypot(bx - ax, by - ay) < 0.5) continue;
          c.beginPath();
          c.moveTo(ax + 5 * Math.cos(th), ay + 5 * Math.sin(th));
          c.lineTo(ax + 5 * Math.cos(th + 2.5), ay + 5 * Math.sin(th + 2.5));
          c.lineTo(ax + 5 * Math.cos(th - 2.5), ay + 5 * Math.sin(th - 2.5));
          c.fill();
        }
      c.globalAlpha = 1;
    }
    c.setLineDash([]);
    for (const e of f.ellipses ?? []) {
      if (!(e.a > 0)) continue;
      // Drawn as a polygon so that unequal axes are handled too.
      c.beginPath();
      for (let i = 0; i <= 64; i++) {
        const th = (i / 64) * 2 * Math.PI;
        const [u, v] = [e.a * Math.cos(th), e.b * Math.sin(th)];
        const [x, y] = [e.x + u * Math.cos(e.angle) - v * Math.sin(e.angle), e.y + u * Math.sin(e.angle) + v * Math.cos(e.angle)];
        if (i) c.lineTo(X(x), Y(y));
        else c.moveTo(X(x), Y(y));
      }
      if (e.fill) {
        c.fillStyle = e.fill;
        c.fill();
      }
      c.strokeStyle = e.color;
      c.lineWidth = 1.25;
      c.stroke();
    }
    c.font = sans;
    for (const l of q.limits ?? []) {
      const y = Y(l.value);
      c.strokeStyle = "#ffb84a";
      c.lineWidth = 1.25;
      c.setLineDash([6, 4]);
      c.beginPath();
      c.moveTo(M.l, y);
      c.lineTo(M.l + pw, y);
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = "#aab8cb";
      c.textAlign = "right";
      c.fillText(`${l.label} ${label(l.value, l.value / 10)}`, M.l + pw - 4, y > M.t + 18 ? y - 9 : y + 10);
    }
    for (const m of f.marks ?? []) {
      if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) continue;
      const [x, y, s] = [X(m.x), Y(m.y), m.size ?? 4];
      c.fillStyle = c.strokeStyle = m.color;
      c.lineWidth = 1.75;
      c.beginPath();
      if (m.shape === "square") c.rect(x - s, y - s, 2 * s, 2 * s);
      else if (m.shape === "cross") {
        c.moveTo(x - s, y);
        c.lineTo(x + s, y);
        c.moveTo(x, y - s);
        c.lineTo(x, y + s);
      } else c.arc(x, y, s, 0, 7);
      if (m.shape === "ring" || m.shape === "cross") c.stroke();
      else {
        c.fill();
        c.strokeStyle = "#080f1c";
        c.lineWidth = 1.5;
        c.stroke();
      }
      if (m.label) {
        c.fillStyle = "#f3f6fc";
        const w = c.measureText(m.label).width;
        const right = x + s + 5 + w < M.l + pw;
        c.textAlign = right ? "left" : "right";
        c.strokeStyle = "#080f1c";
        c.lineWidth = 3;
        c.strokeText(m.label, right ? x + s + 5 : x - s - 5, m.below ? y + 12 : y - 8);
        c.fillText(m.label, right ? x + s + 5 : x - s - 5, m.below ? y + 12 : y - 8);
      }
    }
    // Axis names sit inside the plot, at the positive ends.
    c.font = sans;
    c.fillStyle = "rgb(8 15 28 / 0.82)";
    const [wx, wy] = [c.measureText(q.x).width, c.measureText(q.y).width];
    c.fillRect(M.l + pw - wx - 7, M.t + ph - 17, wx + 6, 15);
    c.fillRect(M.l + 2, M.t + 1, wy + 6, 15);
    c.fillStyle = INK;
    c.textAlign = "right";
    c.fillText(q.x, M.l + pw - 4, M.t + ph - 9);
    c.textAlign = "left";
    c.fillText(q.y, M.l + 5, M.t + 8);

    // Nearest point to the pointer.
    const at = pointer.current;
    if (at) {
      let best: { l: PlotLine; i: number; d: number } | null = null;
      for (const l of f.lines) {
        if (q.read && l.key !== q.read) continue;
        const n = Math.min(l.end ?? l.x.length, l.x.length);
        for (let i = 0; i < n; i++) {
          const [a, b] = [l.x[i], l.y[i]];
          if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b) || (q.logY && b <= 0)) continue;
          const d = q.equal ? Math.hypot(X(a) - at[0], Y(b) - at[1]) : Math.abs(X(a) - at[0]) * 3 + Math.abs(Y(b) - at[1]) * 0.35;
          if (!best || d < best.d) best = { l, i, d };
        }
      }
      if (best && (!q.equal || best.d < 60)) {
        const { l, i } = best;
        const [a, b] = [l.x[i]!, l.y[i]!];
        c.beginPath();
        c.arc(X(a), Y(b), 4, 0, 7);
        c.fillStyle = "#0b1525";
        c.fill();
        c.strokeStyle = l.color;
        c.lineWidth = 2;
        c.stroke();
        const parts = [f.lines.length > 1 && !q.read ? l.label : "", l.t ? met(l.t[i]) : "", q.timeX ? met(a) : `${q.x} ${sig(a, 4)}`, `${q.y} ${sig(b, 4)}`].filter(Boolean);
        c.font = mono;
        const s = parts.join("   ");
        const w = c.measureText(s).width + 12;
        c.fillStyle = "#142238";
        c.fillRect(M.l + pw - w - 2, M.t + 2, w, 18);
        c.fillStyle = "#f3f6fc";
        c.textAlign = "left";
        c.fillText(s, M.l + pw - w + 4, M.t + 11.5);
        hit.current = l.t ? l.t[i] : null;
      } else hit.current = null;
    }
    c.restore();
  }, [propsRef, fitted]);

  useLayoutEffect(() => {
    if (!own.current) area.current = null;
    draw();
  }, [version, props.logY, props.equal, draw]);
  const src = props.image?.src;
  useEffect(() => {
    if (!src) return;
    const img = new Image();
    img.onload = () => draw();
    img.src = src;
    picture.current = img;
    return () => {
      img.onload = null;
    };
  }, [src, draw]);

  useEffect(() => {
    const ro = new ResizeObserver(draw);
    if (box.current) ro.observe(box.current);
    void document.fonts?.ready.then(draw);
    return () => ro.disconnect();
  }, [draw]);
  useEffect(() => playback?.onFrame(draw), [playback, draw]);
  // The frame function can close over new values after any render of the parent.
  useEffect(draw);

  const reset = () => {
    own.current = false;
    area.current = null;
    setMoved(false);
    draw();
  };

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let from: { x: number; y: number; a: Box; far: boolean } | null = null;
    const local = (e: PointerEvent | WheelEvent | MouseEvent): [number, number] => {
      const b = el.getBoundingClientRect();
      return [e.clientX - b.left, e.clientY - b.top];
    };
    const size = () => [el.clientWidth - M.l - M.r, el.clientHeight - M.t - M.b];
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !area.current) return;
      from = { x: e.clientX, y: e.clientY, a: area.current, far: false };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      pointer.current = local(e);
      if (from) {
        const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
        if (Math.hypot(dx, dy) > 3) from.far = true;
        if (from.far) {
          const [w, h] = size();
          const [x0, x1, y0, y1] = from.a;
          const [kx, ky] = [(dx / w) * (x1 - x0), (dy / h) * (y1 - y0)];
          area.current = [x0 - kx, x1 - kx, y0 + ky, y1 + ky];
          own.current = true;
          setMoved(true);
          pointer.current = null;
        }
      }
      draw();
    };
    const up = () => {
      if (from && !from.far && hit.current !== null) propsRef.current.playback?.seek(hit.current);
      from = null;
    };
    const leave = () => {
      pointer.current = null;
      draw();
    };
    const zoom = (e: WheelEvent) => {
      if (!area.current || (!wheel && !e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      const [px, py] = local(e);
      const [w, h] = size();
      const [x0, x1, y0, y1] = area.current;
      const f = Math.exp(Math.max(-0.4, Math.min(0.4, e.deltaY * 0.003)));
      const u = x0 + ((px - M.l) / w) * (x1 - x0);
      const v = y1 - ((py - M.t) / h) * (y1 - y0);
      area.current = [u - (u - x0) * f, u + (x1 - u) * f, v - (v - y0) * f, v + (y1 - v) * f];
      own.current = true;
      setMoved(true);
      draw();
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("wheel", zoom, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("wheel", zoom);
    };
  }, [draw, propsRef, wheel]);

  const items = legend ?? [];
  const png = () => {
    const src = canvas.current;
    if (!src) return;
    const r = src.width / Math.max(1, src.clientWidth);
    const o = document.createElement("canvas");
    o.width = src.width;
    o.height = src.height + 32 * r;
    const x = o.getContext("2d")!;
    x.fillStyle = "#0b1525";
    x.fillRect(0, 0, o.width, o.height);
    x.drawImage(src, 0, 32 * r);
    x.scale(r, r);
    x.font = `12px ${getComputedStyle(document.body).fontFamily}`;
    x.fillStyle = "#f3f6fc";
    const head = unit ? `${title}, ${unit}` : title;
    x.fillText(head, 10, 20);
    let left = 24 + x.measureText(head).width;
    for (const s of items) {
      x.fillStyle = s.color;
      x.fillRect(left, 15, 14, 2);
      x.fillStyle = "#aab8cb";
      x.fillText(s.label, left + 18, 20);
      left += 32 + x.measureText(s.label).width;
    }
    o.toBlob((b) => b && download(b, `odyssey-${slug(title)}.png`));
  };
  const csv = () => {
    const rows = props.frame().lines.flatMap((l) => Array.from({ length: l.x.length }, (_, i) => [`"${l.label}"`, l.t?.[i] ?? "", l.x[i] ?? "", l.y[i] ?? ""].join(",")));
    download([`series,time_s,"${props.x}","${props.y}"`, ...rows].join("\n"), `odyssey-${slug(title)}.csv`, "text/csv");
  };

  return (
    <figure className={cx("flex min-h-0 min-w-0 flex-col", className)}>
      <figcaption className={cx("relative flex min-h-7 shrink-0 flex-wrap items-center gap-x-3 pl-3", moved ? "pr-14" : "pr-7")}>
        <span className="leading-7 font-medium whitespace-nowrap">
          {title}
          {unit && <span className="ml-1 font-normal text-ink-3">{unit}</span>}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 text-sm text-ink-2">
          {items.map((l) => (
            <span key={l.label} className="flex h-6 items-center gap-1.5 whitespace-nowrap">
              <svg width="14" height="8" aria-hidden>
                {l.mark ? <circle cx="7" cy="4" r="3" fill={l.color} /> : <line x1="0" x2="14" y1="4" y2="4" stroke={l.color} strokeWidth="2" strokeDasharray={l.dash ? "4 2.5" : undefined} />}
              </svg>
              {l.label}
            </span>
          ))}
        </span>
        <span className="absolute top-0.5 right-1 flex">
          {moved && (
            <button type="button" aria-label="Reset view" title="Reset view" onClick={reset} className="rounded-sm p-1 text-ink-2 hover:bg-surface-2 hover:text-ink">
              <RotateCcw size={13} aria-hidden />
            </button>
          )}
          <Menu
            align="end"
            label={`${title} options`}
            trigger={
              <button type="button" aria-label={`${title} options`} className="rounded-sm p-1 text-ink-3 hover:bg-surface-2 hover:text-ink">
                <EllipsisVertical size={14} aria-hidden />
              </button>
            }
            items={[
              { label: "Save picture", icon: ImageIcon, onSelect: png },
              { label: "Save values as CSV", icon: Download, onSelect: csv },
            ]}
          />
        </span>
      </figcaption>
      <div ref={box} className="relative min-h-0 flex-1">
        <canvas ref={canvas} role="img" aria-label={`${title}. ${props.y} against ${props.x}.`} onDoubleClick={reset} className="absolute inset-0 size-full cursor-crosshair touch-pan-y" />
        {empty && <p className="absolute inset-0 flex items-center justify-center bg-bg-2/80 px-6 text-center text-ink-3">{empty}</p>}
      </div>
    </figure>
  );
}
