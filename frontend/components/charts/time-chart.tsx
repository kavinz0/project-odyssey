"use client";
import { Download, EllipsisVertical, Image as ImageIcon, Maximize2, RotateCcw, Table2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { brief, download, met, sig, slug } from "@/lib/format";
import type { History } from "@/lib/history";
import type { Playback } from "@/lib/playback";
import { useTick } from "@/lib/playback";
import type { TermKey } from "@/lib/glossary";
import { useEngineering } from "@/lib/settings";
import { cx, Menu, Modal } from "../ui/basic";
import { Explain, ExplainFrom } from "../ui/explain";
import { Table } from "../ui/readout";

export interface SeriesDef {
  key: string;
  label: string;
  color: string;
  get: (h: History) => Float64Array;
  dash?: boolean;
  width?: number;
  points?: boolean;
  /** Fills the area between this series and the one before it. */
  band?: string;
  /** Name in the legend of a narrow chart. R, V and H are the axes as the 3D view labels them. */
  short?: string;
  /** Drawn, but left out of the legend and readout. */
  quiet?: boolean;
}

export interface ChartDef {
  key: string;
  title: string;
  /** The entry of the glossary that the title opens. */
  term?: TermKey;
  /** One plain sentence on what to look for. */
  read?: string;
  unit: string;
  series: SeriesDef[];
  log?: boolean;
  /** Horizontal limits with a name. */
  limits?: { value: number; label: string }[];
  /** Smallest y range, so that numerical noise around a constant is not blown up. */
  minSpan?: number;
  zeroBased?: boolean;
  /** Scale to all but the largest few values; rejected outliers would flatten everything else. */
  robust?: boolean;
  /** Smallest value worth showing on a log scale. */
  floor?: number;
  digits?: number;
  /** Name of the vertical axis where the title is not it. */
  axis?: string;
  empty?: string;
}

type Data = (number | null)[][];

const toList = (a: Float64Array, log?: boolean): (number | null)[] => {
  const out = new Array<number | null>(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Number.isFinite(a[i]) && (!log || a[i] > 0) ? a[i] : null;
  return out;
};

const INCRS = [0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 43200, 86400];
const FONT = "11px var(--font-geist-mono), ui-monospace, monospace";
const LABEL_FONT = "11px var(--font-geist-sans), system-ui, sans-serif";
const INK = "#8093ac";

const tick = (v: number) => {
  const a = Math.abs(v);
  if (v === 0) return "0";
  if (a >= 1e5 || a < 1e-3) return sig(v, 1).replace(/^1×/, "");
  return String(+v.toPrecision(4)).replace("-", "\u2212");
};

const SYNC = "odyssey-time";
/** Plots lower than this leave out the axis names; the title carries the unit. */
const TALL = 170;

/**
 * Time-history chart. `live` cuts the data at the playhead; otherwise the whole record is shown with a cursor on it.
 * Drag to zoom, scroll to zoom around the pointer, click to move the playhead, double-click to reset.
 */
export function TimeChart({ def, playback, live = false, className, seek = true, wheel = true, height }: { def: ChartDef; playback: Playback; live?: boolean; className?: string; seek?: boolean; /** Off on pages that scroll. */ wheel?: boolean; height?: number }) {
  const tickNo = useTick(playback);
  /** State, not a ref: enlarging moves the plot into a dialog, which mounts later. */
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [tall, setTall] = useState(false);
  const engineering = useEngineering();
  const plot = useRef<uPlot | null>(null);
  const zoom = useRef<[number, number] | null>(null);
  const line = useRef<HTMLDivElement | null>(null);
  const stamp = useRef<HTMLDivElement | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [table, setTable] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [big, setBig] = useState(false);
  const history = playback.history;
  const version = history.version;

  // Lists with nulls for gaps; rebuilt only when data arrives.
  const full = useMemo<Data>(
    () => {
      void version;
      return [toList(history.col("t")), ...def.series.map((s) => toList(s.get(history), def.log))];
    },
    [history, version, def],
  );

  const off = useMemo(() => {
    if (!def.robust) return { bound: null, count: 0 };
    const all = def.series.flatMap((s, i) => (s.quiet ? [] : full[i + 1].filter((v): v is number => v !== null))).map(Math.abs).sort((a, b) => a - b);
    const bound = all.length ? all[Math.floor((all.length - 1) * 0.97)] * 1.7 : null;
    return { bound, count: bound === null ? 0 : all.filter((v) => v > bound * 1.16).length };
  }, [def, full]);
  const robust = useRef<number | null>(null);

  const n = live ? history.index(playback.t) + 1 : history.rows;
  const has = useMemo(() => full.slice(1).some((c) => c.some((v) => v !== null)), [full]);

  const move = useCallback(() => {
    const u = plot.current;
    const el = line.current;
    if (!u || !el) return;
    const x = u.valToPos(playback.t, "x");
    const on = x >= 0 && x <= u.over.clientWidth && !live;
    el.style.visibility = on ? "visible" : "hidden";
    if (on) el.style.transform = `translateX(${x.toFixed(1)}px)`;
  }, [playback, live]);

  useLayoutEffect(() => {
    const el = box;
    if (!el) return;
    const axis = (label: string) => (tall ? { label, labelFont: LABEL_FONT, labelSize: 18, labelGap: 0 } : {});
    const opts: uPlot.Options = {
      width: Math.max(80, el.clientWidth),
      height: Math.max(60, el.clientHeight),
      padding: [8, 18, 0, 0],
      legend: { show: false },
      cursor: {
        sync: { key: SYNC, setSeries: false },
        drag: { x: true, y: false, setScale: false },
        points: { size: 6, width: 2, stroke: (_, i) => def.series[i - 1]?.color ?? INK, fill: "#0b1525" },
      },
      scales: {
        x: { time: false },
        y: {
          distr: def.log ? 3 : 1,
          range: (_, lo, hi) => {
            if (lo === null || hi === null) return def.log ? [0.1, 100] : [0, 1];
            if (def.robust && robust.current !== null) {
              hi = Math.min(hi, robust.current);
              lo = Math.max(lo, -robust.current);
            }
            for (const l of def.limits ?? []) if (l.value < hi * 3 || hi === 0) hi = Math.max(hi, l.value);
            if (def.log) return [10 ** Math.floor(Math.log10(Math.max(lo, Math.min(def.floor ?? 0, hi)))), 10 ** Math.ceil(Math.log10(hi) + 1e-9)];
            if (def.zeroBased) lo = Math.min(0, lo);
            const span = Math.max(hi - lo, def.minSpan ?? 1e-12 * Math.max(1, Math.abs(hi)));
            const mid = (hi + lo) / 2;
            const pad = span * 0.08;
            return def.zeroBased && lo === 0 ? [0, Math.max(hi, def.minSpan ?? 0) + pad] : [mid - span / 2 - pad, mid + span / 2 + pad];
          },
        },
      },
      series: [
        {},
        ...def.series.map<uPlot.Series>((s) => ({
          stroke: s.points ? undefined : s.color,
          width: s.width ?? 1.75,
          dash: s.dash ? [6, 4] : undefined,
          spanGaps: false,
          paths: s.points ? () => null : undefined,
          points: s.points ? { show: true, size: 3, width: 0, fill: s.color, stroke: s.color } : { show: false },
        })),
      ],
      bands: def.series.flatMap((s, i) => (s.band ? [{ series: [i, i + 1] as [number, number], fill: s.band }] : [])),
      axes: [
        {
          ...axis("Mission time"),
          stroke: INK, font: FONT, size: 24, gap: 4, space: 64, incrs: INCRS,
          grid: { stroke: "#18263a", width: 1 }, ticks: { show: false },
          values: (_, v) => {
            const long = v.length && v[v.length - 1] >= 3600;
            const secs = v.some((x) => x % 60 !== 0);
            return v.map((x) => (long ? met(x).slice(0, secs ? undefined : -3) : `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`));
          },
        },
        {
          ...axis(def.unit ? `${def.axis ?? def.title} (${def.unit})` : (def.axis ?? def.title)),
          stroke: INK, font: FONT, size: 50, gap: 5, space: 26,
          grid: { stroke: "#18263a", width: 1 }, ticks: { show: false },
          splits: def.log
            ? (u) => {
                const [a, b] = [Math.floor(Math.log10(u.scales.y.min ?? 1)), Math.ceil(Math.log10(u.scales.y.max ?? 10))];
                const m = b - a > 2 ? [1] : [1, 2, 5];
                return Array.from({ length: b - a + 1 }, (_, i) => m.map((k) => k * 10 ** (a + i))).flat();
              }
            : undefined,
          // On a log axis uPlot hands over null for lines that get no label.
          values: (u, v: (number | null)[]) => v.map((x) => (x === null || (def.log && (u.scales.y.max ?? 1) / (u.scales.y.min ?? 1) > 101 && Math.abs(Math.log10(x) - Math.round(Math.log10(x))) > 1e-6) ? "" : tick(x))),
        },
      ],
      hooks: {
        draw: [
          (u) => {
            const c = u.ctx;
            const r = devicePixelRatio;
            c.save();
            c.font = `${11 * r}px ${getComputedStyle(document.body).fontFamily}`;
            for (const l of def.limits ?? []) {
              const y = u.valToPos(l.value, "y", true);
              if (y < u.bbox.top || y > u.bbox.top + u.bbox.height) continue;
              c.strokeStyle = "#ffb84a";
              c.lineWidth = 1.25 * r;
              c.setLineDash([6 * r, 4 * r]);
              c.beginPath();
              c.moveTo(u.bbox.left, y);
              c.lineTo(u.bbox.left + u.bbox.width, y);
              c.stroke();
              c.fillStyle = "#aab8cb";
              c.textAlign = "right";
              const above = y - u.bbox.top > 16 * r;
              c.fillText(`${l.label} ${tick(l.value)}`, u.bbox.left + u.bbox.width - 4 * r, above ? y - 6 * r : y + 14 * r);
            }
            c.restore();
          },
        ],
        setCursor: [
          (u) => {
            const left = u.cursor.left ?? -1;
            const idx = left >= 0 ? (u.cursor.idx ?? null) : null;
            setCursor(idx);
            const el = stamp.current;
            if (!el) return;
            el.style.visibility = idx === null ? "hidden" : "visible";
            if (idx === null) return;
            el.textContent = met(u.data[0][idx]);
            const w = 52;
            el.style.transform = `translateX(${Math.max(0, Math.min(u.over.clientWidth - w, left - w / 2))}px)`;
          },
        ],
        setSelect: [
          (u) => {
            if (u.select.width < 6) return;
            zoom.current = [u.posToVal(u.select.left, "x"), u.posToVal(u.select.left + u.select.width, "x")];
            setZoomed(true);
            u.setSelect({ left: 0, width: 0, top: 0, height: 0 }, false);
            u.setScale("x", { min: zoom.current[0], max: zoom.current[1] });
          },
        ],
        ready: [
          (u) => {
            const p = document.createElement("div");
            p.style.cssText = "position:absolute;top:0;bottom:0;left:0;width:1px;background:#f3f6fc;opacity:.75;pointer-events:none";
            u.over.appendChild(p);
            line.current = p;
            const s = document.createElement("div");
            s.className = "num";
            s.style.cssText = "position:absolute;bottom:2px;left:0;width:52px;text-align:center;font-size:11px;line-height:16px;background:#142238;color:#f3f6fc;border-radius:2px;pointer-events:none;visibility:hidden";
            u.over.appendChild(s);
            stamp.current = s;
            let at = 0;
            u.over.addEventListener("pointerdown", (e) => (at = e.clientX));
            u.over.addEventListener("click", (e) => {
              if (Math.abs(e.clientX - at) > 3 || !seek) return;
              playback.seek(u.posToVal(e.offsetX, "x"));
            });
            u.over.addEventListener("dblclick", () => {
              zoom.current = null;
              setZoomed(false);
              u.setScale("x", { min: u.data[0][0] ?? 0, max: u.data[0][u.data[0].length - 1] ?? 1 });
            });
            u.over.addEventListener(
              "wheel",
              (e) => {
                if (!wheel && !e.ctrlKey && !e.metaKey) return;
                e.preventDefault();
                const x = u.scales.x;
                const [a, b] = [x.min!, x.max!];
                const d0 = u.data[0][0] ?? a;
                const d1 = u.data[0][u.data[0].length - 1] ?? b;
                const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
                let lo: number;
                let hi: number;
                if (sideways) {
                  const s = ((e.deltaX || e.deltaY) / u.over.clientWidth) * (b - a);
                  const k = Math.max(d0 - a, Math.min(d1 - b, s));
                  [lo, hi] = [a + k, b + k];
                } else {
                  const f = Math.exp(Math.max(-0.4, Math.min(0.4, e.deltaY * 0.003)));
                  const c = u.posToVal(e.offsetX, "x");
                  lo = Math.max(d0, c - (c - a) * f);
                  hi = Math.min(d1, c + (b - c) * f);
                }
                if (hi - lo < 0.5) return;
                const all = lo <= d0 && hi >= d1;
                zoom.current = all ? null : [lo, hi];
                setZoomed(!all);
                u.setScale("x", { min: lo, max: hi });
              },
              { passive: false },
            );
          },
        ],
      },
    };
    const u = new uPlot(opts, [[], ...def.series.map(() => [])] as unknown as uPlot.AlignedData, el);
    plot.current = u;
    const ro = new ResizeObserver(() => {
      u.setSize({ width: Math.max(80, el.clientWidth), height: Math.max(60, el.clientHeight) });
      setTall(el.clientHeight >= TALL);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
      plot.current = null;
      line.current = null;
      stamp.current = null;
    };
  }, [box, tall, def, playback, seek, wheel]);

  useLayoutEffect(() => {
    const u = plot.current;
    if (!u) return;
    robust.current = off.bound;
    const data = n < full[0].length ? full.map((c) => c.slice(0, n)) : full;
    u.batch(() => {
      u.setData(data as uPlot.AlignedData, false);
      def.series.forEach((s, i) => u.setSeries(i + 1, { show: !hidden.has(s.key) }, false));
      const end = data[0][n - 1] ?? 1;
      const z = zoom.current;
      u.setScale("x", z ? { min: z[0], max: z[1] } : { min: data[0][0] ?? 0, max: Math.max(end, (data[0][0] ?? 0) + 10) });
    });
    move();
  }, [box, tall, full, n, def, hidden, move, off]);

  useEffect(() => playback.onFrame(move), [playback, move]);

  void tickNo;
  const at = cursor !== null && cursor < n ? cursor : live ? n - 1 : history.index(playback.t);
  const shown = def.series.filter((s) => !s.quiet);
  /** Three or more entries do not fit beside the title in a narrow pane. */
  const legendRow = shown.length > 2 && !big;
  const base = slug(def.title);

  const png = () => {
    const u = plot.current;
    if (!u) return;
    const src = u.ctx.canvas;
    const r = devicePixelRatio;
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height + 34 * r;
    const x = c.getContext("2d")!;
    x.fillStyle = "#0b1525";
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(src, 0, 34 * r);
    x.font = `${12 * r}px ${getComputedStyle(document.body).fontFamily}`;
    x.fillStyle = "#f3f6fc";
    x.fillText(`${def.title}, ${def.unit}`, 10 * r, 20 * r);
    let left = 24 * r + x.measureText(`${def.title}, ${def.unit}`).width;
    for (const s of shown) {
      x.fillStyle = s.color;
      x.fillRect(left, 15 * r, 14 * r, 2 * r);
      x.fillStyle = "#aab8cb";
      x.fillText(s.label, left + 18 * r, 20 * r);
      left += 32 * r + x.measureText(s.label).width;
    }
    c.toBlob((b) => b && download(b, `odyssey-${base}.png`));
  };
  const csv = () => {
    const head = ["time [s]", ...def.series.map((s) => `${s.label} [${def.unit}]`)].join(",");
    const rows = full[0].map((t, i) => [t, ...full.slice(1).map((c) => c[i] ?? "")].join(","));
    download([head, ...rows].join("\n"), `odyssey-${base}.csv`, "text/csv");
  };

  const body = (
    <figure className={cx("flex min-h-0 min-w-0 flex-col", big ? "h-[60vh]" : className)} style={height && !big ? { height } : undefined}>
      <figcaption className={cx("relative flex min-h-7 shrink-0 flex-wrap items-center gap-x-3 pl-3", zoomed ? "pr-20" : "pr-13")}>
        <span className="leading-7 font-medium whitespace-nowrap">
          {def.term ? (
            <ExplainFrom.Provider value={playback}>
              <Explain term={def.term}>{def.title}</Explain>
            </ExplainFrom.Provider>
          ) : (
            def.title
          )}
          <span className="ml-1 font-normal text-ink-3">{def.unit}</span>
        </span>
        <span className={cx("flex min-w-0 items-center text-sm", legendRow ? "@container -mt-2.5 -mr-11 shrink-0 grow basis-full gap-x-2.5 overflow-hidden" : "gap-x-3")}>
          {shown.map((s) => {
            const v = full[def.series.indexOf(s) + 1]?.[at];
            return (
              <button
                key={s.key}
                type="button"
                aria-pressed={!hidden.has(s.key)}
                title={hidden.has(s.key) ? `Show ${s.label}` : `Hide ${s.label}`}
                disabled={shown.length < 2}
                onClick={() =>
                  setHidden((h) => {
                    const next = new Set(h);
                    if (!next.delete(s.key)) next.add(s.key);
                    return next;
                  })
                }
                className={cx("flex h-6 items-center whitespace-nowrap text-ink-2", legendRow ? "gap-1 @max-[19rem]:text-xs" : "gap-1.5", hidden.has(s.key) && "opacity-40")}
              >
                <svg width="14" height="8" className={legendRow ? "w-2.5" : undefined} aria-hidden>
                  {s.points ? (
                    <circle cx="7" cy="4" r="2.5" fill={s.color} />
                  ) : (
                    <line x1="0" x2="14" y1="4" y2="4" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash ? "4 2.5" : undefined} />
                  )}
                </svg>
                <span className={legendRow && s.short ? "@max-[19rem]:hidden" : undefined}>{legendRow ? s.label.replace("-track", "") : s.label}</span>
                {legendRow && s.short && <span className="hidden @max-[19rem]:inline">{s.short}</span>}
                <span className="num text-ink">{v === null || v === undefined ? "–" : Math.abs(v) < (def.minSpan ?? 0) * 1e-3 ? "0" : legendRow ? brief(v) : sig(v, def.digits ?? 4)}</span>
              </button>
            );
          })}
        </span>
        <span className="absolute top-0.5 right-1 flex">
        {zoomed && (
          <button
            type="button"
            aria-label="Reset zoom"
            title="Reset zoom"
            className="rounded-sm p-1 text-ink-2 hover:bg-surface-2 hover:text-ink"
            onClick={() => {
              zoom.current = null;
              setZoomed(false);
              const u = plot.current;
              u?.setScale("x", { min: u.data[0][0] ?? 0, max: u.data[0][u.data[0].length - 1] ?? 1 });
            }}
          >
            <RotateCcw size={13} aria-hidden />
          </button>
        )}
        {!big && (
          <button
            type="button"
            aria-label={`Enlarge ${def.title}`}
            title="Enlarge"
            className="rounded-sm p-1 text-ink-3 hover:bg-surface-2 hover:text-ink"
            onClick={() => setBig(true)}
          >
            <Maximize2 size={13} aria-hidden />
          </button>
        )}
        <Menu
          align="end"
          label={`${def.title} options`}
          trigger={
            <button type="button" aria-label={`${def.title} options`} className="rounded-sm p-1 text-ink-3 hover:bg-surface-2 hover:text-ink">
              <EllipsisVertical size={14} aria-hidden />
            </button>
          }
          items={[
            { label: "Show values as table", icon: Table2, onSelect: () => setTable(true) },
            { label: "Save picture", icon: ImageIcon, onSelect: png },
            { label: "Save values as CSV", icon: Download, onSelect: csv },
          ]}
        />
        </span>
      </figcaption>
      {def.read && (big || (tall && !engineering)) && <p className="shrink-0 px-3 pb-1.5 text-sm text-ink-2">{def.read}</p>}
      <div className="relative min-h-0 flex-1">
        <div ref={setBox} className="absolute inset-0" role="img" aria-label={`${def.title} over time in ${def.unit}`} />
        {off.count > 0 && <span className="pointer-events-none absolute top-2.5 right-5 text-xs text-ink-3">{off.count} outliers beyond the scale</span>}
        {!has && history.rows > 0 && (
          <p className="absolute inset-0 flex items-center justify-center bg-bg-2/80 px-6 text-center text-ink-3">{def.empty ?? "Not recorded in this run."}</p>
        )}
      </div>
    </figure>
  );

  return (
    <>
      {big ? (
        <>
          <div className={className} style={height ? { height } : undefined} />
          <Modal open wide onClose={() => setBig(false)} title={def.title}>
            {body}
          </Modal>
        </>
      ) : (
        body
      )}
      {table && <ChartTable def={def} data={full} onClose={() => setTable(false)} />}
    </>
  );
}

function ChartTable({ def, data, onClose }: { def: ChartDef; data: Data; onClose: () => void }) {
  const step = Math.max(1, Math.ceil(data[0].length / 200));
  const rows = data[0].flatMap((t, i) => (i % step === 0 || i === data[0].length - 1 ? [[met(t), ...data.slice(1).map((c) => (c[i] === null ? "–" : sig(c[i], 5)))]] : []));
  return (
    <Modal open wide onClose={onClose} title={def.title} description={step > 1 ? `Every ${step}th of ${data[0].length} samples. The CSV export has all of them.` : `${data[0].length} samples.`}>
      <Table
        caption={def.title}
        head={["Time", ...def.series.map((s) => `${s.label}, ${def.unit}`)]}
        align={["r", ...def.series.map(() => "r" as const)]}
        rows={rows}
      />
    </Modal>
  );
}
