"use client";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ALGORITHM, dateTime, OBJECTIVE, runState } from "@/lib/format";
import { estimationError, relativeSpeed, trackingError, type History } from "@/lib/history";
import { loadRecording, type Recording } from "@/lib/recording";
import { differences, METRIC_GROUPS, settingName } from "@/lib/results";
import { Plot, type PlotLine } from "../charts/plot";
import { Button, Empty, Status } from "../ui/basic";
import { Table } from "../ui/readout";
import { Block } from "./detail";

/** Checked for colour-blind separation on the dark surface; the legend and table names carry the identity too. */
const COLORS = ["#248bff", "#c9803a", "#2fa995", "#c04bd0"];

const CHARTS: { title: string; unit: string; get: (h: History) => Float64Array; log?: boolean }[] = [
  { title: "Separation", unit: "m", get: (h) => h.col("range"), log: true },
  { title: "Relative speed", unit: "m/s", get: relativeSpeed },
  { title: "Tracking error", unit: "m", get: trackingError, log: true },
  { title: "Position estimation error", unit: "m", get: estimationError, log: true },
  { title: "Lateral offset", unit: "m", get: (h) => h.col("lateral"), log: true },
  { title: "Accumulated Δv", unit: "m/s", get: (h) => h.col("dv") },
];

const FLOOR = 1e-3;
const POINTS = 1500;
/** At most 1500 points per run: the largest value of each stretch, so that no peak is lost. */
function thin(h: History, y: Float64Array, log?: boolean) {
  const step = Math.max(1, Math.ceil(h.rows / POINTS));
  const t = h.col("t");
  const x: number[] = [];
  const v: (number | null)[] = [];
  for (let i = 0; i < h.rows; i += step) {
    let best = NaN;
    for (let j = i; j < Math.min(h.rows, i + step); j++) if (!(Math.abs(best) >= Math.abs(y[j])) && Number.isFinite(y[j])) best = y[j];
    x.push(t[i]);
    v.push(Number.isFinite(best) ? (log ? Math.max(FLOOR, best) : best) : null);
  }
  return { x, y: v };
}

export function Compare({ ids }: { ids: string[] }) {
  const router = useRouter();
  const key = ids.join(",");
  const [state, setState] = useState<{ key: string; recs: Recording[]; error: string | null }>({ key: "", recs: [], error: null });
  useEffect(() => {
    let live = true;
    Promise.all(key.split(",").map((id) => loadRecording(id))).then(
      (recs) => live && setState({ key, recs, error: null }),
      (e: Error) => live && setState({ key, recs: [], error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [key]);
  const ready = state.key === key;
  const recs = useMemo(() => (ready ? state.recs : []), [ready, state.recs]);
  const names = recs.map((r, i) => (recs.some((o, j) => j !== i && o.run.name === r.run.name) ? `${r.run.name} (${i + 1})` : r.run.name));
  const lines = useMemo(
    () =>
      CHARTS.map((c) =>
        recs.map((r, i): PlotLine => {
          const d = thin(r.history, c.get(r.history), c.log);
          return { key: r.run.id, label: names[i], color: COLORS[i], x: d.x, y: d.y };
        }).filter((l) => Array.from(l.y).some((v) => v !== null)),
      ),
    // Names follow from the recordings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recs],
  );
  const diff = useMemo(() => differences(recs.map((r) => r.run.config)), [recs]);
  const head = (label: string) => [
    label,
    ...names.map((n, i) => (
      <span key={i} className="inline-flex items-center gap-1.5 text-ink-2">
        <span aria-hidden className="h-0.5 w-3" style={{ background: COLORS[i] }} />
        {n}
      </span>
    )),
  ];
  const align = ["l", ...ids.map(() => "r")] as ("l" | "r")[];
  return (
    <div className="h-full overflow-auto">
      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b bg-bg-2 px-4 py-2">
        <Link href="/lab/results" aria-label="All results" title="All results" className="inline-flex size-7 items-center justify-center rounded-sm text-ink-3 hover:bg-surface-2 hover:text-ink">
          <ArrowLeft size={15} aria-hidden />
        </Link>
        <h1 className="text-lg">Compare {ids.length} runs</h1>
      </header>
      {ready && state.error ? (
        <Empty title="The runs could not be compared" action={<Button onClick={() => router.push("/lab/results")}>All results</Button>}>{state.error}</Empty>
      ) : !ready ? (
        <div className="grid gap-4 p-4 md:grid-cols-2">{[...Array(4)].map((_, i) => <div key={i} className="skeleton h-64" />)}</div>
      ) : (
        <div className="mx-auto grid max-w-[110rem] gap-4 p-4">
          <Block title="Runs">
            <Table
              className="px-4 py-1"
              head={["Run", "Outcome", "Objective", "Control law", "Seed", "Model", "Started"]}
              align={["l", "l", "l", "l", "r", "r", "r"]}
              rows={recs.map((r, i) => [
                <span key="n" className="inline-flex items-center gap-2">
                  <span aria-hidden className="h-0.5 w-4" style={{ background: COLORS[i] }} />
                  <Link href={`/lab/results/${r.run.id}`} className="hover:underline">
                    {names[i]}
                  </Link>
                </span>,
                <Status key="o" tone={runState(r.run).tone}>{runState(r.run).label}</Status>,
                OBJECTIVE[r.run.objective],
                r.run.objective === "free_drift" ? "–" : ALGORITHM[r.run.config.guidance.algorithm],
                r.run.seed, r.run.model_version, dateTime(r.run.created),
              ])}
            />
          </Block>
          <section aria-label="Charts" className="grid gap-px border bg-line md:grid-cols-2 *:bg-bg-2">
            {CHARTS.map((c, i) => (
              <Plot
                key={c.title}
                className="h-72"
                title={c.title}
                unit={c.unit}
                x="Mission time"
                y={c.unit}
                timeX
                logY={c.log}
                zeroY={!c.log}
                wheel={false}
                version={recs}
                empty={lines[i].length ? null : "None of these runs records this."}
                legend={lines[i].map((l) => ({ label: l.label, color: l.color }))}
                frame={() => ({ lines: lines[i] })}
              />
            ))}
          </section>
          <Block title="Figures">
            <div className="grid gap-4 px-4 py-2">
              {METRIC_GROUPS.map((g) => {
                const items = g.items.filter((d) => recs.some((r) => typeof r.run.metrics?.[d.key] === "number"));
                if (!items.length) return null;
                return (
                  <Table
                    key={g.title}
                    caption={g.title}
                    head={head(g.title)}
                    align={align}
                    rows={items.map((d) => [
                      <span key="l" className="text-ink-2">
                        {d.label}
                        {d.unit && <span className="text-ink-3">, {d.unit}</span>}
                      </span>,
                      ...recs.map((r) => {
                        const v = r.run.metrics?.[d.key];
                        return typeof v === "number" ? d.show(v) : "–";
                      }),
                    ])}
                  />
                );
              })}
            </div>
          </Block>
          <Block title="Settings that differ">
            {diff.length ? (
              <Table className="px-4 py-1" caption="Settings that differ" head={head("Setting")} align={align} rows={diff.map((d) => [<span key="p" className="text-ink-2" title={d.path}>{settingName(d.path)}</span>, ...d.values])} />
            ) : (
              <p className="p-4 text-ink-2">These runs use the same configuration. Differences come from operator commands only.</p>
            )}
          </Block>
        </div>
      )}
    </div>
  );
}
