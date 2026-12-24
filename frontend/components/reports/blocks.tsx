"use client";
import { useMemo } from "react";
import type { ReportBlock } from "@/lib/api";
import { C } from "../charts/defs";
import { Plot, type PlotLine } from "../charts/plot";
import { Tex } from "../ui/math";
import { cx } from "../ui/basic";

const COLOR: Record<string, string> = {
  chaser: C.truth, target: C.target, estimate: C.estimate, reference: C.reference, limit: "#ffb84a", x: C.r, y: C.v, z: C.h,
};

function Chart({ b }: { b: Extract<ReportBlock, { type: "chart" }> }) {
  const lines = useMemo(
    () => b.series.map((s): PlotLine => ({ key: s.label, label: s.label, color: COLOR[s.color] ?? C.truth, x: s.x, y: s.y, dash: s.dash })),
    [b],
  );
  const unit = /\(([^)]+)\)$/.exec(b.ylabel)?.[1] ?? "";
  return (
    <Plot
      className="my-3 h-64 border"
      title={b.title}
      unit={unit}
      x={b.xlabel}
      y={b.ylabel}
      logY={b.log}
      wheel={false}
      version={b}
      legend={lines.map((l) => ({ label: l.label, color: l.color, dash: l.dash }))}
      frame={() => ({ lines })}
    />
  );
}

export function Block({ block: b }: { block: ReportBlock }) {
  if (b.type === "heading") return <h3 className="mt-5 mb-1.5 text-md font-medium">{b.text}</h3>;
  if (b.type === "paragraph") return <p className="my-2 max-w-[76ch] text-ink-2">{b.text}</p>;
  if (b.type === "equation")
    return (
      <figure className="my-3">
        <Tex block>{b.tex}</Tex>
        {b.note && <figcaption className="text-sm text-ink-3">{b.note}</figcaption>}
      </figure>
    );
  if (b.type === "chart") return <Chart b={b} />;
  if (b.type === "image")
    return (
      <figure className="my-3">
        {/* Data URL made in this browser; the image optimiser has nothing to do here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={b.src} alt={b.caption || "3D view of the run"} className="w-full border" />
        {b.caption && <figcaption className="mt-1 text-sm text-ink-3">{b.caption}</figcaption>}
      </figure>
    );
  if (b.type === "list")
    return (
      <ul className="my-2 max-w-[76ch] list-disc pl-5 text-ink-2 marker:text-ink-3">
        {b.items.map((x) => (
          <li key={x} className="my-1">
            {x}
          </li>
        ))}
      </ul>
    );
  if (b.type === "references")
    return (
      <ol className="my-2 max-w-[76ch] list-decimal pl-6 text-ink-2 marker:text-ink-3">
        {b.entries.map((x) => (
          <li key={x} className="my-1.5">
            {x}
          </li>
        ))}
      </ol>
    );
  return (
    <figure className="my-3 overflow-x-auto">
      {b.caption && <figcaption className="mb-1 text-sm text-ink-3">{b.caption}</figcaption>}
      <table className="w-full border-collapse">
        {b.header && (
          <thead>
            <tr className="border-b border-line-strong">
              {b.header.map((h, i) => (
                <th key={i} scope="col" className="py-1.5 pr-4 text-left text-sm font-normal text-ink-3">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {b.rows.map((r, i) => (
            <tr key={i} className="border-b last:border-0">
              {r.map((c, j) => (
                <td key={j} className={cx("py-1 pr-4 align-top", j ? "num" : "text-ink-2")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
