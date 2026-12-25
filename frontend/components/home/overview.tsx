"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app-store";
import { duration, grouped, sig, when } from "@/lib/format";
import { useApi } from "@/lib/use-api";
import { cx, Status } from "../ui/basic";

const Reading = ({ label, value, unit = "" }: { label: string; value: string; unit?: string }) => (
  <div className="min-w-0 bg-bg-2 px-4 py-2.5">
    <div className="truncate text-sm text-ink-3">{label}</div>
    <div className="num truncate text-md">
      {value} <span className="text-sm text-ink-3">{unit}</span>
    </div>
  </div>
);

function Panel({ title, link, children, className }: { title: string; link?: { href: string; label: string }; children: ReactNode; className?: string }) {
  return (
    <section className={cx("min-w-0 border bg-bg-2", className)}>
      <div className="flex h-9 items-center justify-between border-b px-4">
        <h2 className="text-base font-medium">{title}</h2>
        {link && (
          <Link href={link.href} className="text-link hover:underline">
            {link.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Health() {
  const health = useApp((s) => s.health);
  const online = useApp((s) => s.online);
  const checks = useApi("validation", api.validation, 6e5);
  return (
    <Panel title="Model and system" link={{ href: "/analysis/orbital-mechanics", label: "Accuracy study" }}>
      <dl className="grid gap-1.5 px-4 py-3 *:flex *:justify-between *:gap-3">
        <div>
          <dt className="text-ink-3">Simulation engine</dt>
          <dd>{online === null ? "Checking" : <Status tone={online ? "ok" : "fail"}>{online ? "Running" : "Not reachable"}</Status>}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Model version</dt>
          <dd className="num">{health?.model_version ?? "–"}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Constants</dt>
          <dd className="num">{health?.constants_version ?? "–"}</dd>
        </div>
      </dl>
      <div className="border-t px-4 py-3">
        <div className="mb-1.5 flex items-baseline justify-between">
          <h3 className="text-ink-2">Checks run just now</h3>
          {checks.data && <Status tone={checks.data.ok ? "ok" : "fail"}>{checks.data.checks.filter((c) => c.ok).length} of {checks.data.checks.length} within limits</Status>}
        </div>
        {checks.error && <p className="text-[#ff9a9f]">{checks.error.message}</p>}
        <ul className="grid gap-1">
          {checks.data?.checks.map((c) => (
            <li key={c.name} className="flex items-baseline justify-between gap-3" title={`${c.what}. Limit ${sig(c.limit, 1)} ${c.unit}`}>
              <span className="truncate text-ink-3">{c.name}</span>
              <span className={cx("num shrink-0 text-sm", c.ok ? "text-ink-2" : "text-[#ff8a90]")}>
                {sig(c.value, 2)} {c.unit}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

const TONE: Record<string, string> = { run_finished: "bg-ink-2", run_deleted: "bg-ink-3", scenario_deleted: "bg-ink-3" };

/** Totals, the engine and its checks, and the activity log. */
export function SystemPanels() {
  const overview = useApi("overview", api.overview);
  const s = overview.data?.stats;
  const activity = overview.data?.activity ?? [];
  return (
    <div className="grid gap-4">
      {overview.error && (
        <p role="alert" className="border border-fail/50 bg-bg-2 px-4 py-2.5">
          The totals could not be read. {overview.error.message}
        </p>
      )}
      <section aria-label="Totals from stored runs" className="grid grid-cols-2 gap-px border bg-line sm:grid-cols-3 xl:grid-cols-6">
        <Reading label="Simulations" value={s ? grouped(s.total_runs) : "–"} />
        <Reading label="Completed" value={s ? grouped(s.finished) : "–"} />
        <Reading label="Docked" value={s ? grouped(s.docked) : "–"} />
        <Reading label="Docking failed or aborted" value={s ? grouped(s.failed) : "–"} />
        <Reading label="Saved scenarios" value={s ? grouped(s.scenarios) : "–"} />
        <Reading label="Mean mission length" value={s?.mean_duration_s ? duration(s.mean_duration_s) : "–"} />
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Health />
        <Panel title="Activity">
          {overview.data && !activity.length && <p className="p-4 text-ink-2">Runs, saved scenarios and exports are listed here.</p>}
          <ul className="py-1.5">
            {activity.slice(0, 12).map((a) => (
              <li key={a.id} className="flex items-baseline gap-2.5 px-4 py-1">
                <span aria-hidden className={cx("size-1.5 shrink-0 self-center rounded-[1px]", TONE[a.kind] ?? "bg-line-strong")} />
                <span className="min-w-0 flex-1 truncate">{a.link ? <Link href={a.link} className="hover:underline">{a.text}</Link> : a.text}</span>
                <span className="shrink-0 text-sm text-ink-3">{when(a.at)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
