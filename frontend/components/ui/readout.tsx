import type { ReactNode } from "react";
import type { TermKey } from "@/lib/glossary";
import { cx } from "./basic";
import { Explain } from "./explain";

/** A label that explains itself when a term is given. */
const Named = ({ term, children }: { term?: TermKey; children: ReactNode }) => (term ? <Explain term={term}>{children}</Explain> : <>{children}</>);

/** One telemetry line: label, right-aligned number, unit column. */
export function Row({ label, value, unit = "", tone, title, mark, term }: { term?: TermKey; label: ReactNode; value: ReactNode; unit?: string; tone?: "fail" | "limit" | "ok"; title?: string; mark?: string }) {
  return (
    <div className="flex h-6 items-baseline gap-2" title={title}>
      {mark && <span aria-hidden className="h-0.5 w-2.5 shrink-0 self-center" style={{ background: mark }} />}
      <dt className="min-w-0 flex-1 truncate text-ink-3">
        <Named term={term}>{label}</Named>
      </dt>
      <dd className="flex shrink-0 items-baseline">
        <span className={cx("num text-right", tone === "fail" ? "text-[#ff8a90]" : tone === "limit" ? "text-limit" : tone === "ok" ? "text-ok" : "text-ink")}>{value}</span>
        <span className="ml-1.5 w-10 text-left text-sm text-ink-3">{unit}</span>
      </dd>
    </div>
  );
}

export function Rows({ children }: { children: ReactNode }) {
  return <dl>{children}</dl>;
}

/** Large reading for the two or three values that matter most on a page. */
export function Primary({ label, value, unit, tone, term }: { term?: TermKey; label: string; value: string; unit: string; tone?: "fail" | "limit" | "ok" }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-sm text-ink-3">
        <Named term={term}>{label}</Named>
      </div>
      <div className={cx("num truncate text-lg", tone === "fail" ? "text-[#ff8a90]" : tone === "limit" ? "text-limit" : tone === "ok" ? "text-ok" : "text-ink")}>
        {value}
        <span className="ml-1 text-sm text-ink-3">{unit}</span>
      </div>
    </div>
  );
}

/** Share of a limit in use. The bar is amber above 80 % and red above the limit; the number says the same. */
export function LimitBar({ label, share, term }: { label: string; share: number; term?: TermKey }) {
  const na = !Number.isFinite(share);
  const tone = share > 1 ? "fail" : share > 0.8 ? "limit" : "ok";
  return (
    <div className={cx("grid grid-cols-[minmax(0,1fr)_5.5rem_3rem] items-center gap-2 py-1", na && "opacity-55")}>
      <span className="truncate text-ink-3">
        <Named term={term}>{label}</Named>
      </span>
      <span className="relative h-1 bg-surface-3" aria-hidden>
        {!na && (
          <span
            className={cx("absolute inset-y-0 left-0", tone === "fail" ? "bg-fail" : tone === "limit" ? "bg-limit" : "bg-ink-2")}
            style={{ width: `${Math.min(100, share * 100)}%` }}
          />
        )}
      </span>
      <span className={cx("num text-right text-sm", tone === "fail" ? "text-[#ff8a90]" : tone === "limit" ? "text-limit" : "text-ink-2")}>
        {na ? "n/a" : `${(share * 100).toFixed(0)} %`}
      </span>
    </div>
  );
}

export function Table({ head, rows, align = [], className, caption }: { head: ReactNode[]; rows: ReactNode[][]; align?: ("l" | "r")[]; className?: string; caption?: string }) {
  return (
    <div className={cx("overflow-x-auto", className)}>
      <table className="w-full border-collapse">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-line-strong">
            {head.map((h, i) => (
              <th key={i} scope="col" className={cx("h-7 px-2 text-sm font-normal whitespace-nowrap text-ink-3 first:pl-0 last:pr-0", align[i] === "r" ? "text-right" : "text-left")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b last:border-0">
              {r.map((c, j) => (
                <td key={j} className={cx("px-2 py-1.5 first:pl-0 last:pr-0", align[j] === "r" ? "num text-right whitespace-nowrap" : "text-left")}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
