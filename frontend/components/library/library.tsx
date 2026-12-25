"use client";
import { Copy, ExternalLink, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useDeferredValue, useMemo, useState } from "react";
import { toast } from "sonner";
import { api, type Reference } from "@/lib/api";
import { useMedia } from "@/lib/hooks";
import { TOPIC } from "@/lib/topics";
import { useApi } from "@/lib/use-api";
import { Button, cx, Drawer, Empty, Select } from "../ui/basic";

const authors = (r: Reference) => (r.authors.length > 3 ? `${r.authors[0]} and ${r.authors.length - 1} others` : r.authors.join(", "));
const where = (r: Reference) =>
  [r.venue, r.volume && `vol. ${r.volume}`, r.issue && `no. ${r.issue}`, r.pages && `pp. ${r.pages}`].filter(Boolean).join(", ");
export const cite = (r: Reference) => `${r.authors.join(", ")} (${r.year}). ${r.title}. ${where(r)}.${r.doi ? ` https://doi.org/${r.doi}` : ""}`;

function Details({ r }: { r: Reference }) {
  const topic = TOPIC[r.category];
  return (
    <article className="grid gap-4 p-4">
      <div>
        <p className="text-ink-3">{r.category}</p>
        <h2 className="mt-1 text-md leading-snug font-medium">{r.title}</h2>
        <p className="mt-1.5 text-ink-2">{r.authors.join(", ")}</p>
        <p className="mt-0.5 text-ink-3">
          {where(r)}, {r.year}
        </p>
      </div>
      <div>
        <h3 className="mb-1 text-ink-3">What it covers</h3>
        <p className="text-ink-2">{r.summary}</p>
      </div>
      <div>
        <h3 className="mb-1 text-ink-3">Why it is here</h3>
        <p className="text-ink-2">{r.relevance}</p>
      </div>
      {topic && (
        <div>
          <h3 className="mb-1 text-ink-3">In this simulator</h3>
          <ul className="grid gap-1">
            <li>
              <Link className="text-link hover:underline" href={`/lab/learn/${topic.lesson}`}>
                Lesson: {topic.lessonTitle}
              </Link>
            </li>
            <li>
              <Link className="text-link hover:underline" href={topic.tool}>
                Tool: {topic.toolTitle}
              </Link>
            </li>
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {r.url && (
          <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-line-strong bg-surface px-3 hover:bg-surface-2">
            <ExternalLink size={14} aria-hidden /> Open at the publisher
          </a>
        )}
        <Button onClick={() => void navigator.clipboard.writeText(cite(r)).then(() => toast.success("Citation copied"), () => toast.error("The browser did not allow copying"))}>
          <Copy size={14} aria-hidden /> Copy citation
        </Button>
      </div>
      {r.doi && <p className="num text-sm break-all text-ink-3">DOI {r.doi}</p>}
    </article>
  );
}

export function LibraryPage() {
  const router = useRouter();
  const ref = useSearchParams().get("ref");
  const wide = useMedia("(min-width: 1100px)");
  const lib = useApi("library", api.library, 1e9);
  const [text, setText] = useState("");
  const [cat, setCat] = useState("all");
  const [sort, setSort] = useState<"year" | "newest" | "author">("author");
  const query = useDeferredValue(text.trim().toLowerCase());
  const all = useMemo(() => lib.data ?? [], [lib.data]);
  const cats = useMemo(() => [...new Set(all.map((r) => r.category))].sort(), [all]);
  const match = useMemo(
    () => all.filter((r) => !query || `${r.title} ${r.authors.join(" ")} ${r.venue ?? ""} ${r.year} ${r.summary}`.toLowerCase().includes(query)),
    [all, query],
  );
  const last = (r: Reference) => r.authors[0].split(" ").at(-1)!;
  const list = match
    .filter((r) => cat === "all" || r.category === cat)
    .sort((a, b) => (sort === "author" ? last(a).localeCompare(last(b)) : sort === "year" ? a.year - b.year : b.year - a.year));
  const open = all.find((r) => r.key === ref) ?? null;
  const go = (key: string | null) => router.replace(key ? `/lab/library?ref=${key}` : "/lab/library", { scroll: false });
  const counts = (c: string) => (c === "all" ? match.length : match.filter((r) => r.category === c).length);
  const Cats = ["all", ...cats];

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-bg-2 px-4 py-2">
        <h1 className="text-lg">Research Library</h1>
        <label className="flex h-8 w-full max-w-xl flex-1 items-center gap-2 rounded-sm border border-line-strong bg-bg px-2.5 focus-within:border-primary max-sm:order-last max-sm:basis-full">
          <Search size={14} className="text-ink-3" aria-hidden />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Title, author, journal or topic" aria-label="Search the library" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3" />
        </label>
        <Select label="Order" className="w-40!" value={sort} onChange={setSort} options={[{ value: "author", label: "By author" }, { value: "newest", label: "Newest first" }, { value: "year", label: "Oldest first" }]} />
      </header>
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <nav aria-label="Categories" className="shrink-0 border-r bg-bg-2 p-2 max-md:flex max-md:gap-1 max-md:overflow-x-auto max-md:border-r-0 max-md:border-b md:w-56">
          {Cats.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cat === c}
              onClick={() => setCat(c)}
              className={cx("flex h-8 items-center justify-between gap-3 rounded-sm px-2.5 text-left whitespace-nowrap md:w-full", cat === c ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface hover:text-ink")}
            >
              {c === "all" ? "All sources" : c}
              <span className="num text-sm text-ink-3">{counts(c)}</span>
            </button>
          ))}
        </nav>
        <div className="min-h-0 min-w-0 flex-1 overflow-auto">
          {lib.error ? (
            <Empty title="The library could not be read" action={<Button onClick={lib.retry}>Try again</Button>}>{lib.error.message}</Empty>
          ) : !lib.data ? (
            <div className="grid gap-2 p-4">{[...Array(6)].map((_, i) => <div key={i} className="skeleton h-16" />)}</div>
          ) : !list.length ? (
            <Empty title="No source matches" action={<Button onClick={() => (setText(""), setCat("all"))}>Show all sources</Button>} />
          ) : (
            <ul>
              {list.map((r) => (
                <li key={r.key} className="border-b">
                  <button type="button" aria-current={r.key === ref || undefined} onClick={() => go(r.key)} className={cx("block w-full border-l-2 px-4 py-3 text-left", r.key === ref ? "border-primary bg-surface" : "border-transparent hover:bg-bg-2")}>
                    <span className="flex items-baseline justify-between gap-4">
                      <span className="font-medium">{r.title}</span>
                      <span className="num shrink-0 text-ink-2">{r.year}</span>
                    </span>
                    <span className="mt-0.5 block text-ink-2">{authors(r)}</span>
                    <span className="mt-0.5 block text-ink-3">
                      {r.venue}
                      {cat === "all" && `, ${r.category.toLowerCase()}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="p-4 text-sm text-ink-3">Published works that the models or the numerical libraries rest on. Summaries are written for this project; the works themselves are at their publishers.</p>
        </div>
        {wide && <aside className="w-96 shrink-0 overflow-auto border-l bg-bg-2">{open ? <Details r={open} /> : <p className="p-4 text-ink-3">Select a source to see what it covers and where the simulator uses it.</p>}</aside>}
        {wide === false && open && (
          <Drawer open side="right" title="Source" onClose={() => go(null)}>
            <Details r={open} />
          </Drawer>
        )}
      </div>
    </div>
  );
}
