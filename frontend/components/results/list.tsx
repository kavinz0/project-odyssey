"use client";
import { EllipsisVertical, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useKept } from "@/lib/kept";
import { ALGORITHM, dateTime, distance, duration, OBJECTIVE, OUTCOME, runState } from "@/lib/format";
import type { Objective, RunSummary } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { Button, cx, Empty, Menu, Select, Status } from "../ui/basic";
import { exportCsv, exportJson, useRunActions } from "./actions";
import { Compare } from "./compare";

export const MAX_COMPARE = 4;
type SortKey = "created" | "name" | "duration" | "separation";
const value = (r: RunSummary, k: SortKey) =>
  k === "created" ? r.created : k === "name" ? r.name.toLowerCase() : k === "duration" ? r.t : (r.metrics?.final_separation_m ?? Infinity);

const PAGE = 50;

interface Sort {
  key: SortKey;
  down: boolean;
}
function Head({ k, children, right, narrow, sort, onSort }: { k: SortKey; children: string; right?: boolean; narrow?: boolean; sort: Sort; onSort: (s: Sort) => void }) {
  const on = sort.key === k;
  return (
    <th scope="col" aria-sort={on ? (sort.down ? "descending" : "ascending") : "none"} className={cx("h-8 px-2 font-normal", right ? "text-right" : "text-left", narrow && "max-md:hidden")}>
      <button type="button" className="text-sm text-ink-3 hover:text-ink" onClick={() => onSort({ key: k, down: on ? !sort.down : k === "created" })}>
        {children}
        <span aria-hidden className="ml-1 inline-block w-2 text-ink-2">
          {on ? (sort.down ? "↓" : "↑") : ""}
        </span>
      </button>
    </th>
  );
}

