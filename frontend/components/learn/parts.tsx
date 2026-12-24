"use client";
import type { ReactNode } from "react";
import { Tex } from "../ui/math";

export const H = ({ children }: { children: ReactNode }) => <h2 className="mt-9 mb-2 text-lg">{children}</h2>;
export const P = ({ children }: { children: ReactNode }) => <p className="my-3 max-w-[72ch] leading-relaxed text-ink-2">{children}</p>;
export const M = ({ children }: { children: string }) => <Tex className="text-ink">{children}</Tex>;

export function Eq({ children, note }: { children: string; note?: ReactNode }) {
  return (
    <figure className="my-4">
      <Tex block>{children}</Tex>
      {note && <figcaption className="text-ink-3">{note}</figcaption>}
    </figure>
  );
}

/** Symbols with their meaning and unit. */
export function Terms({ rows, heads = ["Symbol", "Meaning", "Unit"] }: { rows: [string, ReactNode, string][]; heads?: [string, string, string] }) {
  return (
    <div className="my-4 overflow-x-auto">
      <table className="w-full max-w-3xl border-collapse">
        <thead>
          <tr className="border-b border-line-strong text-sm text-ink-3">
            <th scope="col" className="py-1.5 sm:w-24 pr-4 text-left font-normal">{heads[0]}</th>
            <th scope="col" className="py-1.5 pr-4 text-left font-normal">{heads[1]}</th>
            <th scope="col" className="py-1.5 sm:w-28 text-left font-normal">{heads[2]}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([s, what, unit]) => (
            <tr key={s} className="border-b last:border-0">
              <td className="py-1.5 pr-4 whitespace-nowrap">
                <M>{s}</M>
              </td>
              <td className="py-1.5 pr-4 text-ink-2">{what}</td>
              <td className="num py-1.5 text-ink-3">{unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Example({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="my-6 max-w-3xl border-l-2 border-target pl-4">
      <h3 className="font-medium">Worked example: {title}</h3>
      {children}
    </section>
  );
}

export function Limits({ items }: { items: string[] }) {
  return (
    <ul className="my-3 max-w-[72ch] list-disc pl-5 leading-relaxed text-ink-2 marker:text-ink-3">
      {items.map((x) => (
        <li key={x} className="my-1">
          {x}
        </li>
      ))}
    </ul>
  );
}

/** Controls on the left, picture on the right. Everything is computed in the browser while the reader drags. */
export function Demo({ title, intro, controls, children, values }: { title: string; intro: string; controls: ReactNode; children: ReactNode; values?: [string, string][] }) {
  return (
    <section aria-label={`Try it: ${title}`} className="my-7 border bg-bg-2">
      <div className="border-b px-4 py-2.5">
        <h3 className="font-medium">Try it: {title}</h3>
        <p className="mt-0.5 text-ink-2">{intro}</p>
      </div>
      <div className="grid md:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-4 border-b p-4 md:border-r md:border-b-0">
          {controls}
          {values && (
            <dl aria-live="polite" className="mt-auto grid gap-1 border-t pt-3">
              {values.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="num text-right">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="h-80 min-w-0 md:h-[25rem]">{children}</div>
      </div>
    </section>
  );
}

export function Slider({ label, value, onChange, min, max, step, show }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; show: string }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-ink-2">{label}</span>
        <span className="num shrink-0 whitespace-nowrap">{show}</span>
      </span>
      <input type="range" className="slider mt-1 w-full" min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
