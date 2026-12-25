"use client";
import { useMemo } from "react";
import { api } from "@/lib/api";
import { configure, initialValues, showValue, SOURCE, type Choice, type Mission, type Value, type Values } from "@/lib/missions";
import { useMission } from "@/lib/mission";
import { useProgress } from "@/lib/progress";
import { refresh, useApi } from "@/lib/use-api";
import type { Preset } from "@/lib/types";
import { cx } from "../ui/basic";
import { Explain } from "../ui/explain";

const NONE: Preset[] = [];

/** Decisions for a mission and the scenario that follows from them. */
export function usePlan(m: Mission) {
  const presets = useApi("presets", api.presets, 1e9);
  const stored = useProgress((s) => s.plans[m.id]);
  const values: Values = useMemo(() => ({ ...initialValues(m), ...stored }), [m, stored]);
  const list = presets.data ?? NONE;
  const config = useMemo(() => configure(m, list, values), [m, list, values]);
  const set = (id: string, v: Value) => {
    const next = { ...values, [id]: v };
    useProgress.getState().setPlan(m.id, m.settle?.(next, id) ?? next);
  };
  const launch = async () => {
    if (!config) return null;
    const n = (useProgress.getState().records[m.id]?.attempts ?? 0) + 1;
    const id = await useMission.getState().launch(config, `${m.name}, flight ${n}`, SOURCE + m.id);
    if (id) refresh("runs", "overview");
    return id;
  };
  return { values, set, config, presets: list, launch, error: presets.error, retry: presets.retry };
}

function Slider({ c, value, onChange }: { c: Choice; value: number; onChange: (v: Value) => void }) {
  const r = c.range!;
  const id = `choice-${c.id}`;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <Explain term={c.term} className="font-medium text-ink">
            {c.label}
          </Explain>
        </span>
        <output htmlFor={id} className="num text-md">
          {showValue(c, value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        aria-label={c.label}
        aria-valuetext={showValue(c, value)}
        min={r.min}
        max={r.max}
        step={r.step}
        value={value}
        onChange={(e) => onChange(+Number(e.target.value).toFixed(4))}
        className="range mt-1.5 w-full"
        style={{ "--p": (value - r.min) / (r.max - r.min) } as React.CSSProperties}
      />
      <div className="flex justify-between text-sm text-ink-3">
        <span>{r.low}</span>
        <span>{r.high}</span>
      </div>
      <p className="mt-1 text-ink-2">{c.help}</p>
    </div>
  );
}

function Pick({ c, value, onChange }: { c: Choice; value: string; onChange: (v: Value) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5">
        <Explain term={c.term} className="font-medium text-ink">
          {c.label}
        </Explain>
      </legend>
      <div className="grid gap-px overflow-hidden rounded-sm border border-line-strong bg-line-strong">
        {c.options!.map((o) => {
          const on = o.value === value;
          return (
            <label key={o.value} className={cx("flex cursor-pointer items-start gap-2.5 px-3 py-2 transition-colors duration-100 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-chaser", on ? "bg-surface-3" : "bg-bg-3 hover:bg-surface")}>
              <input type="radio" name={c.id} value={o.value} checked={on} onChange={() => onChange(o.value)} className="sr-only" />
              <span aria-hidden className={cx("mt-1 flex size-3 shrink-0 items-center justify-center rounded-full border", on ? "border-chaser-ink" : "border-ink-3")}>
                {on && <span className="size-1.5 rounded-full bg-chaser-ink" />}
              </span>
              <span>
                <span className={on ? "text-ink" : "text-ink-2"}>{o.label}</span>
                <span className="block text-sm text-ink-3">{o.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Choices({ m, values, set }: { m: Mission; values: Values; set: (id: string, v: Value) => void }) {
  return (
    <div className="grid gap-5">
      {m.choices.map((c) =>
        c.options ? (
          <Pick key={c.id} c={c} value={String(values[c.id])} onChange={(v) => set(c.id, v)} />
        ) : (
          <Slider key={c.id} c={c} value={Number(values[c.id])} onChange={(v) => set(c.id, v)} />
        ),
      )}
    </div>
  );
}