export function ResultsPage() {
  const router = useRouter();
  const compare = (useSearchParams().get("compare") ?? "").split(",").filter(Boolean).slice(0, MAX_COMPARE);
  const runs = useApi("runs", api.runs);
  const [text, setText] = useState("");
  const query = useDeferredValue(text.trim().toLowerCase());
  const [outcome, setOutcome] = useState("all");
  const [objective, setObjective] = useState<"all" | Objective>("all");
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: "created", down: true });
  const [picked, setPicked] = useState<string[]>([]);
  const [shown, setShown] = useState(PAGE);
  const act = useRunActions(() => setPicked([]));
  const kept = useKept();

  const list = useMemo(() => {
    const all = (runs.data ?? []).filter(
      (r) =>
        (outcome === "all" || (outcome === "open" ? !r.outcome : r.outcome === outcome)) &&
        (objective === "all" || r.objective === objective) &&
        (!query || `${r.name} ${r.scenario_name} ${ALGORITHM[r.algorithm]} ${r.seed}`.toLowerCase().includes(query)),
    );
    const s = sort.down ? -1 : 1;
    return all.sort((a, b) => {
      const [x, y] = [value(a, sort.key), value(b, sort.key)];
      return x < y ? -s : x > y ? s : 0;
    });
  }, [runs.data, outcome, objective, query, sort]);

  if (compare.length > 1) return <Compare ids={compare} />;

  const plain = "h-8 px-2 text-left text-sm font-normal text-ink-3";
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-bg-2 px-4 py-2">
        <h1 className="mr-auto text-lg">Results</h1>
        <label className="flex h-7 w-60 items-center gap-2 rounded-sm border border-line-strong bg-bg px-2 focus-within:border-primary max-sm:w-full">
          <Search size={13} className="text-ink-3" aria-hidden />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, scenario or seed" aria-label="Search runs" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3" />
        </label>
        <Select
          label="Outcome" className="w-44!" value={outcome} onChange={setOutcome}
          options={[{ value: "all", label: "Every outcome" }, { value: "open", label: "In progress" }, ...Object.entries(OUTCOME).map(([v, o]) => ({ value: v, label: o.label }))]}
        />
        <Select
          label="Objective" className="w-40!" value={objective} onChange={setObjective}
          options={[{ value: "all", label: "Every objective" }, ...(Object.entries(OBJECTIVE) as [Objective, string][]).map(([v, label]) => ({ value: v, label }))]}
        />
      </header>
      {picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-surface px-4 py-1.5" role="region" aria-label="Selection">
          <span className="mr-2">{picked.length} selected</span>
          <Button size="sm" variant="primary" disabled={picked.length < 2 || picked.length > MAX_COMPARE} onClick={() => router.push(`/lab/results?compare=${picked.join(",")}`)}>
            Compare
          </Button>
          <Button size="sm" onClick={() => act.askDelete((runs.data ?? []).filter((r) => picked.includes(r.id)))}>
            Delete
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
            Clear
          </Button>
          <span className="text-ink-3">{picked.length < 2 ? `Select two to ${MAX_COMPARE} runs to compare them.` : picked.length > MAX_COMPARE ? `Up to ${MAX_COMPARE} runs can be compared.` : ""}</span>
        </div>
      )}
      {kept.note && !!runs.data?.length && <p className="border-b px-4 py-1.5 text-ink-2">{kept.note} Export what you want to keep.</p>}
      <div className="min-h-0 flex-1 overflow-auto">
        {runs.error && !runs.data ? (
          <Empty title="The stored runs could not be read" action={<Button onClick={() => location.reload()}>Try again</Button>}>
            {runs.error.message}
          </Empty>
        ) : !runs.data ? (
          <div className="grid gap-2 p-4">{[...Array(8)].map((_, i) => <div key={i} className="skeleton h-7" />)}</div>
        ) : !runs.data.length ? (
          <Empty title="No results yet" action={<Button variant="primary" onClick={() => router.push("/lab/scenarios")}>Build a scenario</Button>}>
            Every run is stored with its full history as soon as it starts. Fly a mission, or build your own scenario.
          </Empty>
        ) : !list.length ? (
          <Empty title="No run matches" action={<Button onClick={() => (setText(""), setOutcome("all"), setObjective("all"))}>Clear the filters</Button>}>
            {runs.data.length} runs are stored.
          </Empty>
        ) : (
          <table className="w-full border-collapse">
            <caption className="sr-only">Stored runs</caption>
            <thead className="sticky top-0 z-1 bg-bg shadow-[0_1px_0_var(--color-line-strong)]">
              <tr>
                <th scope="col" className="w-9 pl-4">
                  <span className="sr-only">Select</span>
                </th>
                <Head sort={sort} onSort={setSort} k="name">Mission</Head>
                <th scope="col" className={plain}>Outcome</th>
                <th scope="col" className={cx(plain, "max-md:hidden")}>Objective</th>
                <th scope="col" className={cx(plain, "max-md:hidden")}>Control law</th>
                <th scope="col" className={cx(plain, "text-right max-lg:hidden")}>Seed</th>
                <Head sort={sort} onSort={setSort} k="duration" right narrow>Length</Head>
                <Head sort={sort} onSort={setSort} k="separation" right narrow>Final separation</Head>
                <Head sort={sort} onSort={setSort} k="created" right>Started</Head>
                <th scope="col" className="w-10">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, shown).map((r) => {
                const st = runState(r);
                const sep = distance(r.metrics?.final_separation_m);
                return (
                  <tr key={r.id} className={cx("border-b hover:bg-bg-2", picked.includes(r.id) && "bg-surface")}>
                    <td className="pl-4">
                      <input type="checkbox" className="align-middle accent-[var(--color-primary)]" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} />
                    </td>
                    <td className="h-9 px-2 md:min-w-44">
                      <Link href={`/lab/results/${r.id}`} className="font-medium hover:underline">
                        {r.name}
                      </Link>
                      {r.scenario_name !== r.name && <span className="ml-2 text-ink-3">{r.scenario_name}</span>}
                    </td>
                    <td className="px-2">
                      <Status tone={st.tone}>{st.label}</Status>
                    </td>
                    <td className="px-2 whitespace-nowrap text-ink-2 max-md:hidden">{OBJECTIVE[r.objective]}</td>
                    <td className="px-2 whitespace-nowrap text-ink-2 max-md:hidden">{r.objective === "free_drift" ? "–" : ALGORITHM[r.algorithm]}</td>
                    <td className="num px-2 text-right text-ink-2 max-lg:hidden">{r.seed}</td>
                    <td className="num px-2 text-right whitespace-nowrap max-md:hidden">{duration(r.t)}</td>
                    <td className="num px-2 text-right whitespace-nowrap max-md:hidden">
                      {sep[0]} <span className="text-ink-3">{r.metrics ? sep[1] : ""}</span>
                    </td>
                    <td className="num px-2 text-right text-ink-2 md:whitespace-nowrap">{dateTime(r.created)}</td>
                    <td className="pr-3 text-right">
                      <Menu
                        align="end"
                        label={`Actions for ${r.name}`}
                        trigger={
                          <button type="button" aria-label={`Actions for ${r.name}`} className="inline-flex size-6 items-center justify-center rounded-sm text-ink-3 hover:bg-surface-3 hover:text-ink data-[state=open]:bg-surface-3">
                            <EllipsisVertical size={14} aria-hidden />
                          </button>
                        }
                        items={[
                          { label: "Open result", onSelect: () => router.push(`/lab/results/${r.id}`) },
                          { label: "Open in Flight", onSelect: () => act.openInMission(r) },
                          { label: "Write a report", onSelect: () => router.push(`/lab/reports?run=${r.id}`) },
                          { label: "Export CSV", onSelect: () => void exportCsv(r) },
                          { label: "Export configuration", onSelect: () => void exportJson(r) },
                          { label: "Rename", onSelect: () => act.askRename(r) },
                          { label: "Delete", onSelect: () => act.askDelete([r]) },
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {list.length > shown && (
          <div className="p-4">
            <Button onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</Button>
          </div>
        )}
      </div>
      {act.dialogs}
    </div>
  );
}
