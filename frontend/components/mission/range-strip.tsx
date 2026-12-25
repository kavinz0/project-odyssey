"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { phaseLabel } from "@/lib/columns";
import { distance, met } from "@/lib/format";
import { useTick, type Playback } from "@/lib/playback";
import type { MissionEvent } from "@/lib/types";
import { cx } from "../ui/basic";

const PHASE_ROW = 16;

const EVENT_COLOR: Record<string, string> = {
  info: "#8093ac", caution: "#ffb84a", warning: "#ffb84a", critical: "#e5545b", success: "#4dbb84",
};

export const notable = (e: MissionEvent) => e.kind !== "advisory" && !(e.kind === "run" && e.t === 0);

/**
 * Timeline whose track is the mission itself: separation on a log scale, split by phase, with events on it.
 * The part the engine has not computed yet stays empty.
 */
export function RangeStrip({ playback, height: H = 72, className }: { playback: Playback; height?: number; className?: string }) {
  useTick(playback);
  const canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
  const h = playback.history;
  const duration = Math.max(playback.duration, h.end, 1);
  const version = h.version;
  const events = playback.events;
  const drift = playback.config?.objective === "free_drift";

  useEffect(() => {
    const el = root.current!;
    const ro = new ResizeObserver(() => setWidth(Math.max(100, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current!;
    const r = devicePixelRatio;
    c.width = width * r;
    c.height = H * r;
    const x = c.getContext("2d")!;
    x.scale(r, r);
    x.clearRect(0, 0, width, H);
    const X = (t: number) => (t / duration) * width;
    const base = H - PHASE_ROW;
    x.font = `11px ${getComputedStyle(document.body).fontFamily}`;
    x.textBaseline = "middle";

    // minute grid
    const step = [60, 300, 600, 900, 1800, 3600, 7200, 21600].find((s) => (s / duration) * width > 70) ?? 43200;
    x.fillStyle = "#18263a";
    for (let t = step; t < duration; t += step) x.fillRect(Math.round(X(t)), 0, 1, base);

    if (!h.rows) return;
    const R = h.col("range");
    const T = h.col("t");
    const P = h.col("phase");
    let lo = Infinity;
    let hi = 0;
    for (let i = 0; i < h.rows; i++) {
      const v = R[i];
      if (v > hi) hi = v;
      if (v < lo) lo = v;
    }
    lo = Math.max(lo * 0.8, 0.5);
    hi = Math.max(hi * 1.15, lo * 1.5);
    const top = 7;
    const L0 = Math.log(lo);
    const L1 = Math.log(hi);
    const Y = (v: number) => top + (1 - (Math.log(Math.max(v, lo)) - L0) / (L1 - L0)) * (base - top - 4);
    // Decades of separation.
    const decades: [number, number][] = [];
    for (let d = 10 ** Math.ceil(Math.log10(lo)); d < hi; d *= 10) decades.push([d, Math.round(Y(d))]);
    x.fillStyle = "#18263a";
    for (const [, y] of decades) x.fillRect(0, y, width, 1);
    const stride = Math.max(1, Math.floor(h.rows / (width * 1.5)));
    const trace = () => {
      x.moveTo(X(T[0]), Y(R[0]));
      for (let i = stride; i < h.rows; i += stride) x.lineTo(X(T[i]), Y(R[i]));
      x.lineTo(X(T[h.rows - 1]), Y(R[h.rows - 1]));
    };
    x.beginPath();
    trace();
    x.lineTo(X(h.end), base);
    x.lineTo(X(T[0]), base);
    x.closePath();
    x.fillStyle = "rgb(36 139 255 / 0.13)";
    x.fill();
    x.beginPath();
    trace();
    x.strokeStyle = "#248bff";
    x.lineWidth = 1.5;
    x.stroke();

    // phases
    let start = 0;
    let last = -1e9;
    for (let i = 1; i <= h.rows; i++) {
      if (i < h.rows && P[i] === P[start]) continue;
      const a = X(T[start]);
      const b = X(i < h.rows ? T[i] : T[h.rows - 1]);
      const p = P[start];
      if (Number.isFinite(p)) {
        x.fillStyle = p === 8 || p === 7 ? "rgb(229 84 91 / 0.22)" : p === 6 ? "rgb(77 187 132 / 0.25)" : p % 2 ? "#142238" : "#101d30";
        x.fillRect(a, base, Math.max(1, b - a), PHASE_ROW);
        if (start) {
          x.fillStyle = "#26384f";
          x.fillRect(Math.round(a), 0, 1, H);
        }
        const label = phaseLabel(p, drift);
        const w = x.measureText(label).width;
        if (b - a > w + 10 && a > last) {
          x.fillStyle = "#aab8cb";
          x.fillText(label, a + 6, base + PHASE_ROW / 2 + 0.5);
          last = a + w + 10;
        }
      }
      start = i;
    }

    for (const e of events) {
      if (!notable(e)) continue;
      const a = X(Math.min(e.t, duration));
      x.fillStyle = EVENT_COLOR[e.severity] ?? "#8093ac";
      x.fillRect(Math.round(a) - 1, 0, 2, e.severity === "info" ? 5 : 8);
    }
    x.fillStyle = "#8093ac";
    x.strokeStyle = "#0b1525";
    x.lineWidth = 3;
    x.lineJoin = "round";
    let lastY = -99;
    for (const [d, y] of [...decades].reverse()) {
      if (y + 7 > base - 5 || y - lastY < 13) continue;
      const s = d >= 1000 ? `${d / 1000} km` : `${d} m`;
      x.strokeText(s, 6, y + 7);
      x.fillText(s, 6, y + 7);
      lastY = y;
    }
  }, [width, duration, version, h, events, H, drift]);

  const place = useCallback(() => {
    if (head.current) head.current.style.transform = `translateX(${((playback.t / duration) * width).toFixed(1)}px)`;
  }, [playback, duration, width]);
  useEffect(() => {
    place();
    return playback.onFrame(place);
  }, [playback, place]);

  const timeAt = (clientX: number) => {
    const b = root.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - b.left) / b.width)) * duration;
  };

  const hi = hover === null ? -1 : h.index(hover);
  const known = hover !== null && hover <= h.end + 1e-6 && hi >= 0;
  const [rv, ru] = distance(h.at("range", hi));
  const near = hover === null ? undefined : events.filter(notable).find((e) => Math.abs(e.t - hover) < (duration / width) * 6);

  return (
    <div
      ref={root}
      role="slider"
      tabIndex={0}
      aria-label="Mission time"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(playback.t)}
      aria-valuetext={`${met(playback.t)} of ${met(duration)}`}
      className={cx("relative touch-none overflow-x-clip bg-bg-3 select-none", className)}
      style={{ height: H, cursor: "ew-resize" }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        playback.seek(timeAt(e.clientX));
      }}
      onPointerMove={(e) => {
        const t = timeAt(e.clientX);
        setHover(t);
        if (e.buttons & 1) playback.seek(t);
      }}
      onPointerLeave={() => setHover(null)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? duration / 20 : duration / 200;
        const to = { ArrowLeft: playback.t - step, ArrowRight: playback.t + step, Home: 0, End: playback.end }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        playback.seek(to);
      }}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden />
      <div ref={head} className="pointer-events-none absolute inset-y-0 left-0 will-change-transform" aria-hidden>
        <div className="absolute inset-y-0 -left-px w-0.5 bg-ink" />
        <div className="absolute -top-px -left-1 size-2 bg-ink [clip-path:polygon(0_0,100%_0,50%_100%)]" />
      </div>
      {hover !== null && (
        <>
          <div className="pointer-events-none absolute inset-y-0 w-px bg-ink-3" style={{ left: `${(hover / duration) * 100}%` }} aria-hidden />
          <div
            className="pointer-events-none absolute bottom-full z-20 mb-1 -translate-x-1/2 rounded-sm border border-line-strong bg-surface-2 px-2 py-1 text-sm whitespace-nowrap"
            style={{ left: `clamp(8.5rem, ${(hover / duration) * 100}%, calc(100% - 8.5rem))` }}
            aria-hidden
          >
            <span className="num text-ink">{met(hover)}</span>
            {known ? (
              <>
                <span className="num ml-3 text-ink">
                  {rv} {ru}
                </span>
                <span className="ml-3 text-ink-2">{phaseLabel(h.at("phase", hi), drift)}</span>
              </>
            ) : (
              <span className="ml-3 text-ink-3">not computed yet</span>
            )}
            {near && <span className="mt-0.5 block max-w-72 truncate text-ink-2">{near.title}</span>}
          </div>
        </>
      )}
    </div>
  );
}
